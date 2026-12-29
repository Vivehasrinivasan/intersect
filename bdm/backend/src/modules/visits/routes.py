from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ...shared.config import IST
from ...shared.database import database, Event, Rep, Outlet
from ..auth.routes import current_rep
from ..planning.routes import validate_plan
from .schema import Operation, Beat, Visit, Reply, VisitNote
from .location import public_result
from ..coordination.store import office_engine, history, covered, append, field_categories, is_survey, source_thread
from ..coordination.cover import cover_lock
from .service import assess

router = APIRouter()


@router.post("/sync")
def sync(op: Operation, rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    if op.actor != rep.code:
        raise HTTPException(403, "Switch to the original user to sync")
    key = (rep.code, str(op.id))
    body = op.data
    data = body.model_dump(mode="json")
    if isinstance(body, Visit) and not body.questions:
        data.pop("questions")
    if isinstance(body, Visit) and body.review_previous is None:
        # Keep the original payload shape for retries from older offline clients.
        data.pop("review_previous")
        data.pop("review_current")
    if isinstance(body, Reply):
        if not office_engine():
            raise HTTPException(503, "Manager inbox unavailable")
        with Session(office_engine()) as office:
            initial = None
            parts = body.thread.split(":")
            if body.revision == 0 and len(parts) == 3 and parts[0] == rep.code:
                source = db.get(Event, (rep.code, parts[1]))
                if source and source.kind == "visit" and (
                        parts[2] in field_categories(source) or (parts[2] == "Survey" and is_survey(source))):
                    shop = db.get(Outlet, source.payload["code"])
                    if shop:
                        initial = source_thread(source, parts[2], shop.rep)
                        if parts[2] == "Promise" and db.scalar(select(Event.id).where(Event.rep == rep.code, Event.kind == "resolve",
                                     Event.payload["visit"].as_string() == source.id).limit(1)):
                            initial["state"] = "Resolved"
            result = append(office, body, rep.code, op.id, field=db, initial=initial)
        return {"id": key[1], "result": result}
    existing = db.get(Event, key)
    if existing:
        return receipt(existing, data)
    if isinstance(body, Beat):
        try:
            result = validate_plan(db, rep.code, body)
        except HTTPException as exc:
            if exc.status_code != 409:
                raise
            db.rollback()
            existing = db.get(Event, key)
            if existing:
                return receipt(existing, data)
            raise
    elif isinstance(body, Visit):
        shop = db.get(Outlet, body.code)
        if not shop or not shop.rep:
            raise HTTPException(403, "Outlet outside your assignment")
        if shop.rep != rep.code:
            if body.outcome == "Cover request":
                raise HTTPException(403, "Only the primary BDM can request cover")
            day = body.started.astimezone(IST).date().isoformat()
            if not office_engine():
                raise HTTPException(403, "Outlet outside your assignment")
            with Session(office_engine()) as office:
                cover_lock(office, day)
                assignments = [t for t in history(office, rep.code, at=body.started) if t["owner"] == shop.rep]
                if body.code not in covered(assignments, rep.code, day):
                    raise HTTPException(403, "No active cover for this outlet and date")
                slot = next(t for t in assignments if t["category"] == "Cover" and
                            t["code"] == body.code and t["due"] == day and t["rep"] == rep.code)
                result = assess(body, shop.data, db)
                if not result.get("cancelled"):
                    result["cover"] = True
                    if slot["visit"]:
                        result["cover_request"] = slot["visit"]
                return record_event(db, key, body, data, result)
        result = assess(body, shop.data, db)
    elif isinstance(body, VisitNote):
        raise HTTPException(403, "Request manager approval in the survey before editing its notes")
    else:
        source = db.get(Event, (rep.code, str(body.visit)))
        if not source or source.kind != "visit" or not source.payload.get("action") or source.payload["assignee"] != "BDM":
            raise HTTPException(403, "No assigned follow-up")
        result = {"status": "Resolved"}
    return record_event(db, key, body, data, result)


def record_event(db, key, body, data, result):
    record = Event(rep=key[0], id=key[1], received=datetime.now(IST).isoformat(),
                   kind=body.kind, payload=data, result=result)
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        record = db.get(Event, key)
        if not record:
            raise
    return receipt(record, data)


def receipt(event, data):
    if event.payload != data:
        raise HTTPException(409, "Operation ID already used for a different change")
    return {"id": event.id, "result": public_result(event.result)}
