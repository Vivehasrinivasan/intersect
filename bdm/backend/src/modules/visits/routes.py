from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ...shared.config import IST
from ...shared.database import database, Event, Rep, Outlet
from ..auth.routes import current_rep
from ..planning.routes import validate_plan
from .schema import Operation, Beat, Visit, Reply
from ..coordination.store import office_engine, history, covered, append
from .service import assess

router = APIRouter()


@router.post("/sync")
def sync(op: Operation, rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    if op.actor != rep.code:
        raise HTTPException(403, "Switch to the original user to sync")
    key = (rep.code, str(op.id))
    body = op.data
    data = body.model_dump(mode="json")
    if isinstance(body, Reply):
        if not office_engine():
            raise HTTPException(503, "Manager inbox unavailable")
        with Session(office_engine()) as office:
            result = append(office, body, rep.code, op.id, field=db)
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
            day = body.started.astimezone(IST).date().isoformat()
            if not office_engine():
                raise HTTPException(403, "Outlet outside your assignment")
            with Session(office_engine()) as office:
                assignments = [t for t in history(office, rep.code) if t["owner"] == shop.rep
                               and datetime.fromisoformat(t["messages"][0]["at"]) <= body.started]
                if body.code not in covered(assignments, rep.code, day):
                    raise HTTPException(403, "No active cover for this outlet and date")
        result = assess(body, shop.data, db)
    else:
        source = db.get(Event, (rep.code, str(body.visit)))
        if not source or source.kind != "visit" or not source.payload.get("action") or source.payload["assignee"] != "BDM":
            raise HTTPException(403, "No assigned follow-up")
        result = {"status": "Resolved"}
    record = Event(rep=rep.code, id=key[1], received=datetime.now(IST).isoformat(),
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
    return {"id": event.id, "result": event.result}
