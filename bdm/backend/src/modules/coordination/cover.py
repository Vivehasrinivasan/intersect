"""Shared temporary cover projections and assignment rules."""
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select, text

from ...shared.config import IST
from ...shared.database import Event, Outlet
from ..planning.service import eligible
from .store import CLOSED, Update


def cover_lock(db, day):
    # Serialize assignment edits and arriving visits for a cover date.
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("select pg_advisory_xact_lock(hashtextextended(:key, 0))"),
                   {"key": f"intersect-cover:{day}"})


def cover_outlets(field, owner, codes, day):
    rows = {s.code: s for s in field.scalars(select(Outlet).where(
        Outlet.rep == owner, Outlet.code.in_(codes)))}
    if any(code not in rows or not eligible(rows[code].data) or rows[code].data["onboarded"] > day
           for code in codes):
        raise HTTPException(422, "Choose eligible outlets belonging to the requesting BDM.")
    return rows


def outlet_label(code, outlets, people):
    shop = outlets.get(code)
    owner = people.get(shop.rep) if shop else None
    return dict(code=code, name=shop.data["name"] if shop and shop.data["name"] != code else "Outlet name unavailable",
                type=shop.data["type"] if shop else "", territory=owner.territory if owner else "",
                contact=shop.data["owner"] if shop else "")


def cover_threads(rows):
    return {(t["due"], t["code"]): t for t in rows if t["category"] == "Cover"}


def active_cover(thread):
    return thread and thread["state"] not in CLOSED


def covered_month_codes(threads, owner):
    """Map YYYY-MM -> outlet codes delegated away from owner via approved (non-cancelled) cover."""
    months = {}
    for thread in threads:
        if (thread.get("category") == "Cover"
                and thread.get("owner") == owner
                and thread.get("state") != "Cancelled"
                and len(thread.get("due") or "") >= 7):
            months.setdefault(thread["due"][:7], set()).add(thread["code"])
    return months


def cover_conversations(field, since, codes):
    events = field.scalars(select(Event).where(Event.kind == "visit", Event.received >= since,
        Event.payload["code"].as_string().in_(codes),
        Event.payload["outcome"].as_string().in_(("Owner", "Staff"))).order_by(Event.received, Event.id))
    for event in events:
        if event.result.get("cover") and not event.result.get("cancelled"):
            day = datetime.fromisoformat(event.payload["started"]).astimezone(IST).date().isoformat()
            yield day, event


def completed_cover(field, day, codes):
    """A saved on-site conversation completes the slot. Calls and failed attempts stay editable."""
    completed = {}
    if not codes:
        return completed
    for visit_day, event in cover_conversations(field, day, codes):
        if visit_day == day:
            completed.setdefault(event.payload["code"], event)
    return completed


def field_cover_progress(field, slots, requests):
    """Project the first received cover conversation for each visible request and outlet date."""
    keys = {(day, code, slot["visit"]) for (day, code), slot in slots.items()}
    keys.update((row.day, code, row.id) for row in requests if row.state in ("Approved", "Cancelled")
                for code in row.outlets + row.requested)
    if not keys:
        return {}
    since = min(day for day, _, _ in keys)
    codes = {code for _, code, _ in keys}
    completed = {}
    for day, event in cover_conversations(field, since, codes):
        code = event.payload["code"]
        request = event.result.get("cover_request") or ""
        slot = slots.get((day, code))
        # Individual assignments predate request IDs. A later link keeps that visit with the slot.
        if not request and slot and slot["rep"] == event.rep and any(
                message["change"] == "Link cover request" for message in slot["messages"]):
            request = slot["visit"]
        key = (day, code, request)
        if key in keys:
            completed.setdefault(key, event)
    return completed


def request_view(request, slots, outlets, people, completed=None):
    def person(code):
        rep = people.get(code)
        return dict(code=code, name=rep.name, territory=rep.territory) if rep else None

    shops = []
    for code in dict.fromkeys(request.outlets + request.requested):
        slot = slots.get((request.day, code))
        assigned = active_cover(slot) and slot["visit"] == request.id
        visit = (completed or {}).get(code)
        done = visit and (assigned or visit.result.get("cover_request") == request.id)
        shops.append(dict(**outlet_label(code, outlets, people),
                          assigned=person(slot["rep"]) if assigned else None,
                          completed=person(visit.rep) if done else None,
                          removed=code not in request.outlets))
    return dict(id=request.id, day=request.day, state=request.state, revision=request.revision,
                created=request.created, reason=request.reason, note=request.note,
                owner=person(request.owner), shops=shops, legacy_visit=request.legacy_visit)


def recent_locations(office, model, now):
    return {row.rep: row for row in office.scalars(select(model))
            if now - datetime.fromisoformat(row.captured) <= timedelta(hours=24) and row.accuracy <= 2000}
