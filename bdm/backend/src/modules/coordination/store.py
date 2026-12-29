"""Shared manager store. Each decision or reply is one immutable revision."""
from datetime import datetime, timedelta
from functools import lru_cache
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import JSON, select, UniqueConstraint
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, Session

from ...shared.config import settings, IST
from ...shared.database import postgres_engine


class Office(DeclarativeBase):
    pass


class Update(Office):
    __tablename__ = "action_history"
    __table_args__ = (UniqueConstraint("thread", "revision"),)
    id: Mapped[str] = mapped_column(primary_key=True)
    thread: Mapped[str] = mapped_column(index=True)
    revision: Mapped[int]
    rep: Mapped[str] = mapped_column(index=True)
    owner: Mapped[str]
    code: Mapped[str]
    visit: Mapped[str]
    category: Mapped[str]
    actor: Mapped[str]
    at: Mapped[str]
    change: Mapped[str]
    note: Mapped[str]
    due: Mapped[str]
    state: Mapped[str]
    decision: Mapped[str]
    command: Mapped[dict] = mapped_column(JSON)


class Pulse(Office):
    __tablename__ = "field_refresh"
    rep: Mapped[str] = mapped_column(primary_key=True)
    at: Mapped[str]


class Cohort(Office):
    __tablename__ = "coverage_cohorts"
    day: Mapped[str] = mapped_column(primary_key=True)
    codes: Mapped[list] = mapped_column(JSON)


class CoverRequest(Office):
    __tablename__ = "cover_requests"
    id: Mapped[str] = mapped_column(primary_key=True)
    owner: Mapped[str] = mapped_column(index=True)
    day: Mapped[str] = mapped_column(index=True)
    requested: Mapped[list] = mapped_column(JSON)
    outlets: Mapped[list] = mapped_column(JSON)
    reason: Mapped[str]
    created: Mapped[str]
    state: Mapped[str]
    revision: Mapped[int]
    note: Mapped[str]
    legacy_visit: Mapped[str] = mapped_column(default="")


class RepLocation(Office):
    __tablename__ = "cover_locations"
    rep: Mapped[str] = mapped_column(primary_key=True)
    captured: Mapped[str]
    lat: Mapped[float]
    lng: Mapped[float]
    accuracy: Mapped[float]


@lru_cache(maxsize=1)
def office_engine():
    uri = settings.manager_database_url.get_secret_value()
    return postgres_engine(uri, "manager") if uri else None


def history(db, rep=None, at=None):
    query = select(Update).order_by(Update.revision)
    if rep:
        relevant = select(Update.thread).where((Update.rep == rep) |
                    ((Update.category == "Cover") & (Update.owner == rep)))
        query = query.where(Update.thread.in_(relevant))
    threads = {}
    for item in db.scalars(query):
        if at is not None and datetime.fromisoformat(item.at) > at:
            continue
        messages = threads.get(item.thread, {}).get("messages", [])
        messages.append(dict(at=item.at, actor=item.actor, change=item.change, note=item.note))
        threads[item.thread] = dict(thread=item.thread, rep=item.rep, owner=item.owner, code=item.code,
            visit=item.visit, category=item.category, revision=item.revision, due=item.due,
            state=item.state, decision=item.decision, messages=messages)
    return [t for t in threads.values() if not rep or t["rep"] == rep or
            (t["category"] == "Cover" and t["owner"] == rep)]


def action_for(thread, source=None):
    """Identify who has work to do without treating replies as new assignments."""
    if thread["state"] in CLOSED:
        return None
    category = thread["category"]
    for message in reversed(thread["messages"]):
        if message["change"] in ("Return", "Request correction", "Request pin correction", "Dispute"):
            return "BDM" if message["actor"] == "Manager" else "Manager"
        if message["change"] == "Correct":
            return "Manager"
        if message["change"] in ("Reopen", "Assign", "Unresolved"):
            break
    if category == "Promise" and source:
        return source.payload.get("assignee") or "Manager"
    return "BDM" if category in ("Task", "Cover", "Master") else "Manager"


def covered(items, rep, day):
    return {t["code"] for t in items if t["category"] == "Cover" and t["rep"] == rep
            and t["rep"] != t["owner"] and t["due"] == day
            and t["state"] not in ("Cancelled", "Confirmed", "Resolved")}


def inbox(db, rep):
    now = datetime.now(IST)
    pulse = db.get(Pulse, rep)
    if not pulse or now - datetime.fromisoformat(pulse.at) > timedelta(minutes=1):
        db.merge(Pulse(rep=rep, at=now.isoformat()))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()  # Another device reported this rep first.
    return history(db, rep)


