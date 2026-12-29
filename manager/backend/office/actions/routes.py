from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import office_db
from ..overview.service import source_thread
from src.shared.config import IST, settings
from src.shared.database import database, Outlet, Event, Rep, Plan
from src.modules.coordination.store import append, replay, Update, history, covered
from src.modules.planning.service import eligible
from .schema import Action

router = APIRouter()
SPECIAL = {"Accept exception": "Review", "Accept order": "Order", "Reconcile": "Collection"}


def assignment(body, shop, field, office):
    if body.change != "Assign" or not body.due or body.visit:
        raise HTTPException(422, "Assign a dated task to start this thread")
    if body.category == "Cover":
        if body.rep == shop.rep or not eligible(shop.data) or shop.data["onboarded"] > body.due.isoformat():
            raise HTTPException(422, "Choose another BDM and an eligible outlet")
        if body.thread != f"cover:{body.code}:{body.due}":
            raise HTTPException(422, "Check the cover date and outlet")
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
    previous = replay(office, body.id, "Manager", body.model_dump(mode="json"))
    if previous:
        return previous
    shop, rep = field.get(Outlet, body.code), field.get(Rep, body.rep)
    if not shop or not shop.rep or not rep or not rep.territory:
        raise HTTPException(404, "Check the current outlet and BDM")
    if body.due and body.due < datetime.now(IST).date():
        raise HTTPException(422, "Choose today or a later date")
    if SPECIAL.get(body.change, body.category) != body.category:
        raise HTTPException(422, "Decision does not match this action")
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
        valid = {"Promise": v["action"], "Review": v["outcome"] not in ("Call", "Cover request", "Skipped"),
                 "Order": v["quantity"], "Collection": v["payment"] != "None"}
        initial = source_thread(event, body.category, shop.rep)
        if body.category == "Promise" and field.scalar(select(Event).where(
                Event.rep == body.rep, Event.kind == "resolve",
                Event.payload["visit"].as_string() == body.visit)):
            initial["state"] = "Resolved"
        if not valid[body.category] or initial["thread"] != body.thread:
            raise HTTPException(422, "Check the evidence and action type")
        if body.change == "Reconcile" and v["payment"] == "Promised":
            raise HTTPException(422, "A promise cannot be reconciled as a payment")
    return append(office, body, "Manager", body.id, initial=initial)
