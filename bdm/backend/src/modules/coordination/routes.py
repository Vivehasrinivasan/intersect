from datetime import date, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...shared.config import IST
from ...shared.database import Rep, database
from ..auth.routes import current_rep
from ..visits.schema import Fix, StrictModel, Text
from .cover import active_cover, cover_lock, cover_outlets, cover_threads
from .store import CoverRequest, RepLocation, history, office_engine, conversation_version

router = APIRouter()


class RequestCover(StrictModel):
    id: UUID
    day: date
    outlets: list[Text] = Field(min_length=1, max_length=100)
    reason: Text = Field(min_length=1)


class SharedLocation(Fix):
    actor: Text


def coordination_db():
    engine = office_engine()
    if engine is None:
        raise HTTPException(503, "Temporary cover is unavailable. Try again later.")
    with Session(engine) as session:
        yield session


@router.get("/conversation-version")
def conversation_updates(rep: Rep = Depends(current_rep), office: Session = Depends(coordination_db)):
    return {"version": conversation_version(office, rep.code)}


@router.post("/cover-requests", status_code=201)
def request_cover(body: RequestCover, rep: Rep = Depends(current_rep),
                  field: Session = Depends(database), office: Session = Depends(coordination_db)):
    day, key = body.day.isoformat(), str(body.id)
    codes = list(dict.fromkeys(body.outlets))
    cover_lock(office, day)
    row = office.get(CoverRequest, key)
    if row:
        if (row.owner, row.day, row.requested, row.reason) != (rep.code, day, codes, body.reason):
            raise HTTPException(409, "This request was already submitted with different details.")
        return {"id": key, "state": row.state}
    now = datetime.now(IST)
    if body.day < now.date():
        raise HTTPException(422, "Choose today or a future date.")
    cover_outlets(field, rep.code, codes, day)
    pending = office.scalars(select(CoverRequest).where(
        CoverRequest.owner == rep.code, CoverRequest.day == day, CoverRequest.state == "Pending"))
    slots = cover_threads(history(office, rep.code))
    if (any(set(codes).intersection(item.outlets) for item in pending) or
            any(active_cover(slots.get((day, code))) for code in codes)):
        raise HTTPException(409, "A selected outlet already has a request or assignment for that date.")
    office.add(CoverRequest(id=key, owner=rep.code, day=day, requested=codes, outlets=codes, reason=body.reason,
                            created=now.isoformat(), state="Pending", revision=1, note=""))
    office.commit()
    return {"id": key, "state": "Pending"}


@router.post("/cover-location")
def share_location(fix: SharedLocation, rep: Rep = Depends(current_rep), office: Session = Depends(coordination_db)):
    if fix.actor != rep.code:
        raise HTTPException(403, "Sign in as the BDM sharing this location.")
    now = datetime.now(IST)
    if not now - timedelta(minutes=5) <= fix.captured <= now + timedelta(seconds=30):
        raise HTTPException(422, "Read a fresh location before sharing.")
    if fix.accuracy > 2000:
        raise HTTPException(422, "Location is too imprecise. Move outdoors or skip sharing.")
    cover_lock(office, f"location:{rep.code}")
    row = office.get(RepLocation, rep.code)
    if not row or datetime.fromisoformat(row.captured) < fix.captured:
        office.merge(RepLocation(rep=rep.code, lat=round(fix.lat, 3), lng=round(fix.lng, 3),
                                 captured=fix.captured.astimezone(IST).isoformat(),
                                 accuracy=max(150, fix.accuracy)))
        office.commit()
    return {"ok": True}