CLOSED = {"Resolved", "Confirmed", "Cancelled"}
DECISIONS = {"Accept exception", "Return", "Unresolved", "Request correction", "Request pin correction",
             "Accept order", "Reconcile", "Dispute"}
FINISH = {"Resolve", "Accept exception", "Accept order", "Reconcile", "Approve cover"}
STATES = {"Acknowledge": "Acknowledged", "Start": "In progress", "Confirm": "Confirmed",
          "Cancel": "Cancelled", "Return": "Returned", "Request correction": "Returned",
          "Request pin correction": "Returned",
          "Unresolved": "Unresolved", "Dispute": "Disputed", "Reopen": "Reopened",
          "Correct": "In progress", "Assign": "Requested", "Decline cover": "Cancelled"}


def replay(db, key, actor, payload):
    existing = db.get(Update, str(key))
    if existing:
        if existing.actor != actor or existing.command != payload:
            raise HTTPException(409, "This operation has already been used")
        return dict(revision=existing.revision, status=existing.state)


def command_data(body):
    payload = body.model_dump(mode="json")
    if payload.get("cover_rep") is None:
        payload.pop("cover_rep", None)
    return payload


def append(db, body, actor, key: UUID, *, initial=None, field=None, commit=True):
    payload = command_data(body)
    previous = replay(db, key, actor, payload)
    if previous:
        return previous
    last = db.scalar(select(Update).where(Update.thread == body.thread)
                     .order_by(Update.revision.desc()).limit(1))
    if last and actor != "Manager" and last.rep != actor:
        raise HTTPException(403, "This task belongs to another BDM")
    if last and last.category == "Cover" and last.visit:
        raise HTTPException(409, "Manage this assignment in Temporary cover")
    if not last and not initial:
        raise HTTPException(403, "Unknown action")
    if body.revision != (last.revision if last else 0):
        raise HTTPException(409, "This thread changed. Read the latest reply and try again.")
    change = body.change
    state = last.state if last else initial["state"]
    if change == "Confirm":
        resolver = db.scalar(select(Update.actor).where(Update.thread == body.thread, Update.change.in_(FINISH))
                             .order_by(Update.revision.desc()).limit(1))
        if state != "Resolved" or resolver == actor:
            raise HTTPException(409, "The other person must confirm a resolution")
    if last and last.category == "Cover" and actor != "Manager" and state in CLOSED and change in ("Dispute", "Reopen"):
        raise HTTPException(403, "Only the manager can reinstate cover")
    if state in CLOSED and change not in ("Reopen", "Dispute", "Confirm", "Reply"):
        raise HTTPException(409, "Reopen this action before changing it")
    if change == "Reopen" and state not in CLOSED:
        raise HTTPException(409, "This action is already open")
    if change == "Assign" and last:
        raise HTTPException(409, "Assignment already exists")
    fields = {k: getattr(last, k) if last else initial[k]
              for k in ("rep", "owner", "code", "visit", "category", "due", "decision")}
    if fields["category"] == "Cover request" and change != "Reply":
        if actor != "Manager" or change not in ("Approve cover", "Decline cover"):
            raise HTTPException(403, "Only the manager can decide a cover request")
    if actor != "Manager" and change == "Resolve" and fields["category"] not in ("Task", "Cover", "Master"):
        from ...shared.database import Event
        source = field.get(Event, (actor, fields["visit"])) if field and fields["category"] == "Promise" else None
        if not source or source.payload.get("assignee") != "BDM":
            raise HTTPException(403, "A manager must decide this action")
    if actor == "Manager" and body.due:
        fields["due"] = body.due.isoformat()
    if change in DECISIONS or change in ("Reopen", "Approve cover", "Decline cover"):
        fields["decision"] = change
    if change in FINISH:
        state = "Resolved"
    elif change != "Acknowledge" or state in ("Requested", "Reopened"):
        state = STATES.get(change, state)
    item = Update(**fields, thread=body.thread, id=str(key), revision=body.revision + 1,
                  at=datetime.now(IST).isoformat(), note=body.note, actor=actor, command=payload,
                  state=state, change=change)
    db.add(item)
    if not commit:
        return dict(revision=body.revision + 1, status=state)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        result = replay(db, key, actor, payload)
        if result:
            return result
        raise HTTPException(409, "Another reply arrived. Refresh this thread.") from None
    return dict(revision=body.revision + 1, status=state)
