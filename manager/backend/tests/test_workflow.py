from uuid import uuid4
from datetime import date, timedelta
from conftest import visit
from fastapi.testclient import TestClient
import pytest
from office.application import create_app, config
from src.modules.auth.password import encode


def command(thread, change):
    return dict(id=str(uuid4()), change=change, note="Checked by phone",
        **{k: thread[k] for k in ("category", "visit", "thread", "revision", "rep", "code")})


def test_handoff(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    code = pack["days"][pack["today"]][0]
    event = visit(code)
    event["data"]["fix"] = dict(lat=0, lng=0, accuracy=8, captured=event["data"]["started"])
    assert field.post("/api/sync", json=event).is_success
    view = manager.get("/api/overview").json()
    assert len(view["reps"]) == 12 and len(view["shops"]) == 820
    assert view["frozen"]
    assert view["visits"][0]["evidence"]["proximity"] == "Outside"
    assert view["visits"][0]["accuracy"] == 8 and view["visits"][0]["captured"]
    assert sum(s["reports"] == 0 and s["current"] > 0 for s in view["shops"] if s["rep"] == "BDM003") == 6
    cases = {t["category"]: t for t in view["threads"]}
    assert set(cases) == {"Review", "Promise", "Collection", "Order"}
    assert cases["Review"]["action_for"] == "Manager"
    assert manager.post("/api/actions", json=command(cases["Collection"], "Accept order")).status_code == 422
    for category, decision in [("Order","Accept order"), ("Review","Return"), ("Collection","Reconcile"),
                               ("Promise","Resolve")]:
        action = command(cases[category], decision)
        assert manager.post("/api/actions", json=action).is_success
        assert manager.post("/api/actions", json=action).is_success
        action["id"] = str(uuid4())
        assert manager.post("/api/actions", json=action).status_code == 409
    pack = field.get("/api/field-pack").json()
    assert len(pack["threads"]) == 4
    assert pack["events"][0]["result"]["status"] == "Needs review"
    review = next(t for t in pack["threads"] if t["category"] == "Review")
    assert review["action_for"] == "BDM" and review["state"] == "Returned"
    acknowledge = dict(actor="BDM002", id=str(uuid4()), data=dict(kind="reply", thread=review["thread"],
                       revision=1, change="Acknowledge", note="Acknowledged."))
    assert field.post("/api/sync", json=acknowledge).json()["result"]["status"] == "Returned"
    reply = dict(actor="BDM002", id=str(uuid4()), data=dict(kind="reply", thread=cases["Review"]["thread"],
                 change="Correct", note="Shop beside the bank", revision=2))
    assert field.post("/api/sync", json=reply).is_success
    assert field.post("/api/sync", json=reply).is_success
    field.post("/api/login", json={"code": "BDM003"})
    assert not field.get("/api/field-pack").json()["threads"]
    reply.update(actor="BDM003", id=str(uuid4()))
    assert field.post("/api/sync", json=reply).status_code == 403
    case = next(t for t in manager.get("/api/overview").json()["threads"] if t["category"] == "Review")
    assert len(case["messages"]) == 3 and case["action_for"] == "Manager"
    assert manager.post("/api/actions", json=command(case, "Accept exception")).is_success
    view = manager.get("/api/overview").json()
    assert view["visits"][0]["accepted"] and view["visits"][0]["evidence"]["status"] == "Needs review"
    assert next(t for t in view["threads"] if t["category"] == "Review")["action_for"] is None
    assert manager.post("/api/logout", json={}).is_success
    assert manager.get("/api/overview").status_code == 401


def test_purchase_comparison_in_visit_report(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    event = visit(pack["days"][pack["today"]][0])
    day = date.fromisoformat(pack["today"])
    previous = (day - timedelta(days=30)).isoformat()
    current = (day - timedelta(days=1)).isoformat()
    note = "Purchases fell from 30 to 15 units.\nThe 128 GB variant was unavailable."
    event["data"].update(review=note, review_previous=current, review_current=previous)
    assert field.post("/api/sync", json=event).status_code == 422
    event["data"]["review_previous"] = previous
    del event["data"]["review_current"]
    assert field.post("/api/sync", json=event).status_code == 422
    event["data"]["review_current"] = (day + timedelta(days=1)).isoformat()
    assert field.post("/api/sync", json=event).status_code == 422
    event["data"]["review_current"] = current
    receipt = field.post("/api/sync", json=event)
    assert receipt.is_success
    assert field.post("/api/sync", json=event).json() == receipt.json()
    reports = manager.get("/api/overview").json()["visits"]
    assert len(reports) == 1
    report = reports[0]["data"]
    assert (report["review_previous"], report["review_current"], report["review"]) == (previous, current, note)


def test_cover_and_limits(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    code = pack["days"][pack["today"]][0]
    day = pack["today"]
    body = dict(id=str(uuid4()), category="Cover", thread=f"cover:{code}:{day}", code=code, rep="BDM003",
                revision=0, change="Assign", note="Cover morning visit", due=day)
    assert manager.post("/api/actions", json=body).is_success
    body.update(rep="BDM004", id=str(uuid4()))
    assert manager.post("/api/actions", json=body).status_code == 409
    assert field.get("/api/field-pack").json()["threads"][0]["rep"] == "BDM003"
    field.post("/api/login", json={"code":"BDM003"})
    second = field.get("/api/field-pack").json()
    assert any(s["code"] == code and s.get("cover") for s in second["shops"])
    assert field.post("/api/sync", json=visit(code, "BDM003")).is_success
    body.update(rep="BDM003", code=pack["days"][day][1], id=str(uuid4()))
    body["thread"] = f"cover:{body['code']}:{day}"
    assert manager.post("/api/actions", json=body).status_code == 409
    old = visit(code,"BDM003")
    old["data"]["started"] = str(date.fromisoformat(day)-timedelta(days=1))+"T12:00:00+05:30"
    assert field.post("/api/sync", json=old).status_code == 403


def test_approve_cover_request_and_scope_outlet_data(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    day = pack["today"]
    code = pack["days"][day][0]
    primary_visit = visit(code)
    assert field.post("/api/sync", json=primary_visit).is_success
    request = visit(code)
    request["data"].update(outcome="Cover request", action="Owner can only meet in the morning",
                           exception="Need cover", order="", quantity=0, payment="None", amount=0)
    assert field.post("/api/sync", json=request).is_success
    view = manager.get("/api/overview").json()
    pending = next(t for t in view["threads"] if t["category"] == "Cover request")
    assert pending["action_for"] == "Manager"
    assert isinstance(next(s["pin"] for s in view["shops"] if s["code"] == code), bool)
    approval = dict(command(pending, "Approve cover"), cover_rep="BDM003", due=day)
    first = manager.post("/api/actions", json=approval)
    assert first.is_success, first.text
    assert manager.post("/api/actions", json=approval).json() == first.json()
    view = manager.get("/api/overview").json()
    assignment = next(t for t in view["threads"] if t["category"] == "Cover")
    assert assignment["owner"] == "BDM002" and assignment["rep"] == "BDM003"
    people = {r["code"]: r["name"] for r in view["reps"]}
    notice = next(t for t in field.get("/api/field-pack").json()["threads"] if t["category"] == "Cover")
    assert notice["rep_name"] == people["BDM003"] and notice["owner_name"] == people["BDM002"]
    assert next(t for t in view["threads"] if t["category"] == "Cover request")["state"] == "Resolved"
    for rep in ("BDM004", "BDM003"):
        assert field.post("/api/login", json={"code":rep}).is_success
        current = field.get("/api/field-pack").json()
        shops = current["shops"]
        outlet = next((shop for shop in shops if shop["code"] == code), None)
        if rep == "BDM003":
            assert outlet["cover_day"] == day and outlet["pin"] and outlet["billing"]
            surveys = [report for report in current["reports"] if report["data"]["code"] == code]
            assert [report["visitor"] for report in surveys] == [people["BDM002"]]
            assert "fix" not in surveys[0]["data"] and "card" not in surveys[0]["data"]
            assert field.post("/api/sync", json=visit(code,"BDM003")).is_success
        else:
            assert outlet is None
            assert not any(report["data"]["code"] == code for report in current["reports"])
    captured = visit(code,"BDM003")
    assert manager.post("/api/actions", json=command(assignment, "Cancel")).is_success
    assert field.post("/api/sync", json=captured).is_success
    assert field.post("/api/sync", json=visit(code,"BDM003")).status_code == 403
    assert all(s["code"]!=code for s in field.get("/api/field-pack").json()["shops"])
    monthly = [row for row in manager.get("/api/overview").json()["visits"] if row["data"]["code"] == code and row["data"]["outcome"] == "Owner"]
    assert len(monthly) == 3 and sum(row["cover"] for row in monthly) == 2
    field.post("/api/login", json={"code":"BDM002"})
    assert len([r for r in field.get("/api/field-pack").json()["reports"] if r["data"]["code"]==code]) == 3


def test_edit_visit_notes_and_extra_questions(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    event = visit(pack["days"][pack["today"]][0])
    assert field.post("/api/sync", json=event).is_success
    edit = {"id":str(uuid4()), "actor":"BDM002", "data":dict(kind="visit_note", visit=event["id"],
        review="Corrected purchase review", blocker="Supply", questions=[{"question":"Which model?","answer":"128 GB"}])}
    assert field.post("/api/sync", json=edit).status_code == 403
    review = next(t for t in manager.get("/api/overview").json()["threads"] if t["category"] == "Review")
    assert manager.post("/api/actions", json=command(review, "Return report")).is_success
    change = edit["data"]
    amended = dict(actor="BDM002", id=str(uuid4()), data=dict(kind="reply", thread=review["thread"],
                   revision=1, change="Correct", note="Updated from the owner’s recap",
                   correction=dict(kind="report", review=change["review"], blocker=change["blocker"], questions=change["questions"])))
    assert field.post("/api/sync", json=amended).is_success
    row = manager.get("/api/overview").json()["visits"][0]
    assert row["data"]["review"] == change["review"] and row["amended_at"]
    assert row["data"]["questions"] == change["questions"]
    report = next(item for item in field.get("/api/field-pack").json()["reports"] if item["id"] == event["id"])
    assert report["data"]["questions"] == edit["data"]["questions"]
    assert field.post("/api/sync", json=event).is_success
    field.post("/api/login", json={"code":"BDM003"})
    edit["actor"] = "BDM003"
    assert field.post("/api/sync", json=edit).status_code == 403


def test_security(monkeypatch):
    with TestClient(create_app(local=True), client=("192.0.2.1", 1),base_url="https://localhost") as remote:
        assert remote.get("/api/account").status_code == 403
    with pytest.raises(RuntimeError):
        create_app()
    password = str(uuid4())
    monkeypatch.setattr(config, "PASSWORD", encode(password, uuid4().hex))
    with TestClient(create_app(), base_url="https://testserver") as client:
        assert client.post("/api/login", json={}).status_code == 403
        client.headers["X-Beatline"] = "1"
        assert client.post("/api/login", json={}).status_code == 401
        assert client.post("/api/login", json={"password":password}).is_success


def test_beat_baseline_and_confirmed_promise(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    day = pack["today"]
    original = pack["days"][day].copy()
    pack["days"][day].pop()
    beat = dict(kind="beat", week=pack["week"], revision=0, days=pack["days"], reason="Shop closed")
    assert field.post("/api/sync", json=dict(actor="BDM002", id=str(uuid4()), data=beat)).is_success
    activity = visit(original[0])
    activity["data"]["assignee"] = "BDM"
    assert field.post("/api/sync", json=activity).is_success
    view = manager.get("/api/overview").json()
    rep = next(r for r in view["reps"] if r["code"] == "BDM002")
    assert rep["original"] == original and rep["planned"] == original[:-1]
    assert rep["changes"][0]["before"] == original and rep["changes"][0]["stops"] == original[:-1]
    promise = next(t for t in view["threads"] if t["category"] == "Promise")
    action = command(promise, "Acknowledge")
    assert manager.post("/api/actions", json=action).is_success
    reply = dict(kind="reply", thread=promise["thread"], revision=1, change="Resolve", note="Stock confirmed")
    assert field.post("/api/sync", json=dict(actor="BDM002", id=str(uuid4()), data=reply)).is_success
    action = command(dict(promise, revision=2), "Confirm")
    assert manager.post("/api/actions", json=action).is_success
    action["note"] = "Different content"
    assert manager.post("/api/actions", json=action).status_code == 409
    assert field.get("/api/field-pack").json()["threads"][0]["state"] == "Confirmed"
