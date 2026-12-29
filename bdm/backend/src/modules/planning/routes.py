from datetime import date, datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from ...shared.config import IST, settings
from ...shared.database import database, Event, Plan, Rep, Outlet
from ..auth.routes import current_rep
from ..visits.schema import Beat
from ..visits.location import public_result
from .service import prioritize, propose, eligible
from ..coordination.store import CoverRequest, office_engine, inbox, covered, action_for
from ..coordination.cover import active_cover, cover_threads, field_cover_progress, request_view

router = APIRouter()


def minutes(clock):
    hour, minute = map(int, clock.split(":"))
    return hour * 60 + minute


def beat_revisions(events):
    previous = events[0].result.get("baseline") if events else None
    for event in events:
        days = event.payload["days"]
        yield dict(revision=event.result.get("revision"), at=event.received, reason=event.payload["reason"],
                   before=previous, days=days)
        previous = days


def outlet_reports(db, visible, today, people):
    start_month = today.year * 12 + today.month - 6
    year, month = divmod(start_month, 12)
    start = date(year, month + 1, 1)
    visits = db.scalars(select(Event).where(Event.kind == "visit", Event.received >= start.isoformat(),
                       Event.payload["code"].as_string().in_(visible)).order_by(Event.received.desc(), Event.id.desc()))
    reports = []
    for event in visits:
        data = event.payload
        day = datetime.fromisoformat(data["started"]).astimezone(IST).date()
        if data["outcome"] in ("Call", "Skipped", "Cover request") or not start <= day <= today:
            continue
        name, territory = people.get(event.rep, ("Former BDM", ""))
        reports.append(dict(id=event.id, rep=event.rep, visitor=name, territory=territory,
                            status=event.result["status"], cover=bool(event.result.get("cover")),
                            data={k: v for k, v in data.items() if k not in ("fix", "card")}))
    if reports:
        by_key = {(report["rep"], report["id"]): report for report in reports}
        # Query revisions within the same bounded window, avoiding per-visit requests.
        edits = db.scalars(select(Event).where(Event.kind == "visit_note", Event.received >= start.isoformat())
                           .order_by(Event.received, Event.id))
        for edit in edits:
            report = by_key.get((edit.rep, edit.payload["visit"]))
            if report:
                report["data"].update({key: edit.payload[key] for key in ("review", "blocker", "questions")})
    return reports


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
    shops = [dict(s.data, territory=rep.territory) for s in db.scalars(select(Outlet).where(Outlet.rep == rep.code))]
    threads, requests, manager_issue = [], [], False
    try:
        if office_engine():
            with Session(office_engine()) as office:
                threads = inbox(office, rep.code)
                requests = list(office.scalars(select(CoverRequest).where(CoverRequest.owner == rep.code)
                                              .order_by(CoverRequest.created.desc())))
    except (SQLAlchemyError, RuntimeError):
        manager_issue = True
    slots = cover_threads(threads)
    upcoming = {}
    for (_, code), slot in sorted(slots.items()):
        if active_cover(slot) and slot["rep"] == rep.code and slot["owner"] != rep.code and slot["due"] >= today.isoformat():
            upcoming.setdefault(code, []).append(slot["due"])
    temporary = set(upcoming)
    extra = []
    if temporary:
        extra = [dict(s.data, cover=True, cover_day=upcoming[s.code][0], cover_days=upcoming[s.code],
                      territory=owner.territory, primary_name=owner.name)
                 for s, owner in db.execute(select(Outlet, Rep).join(Rep, Outlet.rep == Rep.code)
                                           .where(Outlet.code.in_(temporary)))
                 if s.rep != rep.code and all(slots[day, s.code]["owner"] == s.rep for day in upcoming[s.code])]
    reviewed = {t["visit"] for t in threads if t["category"] == "Review" and
                t["decision"] == "Accept exception" and t["state"] in ("Resolved", "Confirmed")}
    under_review = {t["visit"] for t in threads if t["category"] == "Review"}
    events = list(db.scalars(select(Event).where(Event.rep == rep.code, Event.kind != "beat")
                             .order_by(Event.received.desc(), Event.id.desc())))
    sources = {event.id: event for event in events if event.kind == "visit"}
    cover_codes = {t["code"] for t in threads if t["category"] == "Cover" and t["rep"] == rep.code}
    cover_directory = {s.code: (s.data["name"] if s.data["name"] != s.code else "Outlet name unavailable", owner.territory)
                       for s, owner in db.execute(select(Outlet, Rep).join(Rep, Outlet.rep == Rep.code)
                                                 .where(Outlet.code.in_(cover_codes)))} if cover_codes else {}
    directory = {item.code: item for item in db.scalars(select(Rep))}
    people = {item.code: (item.name, item.territory) for item in directory.values()}
    request_codes = {code for request in requests for code in request.requested + request.outlets}
    request_shops = {item.code: item for item in db.scalars(select(Outlet).where(
        Outlet.code.in_(request_codes), Outlet.rep == rep.code))} if request_codes else {}
    progress = field_cover_progress(db, slots, requests)
    for thread in threads:
        thread["action_for"] = action_for(thread, sources.get(thread["visit"]))
        thread["rep_name"], thread["rep_territory"] = people.get(thread["rep"], ("Assigned BDM", ""))
        thread["owner_name"], thread["owner_territory"] = people.get(thread["owner"], ("Primary BDM", ""))
        for message in thread["messages"]:
            message["actor_name"] = people.get(message["actor"], ("Manager" if message["actor"] == "Manager" else "BDM", ""))[0]
        if thread["category"] == "Cover" and thread["code"] in cover_directory:
            thread["outlet_name"], thread["outlet_territory"] = cover_directory[thread["code"]]
        if thread["category"] == "Cover":
            completed = progress.get((thread["due"], thread["code"], thread["visit"]))
            if completed:
                thread["completed_by"] = people.get(completed.rep, ("Former BDM", ""))[0]
    conversations = {}
    visible = {s["code"] for s in shops + extra}
    records = []
    for event in events:
        payload = event.payload
        if event.kind == "visit":
            if payload["code"] not in visible and not (event.result.get("cover") or payload["code"] in cover_codes):
                continue
            supported = event.result["status"] == "Supported" and event.id not in under_review
            if payload["outcome"] in ("Owner", "Staff") and (supported or event.id in reviewed):
                day = datetime.fromisoformat(payload["started"]).astimezone(IST).date().isoformat()
                conversations[payload["code"]] = max(conversations.get(payload["code"], ""), day)
        records.append(dict(id=event.id, data=payload, result=public_result(event.result), received=event.received))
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
    edits = list(db.scalars(select(Event).where(Event.rep == rep.code, Event.kind == "beat",
                  Event.payload["week"].as_string() == key[1]).order_by(Event.result["revision"].as_integer()))) if plan.revision else []
    if edits:
        appointments = {k:v for k,v in edits[-1].payload.get("appointments",{}).items() if k in allowed}
        shifts = edits[-1].payload.get("shifts", {})
    for s in prioritize(extra, today, conversations):
        s.update(eligible=False, reason="Temporary cover")
        ranked.append(s)
    for shop in ranked:
        if shop["name"] == shop["code"]:
            shop["name"] = "Outlet name unavailable"
    cover_requests = []
    for row in requests:
        completed = {code: progress[row.day, code, row.id] for code in row.outlets + row.requested
                     if (row.day, code, row.id) in progress}
        cover_requests.append(request_view(row, slots, request_shops, directory, completed))
    return dict(rep=dict(code=rep.code, name=rep.name, territory=rep.territory),
                threads=threads, managerIssue=manager_issue,
                cover_requests=cover_requests,
                today=today, week=monday, days=days, appointments=appointments, shifts=shifts, revision=plan.revision, shops=ranked, events=records,
                reports=outlet_reports(db, visible, today, people), beat_history=list(beat_revisions(edits)),
                synced=datetime.now(IST), capacity=settings.stops_per_day)


