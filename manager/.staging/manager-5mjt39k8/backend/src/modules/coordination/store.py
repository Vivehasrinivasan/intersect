"""Shared manager store. Each decision or reply is one immutable revision."""
from datetime import datetime, timedelta
from functools import lru_cache
from uuid import UUID

from dotenv import dotenv_values
from fastapi import HTTPException
from sqlalchemy import JSON, func, or_, select, text, UniqueConstraint
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, Session

from ...shared.config import settings, IST, ROOT
from ...shared.database import Event, postgres_engine

LOCAL_MANAGER_ENV = ROOT.parents[1] / "manager/backend/.env"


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
    if not uri:
        uri = dotenv_values(LOCAL_MANAGER_ENV).get("DATABASE_URL")
    return postgres_engine(uri, "manager", pooled=settings._pool_local_connections) if uri else None


def history_rows(db, rep=None, thread=None):
    query = select(Update).order_by(Update.revision)
    if rep:
        relevant = select(Update.thread).where((Update.rep == rep) |
                    ((Update.category == "Cover") & (Update.owner == rep)))
        query = query.where(Update.thread.in_(relevant))
    if thread:
        query = query.where(Update.thread == thread)
    return db.scalars(query)


def history(db, rep=None, at=None, *, thread=None):
    return project_history(history_rows(db, rep, thread), rep, at)


def project_history(rows, rep=None, at=None):
    threads = {}
    for item in rows:
        if at is not None and datetime.fromisoformat(item.at) > at:
            continue
        messages = threads.get(item.thread, {}).get("messages", [])
        message = dict(at=item.at, actor=item.actor, change=item.change, note=item.note)
        if correction := item.command.get("correction"):
            message["correction"] = correction["kind"]
        messages.append(message)
        threads[item.thread] = dict(thread=item.thread, rep=item.rep, owner=item.owner, code=item.code,
            visit=item.visit, category=item.category, revision=item.revision, due=item.due,
            state=item.state, decision=item.decision, messages=messages)
    return [t for t in threads.values() if not rep or t["rep"] == rep or
            (t["category"] == "Cover" and t["owner"] == rep)]


RETURNS = {"Return", "Return report", "Request correction", "Request pin correction", "Dispute"}


def source_request(thread):
    return next((m for m in reversed(thread["messages"])
                 if m["change"] in RETURNS | {"Correct", "Reopen", "Assign", "Unresolved",
                                             "Request edit", "Decline edit", "Approve survey"}), None)


def correction_kind(thread):
    request = source_request(thread)
    if not request or request["actor"] != "Manager":
        return None
    if request["change"] == "Return report":
        return "report"
    if request["change"] == "Request correction":
        return {"Order": "order", "Collection": "collection"}.get(thread["category"])
    return None


def action_for(thread, source=None):
    """Identify who has work to do without treating replies as new assignments."""
    message = source_request(thread)
    if thread["category"] == "Survey":
        if survey_archived(thread):
            return None
        return {"Request edit": "Manager", "Return report": "BDM", "Correct": "Manager"}.get(
            message["change"] if message else "")
    if thread["state"] in CLOSED:
        return None
    category = thread["category"]
    if message:
        if message["change"] in RETURNS:
            return "BDM" if message["actor"] == "Manager" else "Manager"
        if message["change"] == "Correct":
            return "Manager"
        if message["change"] == "Unresolved":
            return "Manager"
        if message["change"] == "Reopen" and message["actor"] != "Manager":
            return "Manager"
    if category == "Promise" and source:
        return source.payload.get("assignee") or "Manager"
    return "BDM" if category in ("Task", "Cover", "Master") else "Manager"


def thread_status(thread, source=None, *, archived=False):
    thread["action_for"] = action_for(thread, source)
    thread["correction_kind"] = correction_kind(thread) if thread["action_for"] == "BDM" else None
    request = source_request(thread)
    if archived and thread["category"] == "Review" and thread["correction_kind"] == "report":
        thread["action_for"] = None
        thread["correction_kind"] = None
    if thread["category"] == "Survey":
        thread["archived"] = survey_archived(thread)
        thread["edit_requested"] = bool(request and request["change"] == "Request edit")
    thread["request"] = request["change"] if request and thread["action_for"] == "BDM" and request["change"] in RETURNS else None
    if thread["state"] == "Resolved":
        resolution = next((m for m in reversed(thread["messages"]) if m["change"] in FINISH), None)
        if resolution:
            thread["confirmation_for"] = "BDM" if resolution["actor"] == "Manager" else "Manager"
    return thread


def source_thread(event, category, owner):
    visit = event.payload
    return dict(thread=f"{event.rep}:{event.id}:{category}", revision=0, visit=event.id, owner=owner,
                rep=event.rep, category=category, code=visit["code"], decision="",
                state="Submitted" if category == "Survey" else "Requested",
                due=(visit.get("due") or "") if category in ("Promise", "Cover request") else "",
                messages=[dict(actor=event.rep, change="Request cover", at=event.received,
                               note=visit["action"])] if category == "Cover request" else [])


