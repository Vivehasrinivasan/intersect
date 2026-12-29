from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from src.modules.visits.location import (
    MAX_ACCURACY_M, MAX_CAPTURE_OFFSET_S, REVIEW_RADIUS_M, compare_location,
)
from src.shared.database import Event, Outlet, database


router = APIRouter()


@router.get("/visits/{rep}/{visit_id}/evidence")
def visit_evidence(rep: str, visit_id: UUID, field: Session = Depends(database)):
    event = field.get(Event, (rep, str(visit_id)))
    if (not event or event.kind != "visit" or
            event.payload["outcome"] in ("Call", "Skipped", "Cover request")):
        raise HTTPException(404, "On-site visit evidence unavailable")

    snapshot = event.result.get("location_snapshot")
    if snapshot is None:
        outlet = field.get(Outlet, event.payload["code"])
        pin = outlet.data["pin"] if outlet else None
        radius, max_accuracy, max_offset = REVIEW_RADIUS_M, MAX_ACCURACY_M, MAX_CAPTURE_OFFSET_S
    else:
        pin = snapshot["pin"]
        radius, max_accuracy, max_offset = (snapshot[key] for key in ("radius_m", "max_accuracy_m", "max_offset_s"))

    fix = event.payload.get("fix")
    offset = None
    comparison = None
    if fix:
        captured = datetime.fromisoformat(fix["captured"])
        started = datetime.fromisoformat(event.payload["started"])
        offset = abs((captured - started).total_seconds())
        if pin is not None:
            comparison = compare_location(pin, (fix["lat"], fix["lng"]), fix["accuracy"], radius)

    return dict(
        pin=pin, pin_source="assessment" if snapshot is not None else "current",
        assessed_at=snapshot["assessed_at"] if snapshot is not None else None,
        fix=fix, radius_m=radius, max_accuracy_m=max_accuracy, max_offset_s=max_offset,
        capture_offset_s=offset, comparison=comparison,
        original=dict(proximity=event.result.get("proximity", "Unavailable"),
                      distance_m=event.result.get("metres"), card=event.result.get("card"),
                      ambiguous=bool(event.result.get("ambiguous"))),
    )
