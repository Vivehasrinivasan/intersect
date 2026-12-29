"""Short-lived counter check-ins, separate from the offline visit queue."""
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...shared.config import IST, settings
from ...shared.database import Event, LiveCheckIn, Outlet, Rep, database
from ..auth.routes import current_rep
from ..coordination.store import covered, history, office_engine
from .location import MAX_CAPTURE_OFFSET_S, counter_identity
from .schema import Fix, StrictModel, Text


router = APIRouter()
LIVE_MINUTES = 15


class DraftKey(StrictModel):
    code: Text = Field(min_length=1)
    started: AwareDatetime


class CheckIn(DraftKey):
    card: Text = Field(min_length=1)
    fix: Fix


def submitted(rep, code, started):
    return select(Event.id).where(
        Event.rep == rep,
        Event.kind == "visit",
        Event.payload["code"].as_string() == code,
        Event.payload["started"].as_string() == started,
    ).exists()


def timestamp(value):
    return value.astimezone(IST).isoformat(timespec="microseconds")


@router.post("/live-check-in")
def check_in(body: CheckIn, rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    now = datetime.now(IST)
    day = now.date().isoformat()
    if (body.started.astimezone(IST).date().isoformat() != day
            or abs((body.fix.captured - now).total_seconds()) > MAX_CAPTURE_OFFSET_S):
        raise HTTPException(422, "Live check-in needs a fresh GPS reading on today's visit.")

    shop = db.get(Outlet, body.code)
    if not shop or not shop.rep:
        raise HTTPException(403, "Outlet outside your assignment.")
    if shop.rep != rep.code:
        manager = office_engine()
        if not manager:
            raise HTTPException(403, "No active cover for this outlet today.")
        with Session(manager) as office:
            assignments = [item for item in history(office, rep.code) if item["owner"] == shop.rep]
            if shop.code not in covered(assignments, rep.code, day):
                raise HTTPException(403, "No active cover for this outlet today.")

    identity = counter_identity(body.card, shop.code, settings.shop_cards)
    if not identity:
        raise HTTPException(422, "The entered shop code does not match this counter.")

    fix = body.fix
    started = body.model_dump(mode="json")["started"]
    # Serialize changes to one BDM's slot. The live feed also checks for a visit
    # committed concurrently through the independent offline sync endpoint.
    db.scalar(select(Rep.code).where(Rep.code == rep.code).with_for_update())
    if db.scalar(select(submitted(rep.code, shop.code, started))):
        raise HTTPException(409, "This visit has already been submitted.")
    db.execute(delete(LiveCheckIn).where(LiveCheckIn.expires <= timestamp(now)))
    previous = db.get(LiveCheckIn, rep.code)
    if previous and datetime.fromisoformat(previous.fix["captured"]) > fix.captured:
        raise HTTPException(409, "A newer live check-in is already active.")
    expires = timestamp(now + timedelta(minutes=LIVE_MINUTES))
    db.merge(LiveCheckIn(
        rep=rep.code, code=shop.code, started=started, day=day, expires=expires,
        fix=fix.model_dump(mode="json"), pin=shop.data["pin"], identity=identity,
    ))
    db.commit()
    return {"expires": expires}


@router.post("/live-check-in/end")
def end_check_in(body: DraftKey, rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    db.execute(delete(LiveCheckIn).where(
        LiveCheckIn.rep == rep.code,
        LiveCheckIn.code == body.code,
        LiveCheckIn.started == body.model_dump(mode="json")["started"],
    ))
    db.commit()
    return {"ok": True}
