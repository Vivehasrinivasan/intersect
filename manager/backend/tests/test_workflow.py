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
    assert field.post("/api/sync", json=event).is_success
    view = manager.get("/api/overview").json()
    assert len(view["reps"]) == 12 and len(view["shops"]) == 820
    assert view["frozen"]
    assert sum(s["reports"] == 0 and s["current"] > 0 for s in view["shops"] if s["rep"] == "BDM003") == 6
    cases = {t["category"]: t for t in view["threads"]}
    assert set(cases) == {"Review", "Promise", "Collection", "Order"}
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
    reply = dict(actor="BDM002", id=str(uuid4()), data=dict(kind="reply", thread=cases["Review"]["thread"],
                 change="Correct", note="Shop beside the bank", revision=1))
    assert field.post("/api/sync", json=reply).is_success
    assert field.post("/api/sync", json=reply).is_success
    field.post("/api/login", json={"code": "BDM003"})
    assert not field.get("/api/field-pack").json()["threads"]
    reply.update(actor="BDM003", id=str(uuid4()))
    assert field.post("/api/sync", json=reply).status_code == 403
    case = next(t for t in manager.get("/api/overview").json()["threads"] if t["category"] == "Review")
    assert len(case["messages"]) == 2
    assert manager.post("/api/actions", json=command(case, "Accept exception")).is_success
    view = manager.get("/api/overview").json()
    assert view["visits"][0]["accepted"] and view["visits"][0]["evidence"]["status"] == "Needs review"
    assert manager.post("/api/logout", json={}).is_success
    assert manager.get("/api/overview").status_code == 401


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
