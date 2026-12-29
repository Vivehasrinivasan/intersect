from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.modules.visits.live import submitted, timestamp
from src.modules.visits.location import MAX_ACCURACY_M, REVIEW_RADIUS_M, compare_location
from src.shared.config import IST
from src.shared.database import LiveCheckIn, Outlet, Rep, database


router = APIRouter()


@router.get("/live-check-ins")
def live_check_ins(field: Session = Depends(database)):
    now = datetime.now(IST)
    rows = field.execute(
        select(LiveCheckIn, Rep, Outlet).join(Rep, Rep.code == LiveCheckIn.rep)
        .join(Outlet, Outlet.code == LiveCheckIn.code)
        .where(
            LiveCheckIn.day == now.date().isoformat(),
            LiveCheckIn.expires > timestamp(now),
            ~submitted(LiveCheckIn.rep, LiveCheckIn.code, LiveCheckIn.started),
        )
        .order_by(LiveCheckIn.expires.desc())
    )
    results = []
    for check_in, rep, shop in rows:
        fix = check_in.fix
        comparison = None
        location_status = "Missing pin"
        if check_in.pin is not None:
            comparison = compare_location(check_in.pin, (fix["lat"], fix["lng"]), fix["accuracy"], REVIEW_RADIUS_M)
            if comparison["relationship"] == "outside":
                location_status = "Outside radius"
            elif comparison["relationship"] == "within" and fix["accuracy"] <= MAX_ACCURACY_M:
                location_status = "Within radius"
            else:
                location_status = "GPS uncertain"
        results.append(dict(
            rep=rep.code, name=rep.name, territory=rep.territory,
            shop=shop.data["name"], code=shop.code, cover=shop.rep != rep.code,
            identity=check_in.identity, fix=fix, pin=check_in.pin,
            comparison=comparison, location_status=location_status, radius_m=REVIEW_RADIUS_M, expires=check_in.expires,
        ))
    return results
