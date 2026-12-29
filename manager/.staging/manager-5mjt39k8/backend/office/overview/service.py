from collections import defaultdict
from datetime import datetime, timedelta
from hashlib import blake2b
from json import dumps

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from src.shared.config import IST
from src.shared.database import Event, Outlet, Plan, Rep
from src.modules.planning.service import prioritize, calendar
from src.modules.planning.routes import beat_revisions
from src.modules.visits.location import public_result
from src.modules.coordination.cover import covered_month_codes
from src.modules.coordination.store import (amended, collect_correction, history_rows, is_survey, project_history,
                                            source_thread, survey_archived, thread_status, Cohort, CoverRequest, Pulse)


def local_day(stamp):
    return datetime.fromisoformat(stamp).astimezone(IST).date().isoformat()


def evidence(rows):
    intervals = defaultdict(list)
    shop_days = defaultdict(list)
    for e in sorted(rows, key=lambda e: datetime.fromisoformat(e.payload["started"])):
        v = e.payload
        flags = []
        if v["recap"] == "Disputed":
            flags.append("Disputed recap")
        if e.result.get("cancelled") or e.result["status"] == "Auto-cancelled":
            flags.append("Card code mismatch · Auto-cancelled")
        elif e.result["status"] == "Needs review":
            flags.append("Check evidence")
        if e.result.get("ambiguous"):
            flags.append("Adjacent counters")
        if e.result.get("proximity") == "Outside":
            flags.append("Outside radius")
        if v["outcome"] not in ("Skipped", "Cover request", "Call") and (
                datetime.fromisoformat(e.received) - datetime.fromisoformat(v["finished"]) > timedelta(hours=12)):
            flags.append("Late sync")
        result = dict(id=e.id, rep=e.rep, at=e.received, day=local_day(v["started"]),
                      data={k: val for k, val in v.items() if k not in ("card", "fix")},
                      accuracy=(v.get("fix") or {}).get("accuracy"),
                      captured=(v.get("fix") or {}).get("captured"), cover=bool(e.result.get("cover")),
                      evidence=public_result(e.result), flags=flags)
        if v["outcome"] not in ("Skipped", "Cover request", "Call"):
            previous = shop_days[v["code"], result["day"]]
            for other in previous:
                if other["rep"] != e.rep:
                    for item in (other, result):
                        if "Multiple BDMs" not in item["flags"]:
                            item["flags"].append("Multiple BDMs")
            previous.append(result)
            start = datetime.fromisoformat(v["started"])
            end = datetime.fromisoformat(v["finished"])
            active = [(stop, prev) for stop, prev in intervals[e.rep] if stop > start]
            if end > start:
                for _, prev in active:
                    if "Time overlap" not in prev["flags"]:
                        prev["flags"].append("Time overlap")
                if active:
                    flags.append("Time overlap")
                active.append((end, result))
            intervals[e.rep] = active
        # Stable, territory-independent sampling of ordinary field reports.
        if not flags and e.result["status"] == "Supported":
            digest = blake2b((e.rep + e.id).encode(), digest_size=4).digest()
            if int.from_bytes(digest) % 20 == 0:
                flags.append("Audit sample")
        yield result


def combine(events, visits, outlets, threads, resolved):
    by_key = {t["thread"]: t for t in threads}
    for event in events:
        v = event.payload
        categories = []
        if visits[event.rep, event.id]["flags"]:
            categories.append("Review")
        if not event.result.get("cancelled") and event.result["status"] != "Auto-cancelled":
            if v["outcome"] == "Cover request":
                categories.append("Cover request")
            elif v["action"]:
                categories.append("Promise")
            if v["quantity"]:
                categories.append("Order")
            if v["payment"] != "None":
                categories.append("Collection")
        for category in categories:
            template = source_thread(event, category, outlets[v["code"]].rep)
            t = by_key.setdefault(template["thread"], template)
            closure = resolved.get((event.rep, event.id))
            if closure and category == "Promise":
                t["resolution"] = closure.payload["note"]
                if not t["revision"]:
                    t["state"] = "Resolved"
    sources = {(event.rep, event.id): event for event in events}
    archived = {(t["rep"], t["visit"]) for t in by_key.values()
                if t["category"] == "Survey" and survey_archived(t)}
    for thread in by_key.values():
        key = thread["rep"], thread["visit"]
        thread_status(thread, sources.get(key), archived=key in archived)
    return list(by_key.values())


def cohort(office, day, today, codes):
    existing = office.get(Cohort, day)
    if existing:
        return existing.codes, True
    if day != today:
        return codes, False
    office.add(Cohort(day=day, codes=codes))
    try:
        office.commit()
    except IntegrityError:
        office.rollback()
        return office.get(Cohort, day).codes, True
    return codes, True


def flag_repeat_surveys(events, visits, archives, today):
    """Flag current-month candidates by outlet. Matching answers are evidence for comparison."""
    outlets, matches = defaultdict(list), defaultdict(list)
    start = today[:7] + "-01"
    for event in events:
        key = event.rep, event.id
        row = visits[key]
        if key in archives or not start <= row["day"] <= today or not is_survey(event):
            continue
        code = event.payload["code"]
        outlets[code].append(row)
        answer = dumps({field: event.payload.get(field) for field in
                        ("review", "blocker", "review_previous", "review_current", "questions")}, sort_keys=True)
        matches[code, row["day"], answer].append(row)
    for group in outlets.values():
        if len(group) > 1:
            for row in group:
                row["survey_repeat"] = len(group)
    for group in matches.values():
        if len(group) > 1:
            for row in group:
                row["survey_match"] = True


