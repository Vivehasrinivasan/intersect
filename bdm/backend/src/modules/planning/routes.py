from datetime import date, datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from ...shared.config import IST, settings
from ...shared.database import database, Event, Plan, Rep, Outlet
from ..auth.routes import current_rep
from ..visits.schema import Beat
from .service import prioritize, propose, eligible
from ..coordination.store import office_engine, inbox, covered

router = APIRouter()


def minutes(clock):
    hour, minute = map(int, clock.split(":"))
    return hour * 60 + minute


def validate_plan(db, rep, beat):
    dates = {beat.week + timedelta(days=i) for i in range(7)}
    codes = [code for day in beat.days.values() for code in day]
    if beat.week.weekday() or set(beat.days) != dates or len(set(codes)) != len(codes):
        raise HTTPException(422, "Use one stop per outlet within the selected week")
    if not set(beat.appointments).issubset(codes):
        raise HTTPException(422, "Appointment needs a scheduled stop")
    if not set(beat.shifts).issubset(dates):
        raise HTTPException(422, "Shift outside this week")
    for day, stops in beat.days.items():
        shift = beat.shifts.get(day)
        start = minutes(shift.start) if shift else 0
        end = minutes(shift.end) if shift else 1440
        if end <= start or (end - start - (shift.breakMinutes if shift else 0)) < 20*len(stops):
            raise HTTPException(422, "Insufficient working time")
        cursor = start
        for code in stops:
            if code in beat.appointments:
                appointment = minutes(beat.appointments[code])
                if appointment < cursor:
                    raise HTTPException(422, "Check appointment order and allow 20 minutes per stop")
                cursor = appointment
            cursor += 20
        if cursor > end:
            raise HTTPException(422, "Last stop extends beyond the shift")
    allowed = {s.code for s in db.scalars(select(Outlet).where(Outlet.rep == rep)) if eligible(s.data)}
    if not set(codes) <= allowed:
        raise HTTPException(403, "Check assigned outlets and account status")
    original = db.get(Plan, (rep, beat.week.isoformat()))
    baseline = original.days if original and beat.revision == 0 else None
    changed = db.execute(update(Plan).where(Plan.rep == rep, Plan.week == beat.week.isoformat(),
                        Plan.revision == beat.revision).values(
                        revision=beat.revision + 1, days=beat.model_dump(mode="json")["days"]))
    if not changed.rowcount:
        raise HTTPException(409, "Beat changed elsewhere. Review the latest schedule.")
    return {"revision": beat.revision + 1, "baseline": baseline}


@router.get("/field-pack")
def pack(week: date | None = None, rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    today = datetime.now(IST).date()
    monday = week or today
    monday -= timedelta(days=monday.weekday())
    shops = [s.data for s in db.scalars(select(Outlet).where(Outlet.rep == rep.code))]
    threads, manager_issue = [], False
    try:
        if office_engine():
            with Session(office_engine()) as office:
                threads = inbox(office, rep.code)
    except (SQLAlchemyError, RuntimeError):
        manager_issue = True
    temporary = covered(threads, rep.code, today.isoformat())
    extra = []
    if temporary:
        extra = [dict(s.data, cover=True) for s in db.scalars(select(Outlet).where(Outlet.code.in_(temporary)))
                 if s.rep and s.rep != rep.code and any(t["owner"] == s.rep and t["code"] == s.code
                 for t in threads if t["category"] == "Cover" and t["due"] == today.isoformat())]
    reviewed = {t["visit"] for t in threads if t["category"] == "Review" and
                t["decision"] == "Accept exception" and t["state"] in ("Resolved", "Confirmed")}
    under_review = {t["visit"] for t in threads if t["category"] == "Review"}
    events = list(db.scalars(select(Event).where(Event.rep == rep.code, Event.kind != "beat")
                             .order_by(Event.received.desc())))
    conversations = {}
    visible = {s["code"] for s in shops + extra}
    records = []
    for event in events:
        payload = event.payload
        if event.kind == "visit":
            if payload["code"] not in visible:
                continue
            supported = event.result["status"] == "Supported" and event.id not in under_review
            if payload["outcome"] in ("Owner", "Staff") and (supported or event.id in reviewed):
                day = datetime.fromisoformat(payload["started"]).astimezone(IST).date().isoformat()
                conversations[payload["code"]] = max(conversations.get(payload["code"], ""), day)
        records.append(dict(id=event.id, data=payload, result=event.result, received=event.received))
    ranked = prioritize(shops, today, conversations)
    key = (rep.code, monday.isoformat())
    plan = db.get(Plan, key)
    if not plan:
        previous = db.get(Plan, (rep.code, (monday-timedelta(days=7)).isoformat()))
        used = {c for stops in previous.days.values() for c in stops} if previous else set()
        available = sum(s["eligible"] and s["pin"] is not None and s["code"] not in used for s in ranked)
        if available < 7 * settings.stops_per_day:
            used.clear()
        reserved = {t["due"]: len(covered(threads, rep.code, t["due"]))
                    for t in threads if t["category"] == "Cover"}
        plan = Plan(rep=rep.code, week=key[1], days=propose(ranked, monday, today, used, reserved))
        db.add(plan)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            plan = db.get(Plan, key)
    allowed = {s["code"] for s in ranked if s["eligible"]}
    days = {day: [code for code in codes if code in allowed] for day, codes in plan.days.items()}
    appointments = {}
    shifts = {}
    if plan.revision:
        latest = db.scalar(select(Event).where(Event.rep == rep.code, Event.kind == "beat",
            Event.payload["week"].as_string() == key[1], Event.result["revision"].as_integer() == plan.revision))
        if latest:
            appointments = {k:v for k,v in latest.payload.get("appointments",{}).items() if k in allowed}
            shifts = latest.payload.get("shifts", {})
    for s in prioritize(extra, today, conversations):
        s.update(eligible=False, reason="Temporary cover")
        ranked.append(s)
    return dict(rep=dict(code=rep.code, name=rep.name, territory=rep.territory),
                threads=threads, managerIssue=manager_issue,
                today=today, week=monday, days=days, appointments=appointments, shifts=shifts, revision=plan.revision, shops=ranked, events=records,
                synced=datetime.now(IST), capacity=settings.stops_per_day)


