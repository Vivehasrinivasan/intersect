from datetime import datetime, timedelta
from uuid import uuid5

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from ..database import office_db
from src.shared.config import IST, settings
from src.shared.database import database, Outlet, Event, Rep, Plan
from src.modules.coordination.store import append, command_data, replay, Update, history, covered, source_thread, conversation_version, is_survey
from src.modules.coordination.cover import cover_lock
from src.modules.planning.service import eligible
from .schema import Action

router = APIRouter()
SPECIAL = {"Accept exception": "Review", "Request pin correction": "Review", "Accept order": "Order", "Reconcile": "Collection",
           "Approve cover": "Cover request", "Decline cover": "Cover request", "Approve survey": "Survey",
           "Decline edit": "Survey", "Archive survey": "Survey", "Restore survey": "Survey"}


def assignment(body, shop, field, office):
    if body.change != "Assign" or not body.due or body.visit:
        raise HTTPException(422, "Assign a dated task to start this thread")
    if body.category == "Cover":
        cover_lock(office, body.due.isoformat())
        if body.rep == shop.rep or not eligible(shop.data) or shop.data["onboarded"] > body.due.isoformat():
            raise HTTPException(422, "Choose another BDM and an eligible outlet")
        if body.thread != f"cover:{body.code}:{body.due}":
            raise HTTPException(422, "Check the cover date and outlet")
        if office.get_bind().dialect.name == "postgresql":
            office.execute(text("select pg_advisory_xact_lock(hashtextextended(:slot, 0))"),
                           {"slot": f"cover-capacity:{body.rep}:{body.due}"})
        week = body.due - timedelta(days=body.due.weekday())
        plan = field.get(Plan, (body.rep, week.isoformat()))
        stops = plan.days.get(body.due.isoformat(), []) if plan else []
        extra = covered(history(office, body.rep), body.rep, body.due.isoformat())
        if len(stops) + len(extra) >= settings.stops_per_day:
            raise HTTPException(409, "This BDM has reached the daily stop target. Free a slot first.")
    elif shop.rep != body.rep or body.thread != str(body.id):
        raise HTTPException(422, "Assign this task to the primary BDM")
    return dict(category=body.category, code=body.code, rep=body.rep, owner=shop.rep, due="",
                visit="", state="Requested", decision="")


@router.post("/actions")
def decide(body: Action, field: Session = Depends(database), office: Session = Depends(office_db)):
    previous = replay(office, body.id, "Manager", command_data(body))
    if previous:
        return previous
    shop, rep = field.get(Outlet, body.code), field.get(Rep, body.rep)
    if not shop or not shop.rep or not rep or not rep.territory:
        raise HTTPException(404, "Check the current outlet and BDM")
    if body.due and body.change in ("Reply", "Acknowledge", "Confirm"):
        raise HTTPException(422, "Change the deadline with a work decision")
    if body.due and body.due < datetime.now(IST).date():
        raise HTTPException(422, "Choose today or a later date")
    if SPECIAL.get(body.change, body.category) != body.category:
        raise HTTPException(422, "Decision does not match this action")
    if body.change == "Return report" and body.category not in ("Review", "Survey"):
        raise HTTPException(422, "Choose a survey or visit review")
    if body.change == "Resolve" and body.category in SPECIAL.values():
        raise HTTPException(422, "Use the specific review or commercial decision")
    initial = None
    if body.category in ("Task", "Master", "Cover"):
        if body.revision == 0:
            initial = assignment(body, shop, field, office)
        else:
            first = office.scalar(select(Update).where(Update.thread == body.thread, Update.revision == 1))
            if not first or (first.category, first.code, first.rep) != (body.category, body.code, body.rep):
                raise HTTPException(403, "Check the original assignment")
            if body.category == "Cover" and body.due:
                raise HTTPException(422, "Assign a new cover date separately")
    else:
        event = field.get(Event, (body.rep, body.visit))
        if not event or event.kind != "visit" or event.payload["code"] != body.code or body.change == "Assign":
            raise HTTPException(422, "Check the original visit")
        v = event.payload
        valid = {"Promise": v["action"], "Cover request": v["outcome"] == "Cover request", "Survey": is_survey(event),
                 "Review": v["outcome"] not in ("Call", "Cover request", "Skipped"),
                 "Order": v["quantity"], "Collection": v["payment"] != "None"}
        initial = source_thread(event, body.category, shop.rep)
        if body.category == "Promise" and field.scalar(select(Event).where(
                Event.rep == body.rep, Event.kind == "resolve",
                Event.payload["visit"].as_string() == body.visit)):
            initial["state"] = "Resolved"
        if not valid[body.category] or initial["thread"] != body.thread:
            raise HTTPException(422, "Check the evidence and action type")
        if body.change == "Return report" and v["outcome"] not in ("Owner", "Staff"):
            raise HTTPException(422, "This visit has no survey to revise. Request clarification instead.")
        if event.result.get("cancelled") and body.change not in ("Reply", "Cancel", "Unresolved", "Reopen"):
            raise HTTPException(422, "A card mismatch requires a new visit")
        if body.change == "Reconcile" and v["payment"] == "Promised":
            raise HTTPException(422, "A promise cannot be reconciled as a payment")
    if body.change == "Approve cover":
        covering = field.get(Rep, body.cover_rep) if body.cover_rep else None
        if not covering or not covering.territory or not body.due or shop.rep != body.rep:
            raise HTTPException(422, "Choose a covering BDM and date for the current outlet assignment")
        key = uuid5(body.id, "cover assignment")
        task = Action(id=key, thread=f"cover:{body.code}:{body.due}", revision=0, code=body.code,
                      rep=covering.code, category="Cover", change="Assign", due=body.due, note=body.note)
        cover = assignment(task, shop, field, office)
        append(office, task, "Manager", key, initial=cover, commit=False)
    with office.no_autoflush:
        return append(office, body, "Manager", body.id, initial=initial)


@router.get("/conversation-version")
def conversation_updates(office: Session = Depends(office_db)):
    return {"version": conversation_version(office)}