def overview(field, office, target):
    now = datetime.now(IST)
    day, today = target.isoformat(), now.date().isoformat()
    week = (target - timedelta(days=target.weekday())).isoformat()
    reps = {r.code: r for r in field.scalars(select(Rep).where(Rep.territory != ""))}
    outlets = {o.code: o for o in field.scalars(select(Outlet).where(Outlet.rep != ""))}
    events, resolved, changes, notes = [], {}, defaultdict(list), {}
    for event in field.scalars(select(Event).order_by(Event.received, Event.id)):
        if event.kind == "visit" and event.payload["code"] in outlets:
            events.append(event)
        elif event.kind == "resolve":
            resolved[event.rep, event.payload["visit"]] = event
        elif event.kind == "visit_note":
            notes[event.rep, event.payload["visit"]] = event
        elif event.kind == "beat" and event.payload["week"] == week:
            changes[event.rep].append(event)
    visits = {(v["rep"], v["id"]): v for v in evidence(events)}
    for key, event in notes.items():
        if key in visits:
            visits[key]["data"].update({k: event.payload[k] for k in ("review", "blocker", "questions")})
            visits[key]["notes_updated"] = event.received
    updates = list(history_rows(office))
    version = sum(update.category not in ("Cover", "Cover request") for update in updates)
    threads = combine(events, visits, outlets, project_history(updates), resolved)
    archives = {(t["rep"], t["visit"]) for t in threads if t["category"] == "Survey" and t["archived"]}
    flag_repeat_surveys(events, visits, archives, today)
    corrections = {}
    amended_rows = (update for update in updates if update.change == "Correct")
    for update in sorted(amended_rows, key=lambda row: (row.at, row.revision)):
        collect_correction(corrections, update)
    for key, change in corrections.items():
        if key in visits:
            row = visits[key]
            row["data"] = amended(row["data"], change, row.get("notes_updated", ""))
            row["amended_at"] = max(at for _, at in change.values())
    decisions = {(t["rep"], t["visit"]): t for t in threads if t["category"] == "Review"}
    latest = {}
    for key, v in visits.items():
        v["survey_archived"] = key in archives
        review = decisions.get(key, {})
        v["accepted"] = (review.get("decision") == "Accept exception"
                         and review.get("state") in ("Resolved", "Confirmed"))
        v["supported"] = v["accepted"] or (v["evidence"]["status"] == "Supported"
                            and not review.get("decision") and review.get("state") != "Cancelled"
                            and not set(v["flags"]) - {"Audit sample"})
        if v["supported"] and v["day"] <= today and v["data"]["outcome"] in ("Owner", "Staff"):
            code = v["data"]["code"]
            latest[code] = max(v["day"], latest.get(code, ""))
    groups = defaultdict(list)
    for o in outlets.values():
        groups[o.rep].append(dict(o.data))
    shops = []
    for group in groups.values():
        for s in prioritize(group, now.date(), latest):
            periods = calendar(s["period"])
            prior = periods[-2]
            # Require an observed zero month between earlier billing and a restart.
            resumed = (bool(s["current"]) and not s["billing"].get(prior, {}).get("value")
                       and any(s["billing"].get(m, {}).get("value") for m in periods[-5:-2])
                       and set(periods[-5:]).issubset(s["months"]) and s["onboarded"] <= periods[-5] + "-01")
            shops.append(dict(**{k: s[k] for k in ("code", "name", "rep", "type", "status", "period",
                "eligible", "current", "gap", "score", "age", "reason", "recovery", "nearby", "shared")},
                resumed=resumed, pin=bool(s["pin"]), contact=bool(s["phone"]),
                billing=[dict(month=m, units=s["billing"].get(m, {}).get("units"),
                              value=s["billing"].get(m, {}).get("value")) for m in periods],
                reports=sum(h["day"][:7] == s["period"] for h in s["history"])))
    codes, frozen = cohort(office, day, today, [s["code"] for s in shops if s["eligible"]])
    for shop in shops:
        if shop["name"] == shop["code"]:
            shop["name"] = "Outlet name unavailable"
    pulses = {r.rep: r.at for r in office.scalars(select(Pulse))}
    plans = {p.rep: p for p in field.scalars(select(Plan).where(Plan.week == week))}
    team = []
    for code, rep in reps.items():
        plan, edits = plans.get(code), changes[code]
        blocked = covered_month_codes(threads, code).get(day[:7], set())
        stops = [s for s in (plan.days.get(day, []) if plan else []) if s not in blocked]
        baseline = edits[0].result.get("baseline") if edits else None
        team.append(dict(code=code, name=rep.name, territory=rep.territory,
            sync=pulses.get(code), planned=stops, hasPlan=bool(plan),
            original=baseline.get(day, []) if baseline else (None if plan and plan.revision else stops),
            changes=[dict(revision=r["revision"], reason=r["reason"], at=r["at"], stops=r["days"].get(day, []),
                          before=r["before"].get(day, []) if r["before"] is not None else None)
                     for r in beat_revisions(edits)]))
    pending = office.scalar(select(func.count()).select_from(CoverRequest).where(CoverRequest.state == "Pending"))
    return dict(today=today, day=day, synced=now.isoformat(), reps=team, shops=shops, pendingCover=pending,
                conversationVersion=version,
                visits=list(visits.values())[::-1], threads=threads, cohort=codes, frozen=frozen)
