import os
import secrets
from datetime import datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

os.environ.update(DATABASE_URL="postgresql://localhost/manager", BDM_DATABASE_URL="postgresql://localhost/bdm",
                  SESSION_SECRET=secrets.token_urlsafe(40), MANAGER_SESSION_SECRET=secrets.token_urlsafe(40),
                  MANAGER_PASSWORD_HASH="")

from office.application import create_app
from office.database import office_db
from src.application import create_app as field_app
from src.shared.database import database, Base
from src.modules.coordination.store import Office
from src.modules.outlets.importer import load
from src.shared.config import IST
from src.modules.planning import routes as planning
from src.modules.visits import routes as visits
from src.modules.visits import live
from src.modules.coordination import routes as coordination


def apps(field_engine, manager_engine):
    Base.metadata.create_all(field_engine)
    Office.metadata.create_all(manager_engine)
    with Session(field_engine) as db, db.begin():
        load(db)

    def field_session():
        with Session(field_engine) as db:
            yield db

    def manager_session():
        with Session(manager_engine) as db:
            yield db

    manager = create_app(local=True)
    field = field_app(local_accounts=True)
    for app in (field, manager):
        app.dependency_overrides[database] = field_session
    manager.dependency_overrides[office_db] = manager_session
    return field, manager


@pytest.fixture
def pair(tmp_path, monkeypatch):
    field_engine = create_engine(f"sqlite:///{tmp_path / 'field.db'}")
    office_engine = create_engine(f"sqlite:///{tmp_path / 'office.db'}")
    field, manager = apps(field_engine, office_engine)
    for mod in (planning, visits, live, coordination):
        monkeypatch.setattr(mod, "office_engine", lambda: office_engine)
    options = dict(base_url="https://127.0.0.1", client=("127.0.0.1", 1234), headers={"X-Beatline": "1"})
    with TestClient(field, **options) as f, TestClient(manager, **options) as m:
        assert m.get("/api/overview").status_code == 401
        assert m.post("/api/login", json={}).is_success
        assert f.post("/api/login", json={"code": "BDM002"}).is_success
        yield f, m
    office_engine.dispose()
    field_engine.dispose()


def visit(code, actor="BDM002"):
    at = datetime.now(IST).isoformat()
    return dict(id=str(uuid4()), actor=actor, data=dict(kind="visit", code=code, started=at, finished=at,
        outcome="Owner", review="Monthly sales", blocker="Stock", exception="GPS unavailable", quantity=1,
        order="Phone", action="Check stock", assignee="Manager", due=at[:10], payment="Reported", amount=500))