def is_survey(event):
    return (event.kind == "visit" and event.payload["outcome"] in ("Owner", "Staff")
            and not event.result.get("cancelled") and event.result["status"] != "Auto-cancelled")


def survey_archived(thread):
    return next((m["change"] == "Archive survey" for m in reversed(thread["messages"])
                 if m["change"] in ("Archive survey", "Restore survey")), False)


def archived_surveys(db, *, rep=None, codes=None):
    query = select(Update).where(Update.category == "Survey",
        Update.change.in_(("Archive survey", "Restore survey"))).order_by(Update.revision)
    if rep:
        query = query.where(Update.rep == rep)
    if codes is not None:
        query = query.where(Update.code.in_(codes))
    archived = {}
    for update in db.scalars(query):
        archived[update.rep, update.visit] = update.change == "Archive survey"
    return {key for key, state in archived.items() if state}


def lock_survey(db, rep, visit):
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("select pg_advisory_xact_lock(hashtextextended(:survey, 0))"),
                   {"survey": f"survey:{rep}:{visit}"})


def field_categories(event):
    """Actions the visiting BDM can see before the manager writes a decision."""
    visit = event.payload
    physical = visit["outcome"] not in ("Call", "Skipped", "Cover request")
    categories = ["Review"] if physical and event.result["status"] in ("Needs review", "Auto-cancelled") else []
    if event.result.get("cancelled") or event.result["status"] == "Auto-cancelled":
        return categories
    if visit.get("action") and visit["outcome"] != "Cover request":
        categories.append("Promise")
    if visit.get("quantity"):
        categories.append("Order")
    if visit.get("payment", "None") != "None":
        categories.append("Collection")
    return categories


def conversation_version(db, rep=None):
    query = select(func.count()).select_from(Update).where(Update.category.not_in(("Cover", "Cover request")))
    if rep:
        query = query.where(Update.rep == rep)
    return db.scalar(query)


def collect_correction(changes, item):
    if correction := item.command.get("correction"):
        fields = {key: (value, item.at) for key, value in correction.items() if key != "kind"}
        changes.setdefault((item.rep, item.visit), {}).update(fields)


def field_visit_adjustments(db, rep, visible):
    query = select(Update).where(
        or_(Update.rep == rep, Update.code.in_(visible)),
        or_(Update.change == "Correct", (Update.category == "Survey") &
            Update.change.in_(("Archive survey", "Restore survey"))),
    ).order_by(Update.at, Update.revision)
    changes, archives = {}, {}
    for item in db.scalars(query):
        if item.change == "Correct":
            collect_correction(changes, item)
        else:
            key = (item.rep, item.visit)
            previous = archives.get(key)
            if previous is None or item.revision > previous.revision:
                archives[key] = item
    return changes, {key for key, item in archives.items() if item.change == "Archive survey"}


def amended(data, changes, notes_at=""):
    note_fields = {"review", "blocker", "questions"}
    return dict(data, **{key: value for key, (value, at) in changes.items()
                         if key not in note_fields or at >= notes_at})


def covered(items, rep, day):
    return {t["code"] for t in items if t["category"] == "Cover" and t["rep"] == rep
            and t["rep"] != t["owner"] and t["due"] == day
            and t["state"] not in ("Cancelled", "Confirmed", "Resolved")}


def record_pulse(db, rep):
    now = datetime.now(IST)
    pulse = db.get(Pulse, rep)
    if not pulse or now - datetime.fromisoformat(pulse.at) > timedelta(minutes=1):
        db.merge(Pulse(rep=rep, at=now.isoformat()))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()  # Another device reported this rep first.


CLOSED = {"Resolved", "Confirmed", "Cancelled"}
DECISIONS = {"Accept exception", "Return", "Return report", "Unresolved", "Request correction", "Request pin correction",
             "Accept order", "Reconcile", "Dispute"}
