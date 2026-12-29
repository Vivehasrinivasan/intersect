from datetime import datetime, timedelta
from fastapi import HTTPException
from sqlalchemy import select
from ...shared.config import IST, settings
from ...shared.database import Outlet
from ..planning.service import distance


def assess(visit, shop, db):
    if visit.finished > datetime.now(IST) + timedelta(minutes=5):
        raise HTTPException(422, "Check the time on this device")
    if visit.due and visit.due < visit.started.astimezone(IST).date():
        raise HTTPException(422, "Follow-up predates the visit")
    if visit.quantity and shop["status"] in ("hold", "inactive", ""):
        raise HTTPException(422, "Account needs clearance before an order")
    if visit.outcome == "Call":
        return {"status": "Remote call"}
    if visit.outcome in ("Skipped","Cover request"):
        return {"status": visit.outcome}
    card = "Missing"
    if visit.card:
        expected = settings.shop_cards.get(shop["code"])
        if visit.card in settings.shop_cards.values() and visit.card != expected:
            raise HTTPException(409, "This card belongs to another counter. Check the outlet.")
        card = "Matched" if expected == visit.card else "Unregistered"
    fix = visit.fix
    proximity, metres = "Unavailable", None
    ambiguous = shop["nearby"] or shop["shared"]
    if fix and shop["pin"] and abs((fix.captured-visit.started).total_seconds()) <= 30:
        point = [fix.lat, fix.lng]
        metres = distance(point, shop["pin"])
        proximity = "Uncertain"
        if metres - fix.accuracy > 50:
            proximity = "Outside"
        elif metres + fix.accuracy <= 50 and fix.accuracy <= 30:
            proximity = "Near"
            for other in db.scalars(select(Outlet).where(Outlet.code != shop["code"], Outlet.rep != "")):
                pin = other.data["pin"]
                if pin and distance(point, pin) <= 50 + fix.accuracy:
                    ambiguous = True
                    break
    supported = proximity == "Near" and card == "Matched" and not ambiguous
    if not supported and not visit.exception:
        raise HTTPException(422, "Add a location or card exception reason")
    status = "Needs review"
    if visit.outcome not in ("Owner", "Staff"):
        status = "Attempt"
    elif supported and visit.recap != "Disputed":
        status = "Supported"
    return dict(status=status, proximity=proximity, card=card, ambiguous=ambiguous, metres=metres)
