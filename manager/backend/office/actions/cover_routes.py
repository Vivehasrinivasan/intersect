from datetime import date, datetime, timedelta
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import office_db
from src.shared.config import IST, settings
from src.shared.database import Event, Outlet, Plan, Rep, database
from src.modules.coordination.cover import (active_cover, completed_cover, cover_lock, cover_outlets,
    cover_threads, outlet_label, recent_locations, request_view)
from src.modules.coordination.store import CoverRequest, RepLocation, Update, history
from src.modules.planning.service import distance, eligible
from src.modules.visits.schema import StrictModel, Text

router = APIRouter(prefix="/cover-requests")


class CoverDecision(StrictModel):
    revision: int = Field(ge=1)
    action: Literal["assign", "decline"]
    assignments: dict[Text, Text] = Field(default_factory=dict, max_length=100)
    note: Text = ""


class LegacyCover(StrictModel):
    thread: Text = Field(min_length=1)


def directory(field):
    people = {rep.code: rep for rep in field.scalars(select(Rep).where(Rep.territory != ""))}
    shops = {shop.code: shop for shop in field.scalars(select(Outlet).where(Outlet.rep != ""))}
    return people, shops


def find(office, key):
    row = office.get(CoverRequest, str(key))
    if row is None:
        raise HTTPException(404, "Cover request unavailable.")
    return row


@router.get("")
def requests(field: Session = Depends(database), office: Session = Depends(office_db)):
    rows = list(office.scalars(select(CoverRequest).order_by(CoverRequest.created.desc())))
    people, shops = directory(field)
    slots = cover_threads(history(office))
    return [request_view(row, slots, shops, people) for row in rows]


@router.post("/adopt")
def adopt(body: LegacyCover, field: Session = Depends(database), office: Session = Depends(office_db)):
    def latest():
        return office.scalar(select(Update).where(Update.thread == body.thread)
                            .order_by(Update.revision.desc()).limit(1))

    original = latest()
    if not original or original.category != "Cover":
        raise HTTPException(404, "Cover assignment unavailable.")
    cover_lock(office, original.due)
    slot = latest()
    if slot.visit:
        return {"id": slot.visit}
    if slot.state == "Cancelled":
        raise HTTPException(409, "This cover assignment was cancelled.")
    key = str(uuid5(NAMESPACE_URL, "intersect:legacy-cover:"+slot.thread))
    source = office.scalar(select(Update).where(Update.category == "Cover request", Update.code == slot.code,
        Update.rep == slot.owner, Update.due == slot.due, Update.change == "Approve cover")
        .order_by(Update.at.desc()).limit(1))
    event = field.get(Event, (slot.owner, source.visit)) if source else None
    office.add(CoverRequest(id=key, owner=slot.owner, day=slot.due, requested=[slot.code], outlets=[slot.code],
        reason=event.payload["action"] if event else slot.note or "Individual cover assignment",
        created=event.received if event else slot.at, state="Approved", revision=1,
        note=slot.note, legacy_visit=event.id if event else ""))
    office.add(Update(id=str(uuid4()), thread=slot.thread, revision=slot.revision+1, rep=slot.rep,
        owner=slot.owner, code=slot.code, visit=key, category="Cover", actor="Manager",
        at=datetime.now(IST).isoformat(), change="Link cover request", note=slot.note,
        due=slot.due, state=slot.state, decision=slot.decision, command={"request":key}))
    office.commit()
    return {"id":key}


@router.get("/{key}")
def review(key: UUID, field: Session = Depends(database), office: Session = Depends(office_db)):
    row = find(office, key)
    people, shops = directory(field)
    slots = cover_threads(history(office))
    completion = completed_cover(field, row.day, row.outlets)
    data = request_view(row, slots, shops, people, completion)
    data["available"] = [outlet_label(shop.code, shops, people) for shop in shops.values()
        if shop.rep == row.owner and eligible(shop.data) and shop.data["onboarded"] <= row.day and
        (not active_cover(slots.get((row.day, shop.code))) or slots[row.day, shop.code]["visit"] == row.id)]
    data["team"] = [dict(code=p.code, name=p.name, territory=p.territory)
                    for p in people.values() if p.code != row.owner]
    data["changes"] = [dict(at=item.at, change=item.change, outlet=outlet_label(item.code, shops, people),
                            name=people[item.rep].name if item.rep in people else "Former BDM")
                       for item in office.scalars(select(Update).where(Update.category == "Cover", Update.visit == row.id)
                                                   .order_by(Update.at.desc(), Update.id))]
    return data