FINISH = {"Resolve", "Accept exception", "Accept order", "Reconcile", "Approve cover", "Approve survey"}
STATES = {"Acknowledge": "Acknowledged", "Start": "In progress", "Confirm": "Confirmed",
          "Cancel": "Cancelled", "Return": "Returned", "Return report": "Returned", "Request correction": "Returned",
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
    if payload.get("correction") is None:
        payload.pop("correction", None)
    return payload


def append(db, body, actor, key: UUID, *, initial=None, field=None, commit=True):
    payload = command_data(body)
    previous = replay(db, key, actor, payload)
    if previous:
        return previous
    latest = select(Update).where(Update.thread == body.thread).order_by(Update.revision.desc()).limit(1)
    last = db.scalar(latest)
    category = last.category if last else (initial or {}).get("category")
    if category in ("Review", "Survey"):
        lock_survey(db, last.rep if last else initial["rep"], last.visit if last else initial["visit"])
        previous = replay(db, key, actor, payload)
        if previous:
            return previous
        last = db.scalar(latest)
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
    survey_changes = {"Return report", "Approve survey", "Decline edit", "Request edit", "Archive survey", "Restore survey"}
    if (state in CLOSED and change not in ("Reopen", "Dispute", "Confirm", "Reply")
            and not (category == "Survey" and change in survey_changes)):
        raise HTTPException(409, "Reopen this action before changing it")
    if change == "Reopen" and state not in CLOSED:
        raise HTTPException(409, "This action is already open")
    if change == "Assign" and last:
        raise HTTPException(409, "Assignment already exists")
    fields = {k: getattr(last, k) if last else initial[k]
              for k in ("rep", "owner", "code", "visit", "category", "due", "decision")}
    if category == "Survey":
        current = next(iter(history(db, thread=body.thread))) if last else initial
        archived = survey_archived(current)
        requested = (source_request(current) or {}).get("change")
        allowed = ({"Return report", "Approve survey", "Decline edit", "Archive survey", "Restore survey", "Reply"}
                   if actor == "Manager" else {"Request edit", "Correct", "Reply"})
        if change not in allowed:
            raise HTTPException(422, "Choose an action for this survey")
        if archived and change not in ("Restore survey", "Reply"):
            raise HTTPException(409, "Restore this survey before reviewing or editing it")
        if change == "Restore survey" and not archived:
            raise HTTPException(409, "This survey is already active")
        if change == "Decline edit" and requested != "Request edit":
            raise HTTPException(409, "There is no pending edit request")
        if change == "Request edit" and action_for(current):
            raise HTTPException(409, "This survey already has an open edit or review")
    elif change in survey_changes - {"Return report"}:
        raise HTTPException(422, "Use the survey conversation for this action")
    if category == "Review" and (change == "Return report" or
            getattr(getattr(body, "correction", None), "kind", None) == "report"):
        if (fields["rep"], fields["visit"]) in archived_surveys(db, rep=fields["rep"], codes=[fields["code"]]):
            raise HTTPException(409, "Restore this survey before editing it")
    if category in ("Review", "Survey") and change == "Return report":
        other = "Review" if category == "Survey" else "Survey"
        others = history(db, thread=f'{fields["rep"]}:{fields["visit"]}:{other}')
        if any(correction_kind(item) for item in others):
            raise HTTPException(409, "A revision is already open in the other conversation")
    if fields["category"] == "Cover request" and change != "Reply":
        if actor != "Manager" or change not in ("Approve cover", "Decline cover"):
            raise HTTPException(403, "Only the manager can decide a cover request")
    if actor == "Manager" and last and change in FINISH:
        current = next(iter(history(db, thread=body.thread)))
        if correction_kind(current):
            raise HTTPException(409, "Wait for the requested correction or leave the decision unresolved")
    if actor != "Manager" and fields["category"] not in ("Cover", "Cover request"):
        source = field.get(Event, (actor, fields["visit"])) if field and fields["visit"] else None
        thread = next(iter(history(db, actor, thread=body.thread))) if last else initial
        turn = action_for(thread, source)
        if change in ("Acknowledge", "Start", "Correct", "Resolve") and turn != "BDM":
            raise HTTPException(409, "This action is waiting for the manager")
        correction = getattr(body, "correction", None)
        if source and source.result.get("cancelled") and change not in ("Reply", "Confirm"):
            raise HTTPException(422, "A card mismatch requires a new visit")
        if correction and change != "Correct":
            raise HTTPException(422, "Submit the revised fields as a correction")
        if change == "Correct":
            request = source_request(thread)
            if not request or request["change"] not in RETURNS:
                raise HTTPException(409, "The manager has not requested a correction")
            expected = correction_kind(thread)
            # Existing clarification requests may include a revised survey when the original is a conversation.
            optional_report = (not expected and fields["category"] == "Review" and source
                               and source.payload["outcome"] in ("Owner", "Staff")
                               and request["change"] == "Return")
            if (expected and not correction) or (correction and correction.kind != expected
                    and not (optional_report and correction.kind == "report")):
                raise HTTPException(422, "Send the requested correction using the report fields")
            if correction and correction.kind == "report" and correction.review_current and (
                    not source or correction.review_current > datetime.fromisoformat(
                        source.payload["started"]).astimezone(IST).date()):
                raise HTTPException(422, "Purchase dates cannot be after the visit")
        if change == "Resolve" and (fields["category"] not in ("Task", "Master", "Promise")
                or (fields["category"] == "Promise" and (not source or source.payload.get("assignee") != "BDM"))
                or (source_request(thread) or {}).get("change") in RETURNS):
            raise HTTPException(422, "Send the requested response before completing this action")
    if actor == "Manager" and body.due:
        fields["due"] = body.due.isoformat()
    if change in DECISIONS or change in ("Cancel", "Reopen", "Approve cover", "Decline cover"):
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
