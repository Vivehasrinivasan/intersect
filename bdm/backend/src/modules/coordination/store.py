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


@lru_cache(maxsize=1)
def office_engine():
    uri = settings.manager_database_url.get_secret_value()
    return postgres_engine(uri, "manager") if uri else None


def history(db, rep=None):
    query = select(Update).order_by(Update.revision)
    if rep:
        query = query.where((Update.rep == rep) | ((Update.category == "Cover") & (Update.owner == rep)))
    threads = {}
    for item in db.scalars(query):
        messages = threads.get(item.thread, {}).get("messages", [])
        messages.append(dict(at=item.at, actor=item.actor, change=item.change, note=item.note))
        threads[item.thread] = dict(thread=item.thread, rep=item.rep, owner=item.owner, code=item.code,
            visit=item.visit, category=item.category, revision=item.revision, due=item.due,
            state=item.state, decision=item.decision, messages=messages)
    return list(threads.values())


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
DECISIONS = {"Accept exception", "Return", "Unresolved", "Request correction",
             "Accept order", "Reconcile", "Dispute"}
FINISH = {"Resolve", "Accept exception", "Accept order", "Reconcile"}
STATES = {"Acknowledge": "Acknowledged", "Start": "In progress", "Confirm": "Confirmed",
          "Cancel": "Cancelled", "Return": "Returned", "Request correction": "Returned",
          "Unresolved": "Unresolved", "Dispute": "Disputed", "Reopen": "Reopened",
          "Correct": "In progress", "Assign": "Requested"}


def replay(db, key, actor, payload):
    existing = db.get(Update, str(key))
    if existing:
        if existing.actor != actor or existing.command != payload:
            raise HTTPException(409, "This operation has already been used")
        return dict(revision=existing.revision, status=existing.state)


def append(db, body, actor, key: UUID, *, initial=None, field=None):
    payload = body.model_dump(mode="json")
    previous = replay(db, key, actor, payload)
    if previous:
        return previous
    last = db.scalar(select(Update).where(Update.thread == body.thread)
                     .order_by(Update.revision.desc()).limit(1))
    if last and actor != "Manager" and last.rep != actor:
        raise HTTPException(403, "This task belongs to another BDM")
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
    if actor != "Manager" and change == "Resolve" and fields["category"] not in ("Task", "Cover", "Master"):
        from ...shared.database import Event
        source = field.get(Event, (actor, fields["visit"])) if field and fields["category"] == "Promise" else None
        if not source or source.payload.get("assignee") != "BDM":
            raise HTTPException(403, "A manager must decide this action")
    if actor == "Manager" and body.due:
        fields["due"] = body.due.isoformat()
    if change in DECISIONS or change == "Reopen":
        fields["decision"] = change
    state = "Resolved" if change in FINISH else STATES.get(change, state)
    item = Update(**fields, thread=body.thread, id=str(key), revision=body.revision + 1,
                  at=datetime.now(IST).isoformat(), note=body.note, actor=actor, command=payload,
                  state=state, change=change)
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        result = replay(db, key, actor, payload)
        if result:
            return result
        raise HTTPException(409, "Another reply arrived. Refresh this thread.") from None
    return dict(revision=body.revision + 1, status=state)
