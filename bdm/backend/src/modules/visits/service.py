from datetime import datetime, timedelta
from fastapi import HTTPException
from sqlalchemy import select
from ...shared.config import IST, settings
from ...shared.database import Outlet
from ..planning.service import distance
from .location import MAX_ACCURACY_M, MAX_CAPTURE_OFFSET_S, REVIEW_RADIUS_M, compare_location, counter_identity
from .middleware import auto_cancel_result, check_card_mismatch


def assess(visit, shop, db):
    assessed = datetime.now(IST)
    if visit.finished > assessed + timedelta(minutes=5):
        raise HTTPException(422, "Check the time on this device")
    if visit.due and visit.due < visit.started.astimezone(IST).date():
        raise HTTPException(422, "Follow-up predates the visit")
    if visit.review_current and visit.review_current > visit.started.astimezone(IST).date():
        raise HTTPException(422, "Purchase comparison cannot extend past the visit date")
    if visit.quantity and shop["status"] in ("hold", "inactive", ""):
        raise HTTPException(422, "Account needs clearance before an order")
    if visit.outcome == "Call":
        return {"status": "Remote call"}
    if visit.outcome in ("Skipped","Cover request"):
        return {"status": visit.outcome}
    card = "Missing"
    identity = None
    if visit.card:
        mismatch = check_card_mismatch(visit.card, shop["code"], db)
        if mismatch:
            return auto_cancel_result(shop, mismatch, assessed)
        identity = counter_identity(visit.card, shop["code"], settings.shop_cards)
        card = {"Shop card": "Matched", "Shop number": "Shop number matched"}.get(identity, "Unregistered")
    fix = visit.fix
    pin = shop["pin"]
    proximity, metres = "Unavailable", None
    ambiguous = shop["nearby"] or shop["shared"]
    if fix and pin and abs((fix.captured-visit.started).total_seconds()) <= MAX_CAPTURE_OFFSET_S:
        point = [fix.lat, fix.lng]
        comparison = compare_location(pin, point, fix.accuracy, REVIEW_RADIUS_M)
        metres = comparison["distance_m"]
        proximity = "Uncertain"
        if comparison["relationship"] == "outside":
            proximity = "Outside"
        elif comparison["relationship"] == "within" and fix.accuracy <= MAX_ACCURACY_M:
            proximity = "Near"
            for other in db.scalars(select(Outlet).where(Outlet.code != shop["code"], Outlet.rep != "")):
                other_pin = other.data["pin"]
                if other_pin and distance(point, other_pin) <= REVIEW_RADIUS_M + fix.accuracy:
                    ambiguous = True
                    break
    supported = proximity == "Near" and card == "Matched" and not ambiguous
    if not supported and not visit.exception and not (identity and fix):
        raise HTTPException(422, "Add a location or card exception reason")
    status = "Needs review"
    if visit.outcome not in ("Owner", "Staff"):
        status = "Attempt"
    elif supported and visit.recap != "Disputed":
        status = "Supported"
    return dict(status=status, proximity=proximity, card=card, ambiguous=ambiguous, metres=metres,
                location_snapshot=dict(pin=pin, assessed_at=assessed.isoformat(), rule_version=1,
                    radius_m=REVIEW_RADIUS_M, max_accuracy_m=MAX_ACCURACY_M, max_offset_s=MAX_CAPTURE_OFFSET_S))