@router.get("/{key}/nearby")
def nearby(key: UUID, outlet: str, field: Session = Depends(database), office: Session = Depends(office_db)):
    row = find(office, key)
    shop = cover_outlets(field, row.owner, [outlet], row.day)[outlet]
    people, shops = directory(field)
    now = datetime.now(IST)
    locations = recent_locations(office, RepLocation, now)
    slots = cover_threads(history(office))
    day = date.fromisoformat(row.day)
    monday = day - timedelta(days=day.weekday())
    plans = {plan.rep: plan.days for plan in field.scalars(select(Plan).where(Plan.week == monday.isoformat()))}
    incoming = {}
    for (cover_day, code), slot in slots.items():
        if active_cover(slot) and code in shops and monday.isoformat() <= cover_day <= (monday+timedelta(days=6)).isoformat():
            incoming.setdefault((slot["rep"], cover_day), []).append(code)
    output = []
    for rep in people.values():
        if rep.code == row.owner:
            continue
        fix = locations.get(rep.code)
        pin = shop.data.get("pin")
        km = round(distance(pin, (fix.lat, fix.lng))/1000, 1) if fix and pin else None
        week = []
        for offset in range(7):
            date_key = (monday+timedelta(days=offset)).isoformat()
            planned = [code for code in plans.get(rep.code, {}).get(date_key, []) if code in shops and
                       not (active_cover(slots.get((date_key, code))) and slots[date_key, code]["owner"] == rep.code)]
            covers = incoming.get((rep.code, date_key), [])
            week.append(dict(day=date_key, stops=[dict(**outlet_label(code, shops, people), cover=False)
                for code in planned] + [dict(**outlet_label(code, shops, people), cover=True) for code in covers]))
        load = len(week[day.weekday()]["stops"])
        output.append(dict(code=rep.code, name=rep.name, territory=rep.territory, km=km, load=load,
                           captured=fix.captured if fix else None, accuracy=fix.accuracy if fix else None,
                           has_plan=rep.code in plans, week=week))
    primary = people.get(row.owner)
    output.sort(key=lambda r: (r["km"] is None, r["km"] or 0,
                               r["territory"] != (primary.territory if primary else ""), r["load"], r["name"]))
    return dict(candidates=output, target=settings.stops_per_day, mapped=bool(shop.data.get("pin")))


@router.post("/{key}")
def decide(key: UUID, body: CoverDecision, field: Session = Depends(database), office: Session = Depends(office_db)):
    row = find(office, key)
    cover_lock(office, row.day)
    row = office.scalar(select(CoverRequest).where(CoverRequest.id == str(key)).with_for_update()
                        .execution_options(populate_existing=True))
    if row.revision != body.revision:
        raise HTTPException(409, "This request changed. Reopen it to get the latest assignments.")
    if row.state == "Declined" or (body.action == "assign" and row.day < datetime.now(IST).date().isoformat()):
        raise HTTPException(409, "This request is closed for assignment changes.")
    if body.action == "decline":
        if row.state != "Pending" or not body.note or body.assignments:
            raise HTTPException(422, "Add a reason to decline a pending request.")
        row.state = "Declined"
    else:
        if not body.assignments and row.state == "Pending":
            raise HTTPException(422, "Assign at least one outlet or decline the request.")
        done = completed_cover(field, row.day, row.outlets)
        slots = cover_threads(history(office))
        retained = set()
        for code in row.outlets:
            current = slots.get((row.day, code))
            if code in done and active_cover(current) and current["visit"] == row.id:
                if body.assignments.get(code) != current["rep"]:
                    raise HTTPException(409, "A visit was completed. Refresh and keep its assignment.")
                retained.add(code)
        cover_outlets(field, row.owner, set(body.assignments) - retained, row.day)
        reps = {p.code for p in field.scalars(select(Rep).where(Rep.territory != ""))}
        if any(rep not in reps or rep == row.owner for code, rep in body.assignments.items() if code not in retained):
            raise HTTPException(422, "Select a different BDM for each outlet.")
        for code in sorted((set(row.outlets) | set(body.assignments)) - retained):
            current = slots.get((row.day, code))
            belongs = active_cover(current) and current["visit"] == row.id
            rep = body.assignments.get(code)
            if rep and active_cover(current) and not belongs:
                raise HTTPException(409, "An outlet is already assigned to another cover request for this date.")
            if rep and code in done:
                raise HTTPException(409, "An outlet already has a completed cover visit for this date.")
            if (not rep and not belongs) or (belongs and current["rep"] == rep):
                continue
            change = "Remove cover" if not rep else "Transfer cover" if belongs else "Assign cover"
            office.add(Update(id=str(uuid4()), thread=f"cover:{code}:{row.day}",
                revision=current["revision"]+1 if current else 1, rep=rep or current["rep"], owner=row.owner,
                code=code, visit=row.id, category="Cover", actor="Manager", at=datetime.now(IST).isoformat(),
                change=change, note=body.note, due=row.day, state="Assigned" if rep else "Cancelled",
                decision="", command={"request": row.id}))
        row.outlets = list(body.assignments)
        row.state = "Approved" if row.outlets else "Cancelled"
    row.revision += 1
    row.note = body.note
    try:
        office.commit()
    except IntegrityError:
        office.rollback()
        raise HTTPException(409, "An assignment changed. Reopen the request and try again.") from None
    return {"state": row.state, "revision": row.revision}
