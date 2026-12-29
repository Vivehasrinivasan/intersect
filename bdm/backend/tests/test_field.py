from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from main import app
from src.application import create_app
from src.shared.config import IST, settings
from src.shared.database import Base, database
from src.modules.outlets.importer import load
from src.modules.planning.service import calendar, sequence
from src.modules.auth.password import encode
from src.modules.coordination import store
from src.modules.planning import routes as planning
from src.shared.startup import ConfigurationError, hosted_app

TEST_PASSWORD = "local test credential"


@pytest.fixture(autouse=True)
def local_manager_config(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "LOCAL_MANAGER_ENV", tmp_path / "manager.env")
    store.office_engine.cache_clear()
    yield store.LOCAL_MANAGER_ENV
    store.office_engine.cache_clear()


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'sample.db'}")
    Base.metadata.create_all(engine)
    monkeypatch.setattr(settings, "password_hashes", {"BDM002": encode(TEST_PASSWORD, uuid4().hex)})
    with Session(engine) as db, db.begin():
        load(db)

    def session():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[database] = session
    try:
        with TestClient(app, base_url="https://testserver", headers={"X-Beatline": "1"}) as client:
            assert client.get("/api/field-pack").status_code == 401
            assert client.post("/api/login", json={"code": "BDM002", "password": TEST_PASSWORD}).status_code == 200
            yield client
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def command(data):
    return {"id": str(uuid4()), "actor": "BDM002", "data": data}


def conversation(shop):
    now = datetime.now(IST).isoformat()
    return dict(kind="visit", code=shop["code"], started=now, finished=now, outcome="Owner",
                review="Compared billing", blocker="Stock", no_order="Waiting",
                exception="No card", action="Call back", due=now[:10])


def test_territory_and_retry(client):
    pack = client.get("/api/field-pack").json()
    assert len(pack["shops"]) == 67
    assert len({s["code"] for s in pack["shops"]}) == 67
    body = command(conversation(pack["shops"][0]))
    first = client.post("/api/sync", json=body)
    assert first.status_code == 200
    assert first.json()["result"]["status"] == "Needs review"
    assert first.json() == client.post("/api/sync", json=body).json()
    events = client.get("/api/field-pack").json()["events"]
    assert len(events) == 1
    assert "review_previous" not in events[0]["data"] and "review_current" not in events[0]["data"]
    body["data"]["review"] = "Changed"
    assert client.post("/api/sync", json=body).status_code == 409
    body["id"] = str(uuid4())
    body["data"]["code"] = "OA0001"
    assert client.post("/api/sync", json=body).status_code == 403


def test_card_mismatch_and_ambiguity(client, monkeypatch):
    pack = client.get("/api/field-pack").json()
    shared = next(s for s in pack["shops"] if s["shared"])
    other = next(s for s in pack["shops"] if s["code"] != shared["code"])
    monkeypatch.setattr(settings, "shop_cards", {shared["code"]: "correct", "other": "wrong"})
    data = conversation(shared)
    data["fix"] = dict(lat=shared["pin"][0], lng=shared["pin"][1], accuracy=4, captured=data["started"])
    data["card"] = "wrong"
    mismatch = client.post("/api/sync", json=command(data))
    assert mismatch.status_code == 200
    assert mismatch.headers.get("X-Visit-Auto-Cancelled") == "1"
    assert mismatch.json()["result"]["status"] == "Auto-cancelled"
    assert mismatch.json()["result"]["cancelled"] is True
    assert mismatch.json()["result"]["card"] == "Mismatch"
    data["card"] = "correct"
    result = client.post("/api/sync", json=command(data)).json()["result"]
    assert result["ambiguous"] and result["status"] == "Needs review"
    monkeypatch.setattr(settings, "shop_cards", {})
    data["card"] = other["code"]
    wrong_code = client.post("/api/sync", json=command(data))
    assert wrong_code.status_code == 200
    assert wrong_code.headers.get("X-Visit-Auto-Cancelled") == "1"
    assert wrong_code.json()["result"]["status"] == "Auto-cancelled"


def test_appointments_and_revision(client):
    pack = client.get("/api/field-pack").json()
    codes = pack["days"][pack["today"]]
    payload = dict(kind="beat", week=pack["week"], days=pack["days"], revision=0, reason="Availability",
                   appointments={codes[0]: "09:00", codes[1]: "09:10"})
    assert client.post("/api/sync", json=command(payload)).status_code == 422
    payload["appointments"][codes[1]] = "10:00"
    assert client.post("/api/sync", json=command(payload)).status_code == 200
    assert client.post("/api/sync", json=command(payload)).status_code == 409
    assert client.get("/api/field-pack").json()["appointments"] == payload["appointments"]


def test_validation(client):
    pack = client.get("/api/field-pack").json()
    body = conversation(pack["shops"][0])
    body["due"] = (datetime.now(IST).date() - timedelta(days=1)).isoformat()
    assert client.post("/api/sync", json=command(body)).status_code == 422
    body["outcome"] = "Closed"
    body["quantity"] = 2
    assert client.post("/api/sync", json=command(body)).status_code == 422


def test_small_routes_and_dates():
    assert sequence([]) == []
    assert calendar("2027-01")[0] == "2026-08"


def test_hosted_startup_exposes_safe_status_without_database():
    def missing_settings():
        raise ConfigurationError("Set the test deployment variable.")

    with TestClient(hosted_app(missing_settings, "bdm")) as unavailable:
        for response in (unavailable.get("/api/health"), unavailable.post("/api/login", json={})):
            assert response.status_code == 503 and response.json()["code"] == "SETUP_REQUIRED"
            assert "test deployment variable" not in response.text
            assert response.headers["Cache-Control"] == "private, no-store"
    with TestClient(app) as ready:
        assert ready.get("/api/health").json() == {"service": "bdm", "status": "ready"}


def test_manager_connection_uses_sibling_env_when_unset(local_manager_config, monkeypatch):
    assert store.office_engine() is None
    local_manager_config.write_text("DATABASE_URL=postgresql://local-manager.invalid/manager\n")
    store.office_engine.cache_clear()
    assert store.office_engine().url.host == "local-manager.invalid"
    monkeypatch.setattr(settings, "manager_database_url", SecretStr("postgresql://explicit.invalid/manager"))
    store.office_engine.cache_clear()
    assert store.office_engine().url.host == "explicit.invalid"


def test_field_stays_available_during_manager_database_failure(client, tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'manager.db'}")
    store.Office.metadata.create_all(engine)
    monkeypatch.setattr(planning, "office_engine", lambda: engine)

    def unavailable(*_args):
        raise OperationalError(None, None, OSError("Unavailable"))

    with monkeypatch.context() as failed_inbox:
        failed_inbox.setattr(planning, "history", unavailable)
        pack = client.get("/api/field-pack").json()
        assert pack["managerIssue"] and not pack["cover_requests"]
        assert client.post("/api/sync", json=command(conversation(pack["shops"][0]))).is_success

    monkeypatch.setattr(planning, "record_pulse", unavailable)
    restored = client.get("/api/field-pack").json()
    assert not restored["managerIssue"] and len(restored["events"]) == 1
    engine.dispose()


def test_local_account_picker_and_logout(client):
    assert client.get("/api/accounts").json() == {"accounts": None}
    assert client.post("/api/login", json={"code": "BDM002"}).status_code == 401

    local_app = create_app(local_accounts=True)
    local_app.dependency_overrides.update(app.dependency_overrides)
    headers = {"X-Beatline": "1"}
    with TestClient(local_app, base_url="https://127.0.0.1", client=("127.0.0.1", 12345), headers=headers) as local:
        assert len(local.get("/api/accounts").json()["accounts"]) == 12
        assert local.post("/api/login", json={"code": "BDM002"}).status_code == 200
        assert local.get("/api/field-pack").json()["rep"]["territory"] == "Madurai"
        assert local.post("/api/logout", json={}).status_code == 200
        assert local.get("/api/field-pack").status_code == 401
        assert local.post("/api/login", json={"code": "BDM003"}).status_code == 200
        assert local.get("/api/field-pack").json()["rep"]["territory"] == "Karur"
    with TestClient(local_app, base_url="https://127.0.0.1", client=("192.0.2.1", 12345), headers=headers) as remote:
        assert remote.get("/api/accounts").status_code == 403
