from contextlib import contextmanager
from datetime import datetime, timedelta
from uuid import uuid4

import pytest

from conftest import visit
from src.shared.config import IST, settings
from src.shared.database import LiveCheckIn, Outlet, database


FEED = "/api/live-check-ins"
CHECK_IN = "/api/live-check-in"


def draft(shop, started=None):
    now = datetime.now(IST)
    lat, lng = shop["pin"]
    return dict(code=shop["code"], started=started or now.isoformat(), card=shop["code"].lower(),
                fix=dict(lat=lat + 12 / 111_195, lng=lng, accuracy=9, captured=now.isoformat()))


def own_shops(field):
    return [shop for shop in field.get("/api/field-pack").json()["shops"] if shop["pin"] and shop["eligible"]]


def test_live_check_in_is_private_and_disappears_after_sync(pair):
    field, manager = pair
    shop = own_shops(field)[0]
    event = visit(shop["code"])
    body = draft(shop, event["data"]["started"])
    assert field.post(CHECK_IN, json=body).is_success
    assert field.get(FEED).status_code == 404
    assert manager.post("/api/logout", json={}).is_success
    assert manager.get(FEED).status_code == 401
    assert manager.post("/api/login", json={}).is_success
    response = manager.get(FEED)
    assert response.headers["Cache-Control"] == "private, no-store"
    [row] = response.json()
    assert row["shop"] == shop["name"] and row["code"] == shop["code"]
    assert row["identity"] == "Shop number" and row["fix"] == body["fix"]
    assert row["comparison"]["distance_m"] == pytest.approx(12, abs=.1)
    assert row["comparison"]["nearest_m"] == pytest.approx(3, abs=.1)
    assert manager.get("/api/overview").json()["visits"] == []
    assert field.get("/api/field-pack").json()["events"] == []
    assert field.post("/api/sync", json=event).is_success
    assert manager.get(FEED).json() == []
    assert field.post(CHECK_IN, json=body).status_code == 409


def test_check_in_rejects_wrong_and_stale_evidence_and_expires(pair, monkeypatch):
    field, manager = pair
    shop, other = own_shops(field)[:2]
    body = draft(shop)
    assert field.post(CHECK_IN, json=dict(body, card=other["code"])).status_code == 422
    stale = dict(body["fix"], captured=(datetime.now(IST) - timedelta(minutes=2)).isoformat())
    assert field.post(CHECK_IN, json=dict(body, fix=stale)).status_code == 422
    assert manager.get(FEED).json() == []

    monkeypatch.setattr(settings, "shop_cards", {shop["code"]: "fixture-enrolled-card"})
    assert field.post(CHECK_IN, json=body).status_code == 422
    assert field.post(CHECK_IN, json=dict(body, card="fixture-enrolled-card")).is_success
    response = manager.get(FEED)
    assert response.json()[0]["identity"] == "Shop card"
    assert "fixture-enrolled-card" not in response.text

    next_draft = draft(other)
    assert field.post(CHECK_IN, json=next_draft).is_success
    old_key = {key: body[key] for key in ("code", "started")}
    assert field.post(CHECK_IN + "/end", json=old_key).is_success
    assert [row["code"] for row in manager.get(FEED).json()] == [other["code"]]
    with contextmanager(field.app.dependency_overrides[database])() as db:
        db.get(LiveCheckIn, "BDM002").expires = (datetime.now(IST) - timedelta(seconds=1)).isoformat()
        db.commit()
    assert manager.get(FEED).json() == []


def test_matching_code_sends_weak_gps_and_submitted_survey_goes_to_review(pair):
    field, manager = pair
    shop = own_shops(field)[0]
    event = visit(shop["code"])
    body = draft(shop, event["data"]["started"])
    outside = dict(body["fix"], lat=body["fix"]["lat"] + .001)
    assert field.post(CHECK_IN, json=dict(body, fix=outside)).is_success
    assert manager.get(FEED).json()[0]["location_status"] == "Outside radius"
    body["fix"].update(accuracy=100)
    assert field.post(CHECK_IN, json=body).is_success
    [live] = manager.get(FEED).json()
    assert live["location_status"] == "GPS uncertain"
    assert live["fix"]["accuracy"] == 100
    assert live["comparison"]["distance_m"] == pytest.approx(12, abs=.1)

    event["data"].update(card=body["card"], fix=body["fix"], exception="", finished=datetime.now(IST).isoformat())
    receipt = field.post("/api/sync", json=event)
    assert receipt.is_success and receipt.json()["result"]["status"] == "Needs review"
    assert manager.get(FEED).json() == []
    evidence = manager.get(f"/api/visits/{event['actor']}/{event['id']}/evidence").json()
    assert evidence["fix"] == body["fix"] and evidence["original"]["proximity"] == "Uncertain"
    overview = manager.get("/api/overview").json()
    review = next(t for t in overview["threads"] if t["category"] == "Review" and t["visit"] == event["id"])
    decision = {key: review[key] for key in ("thread", "revision", "code", "rep", "visit", "category")}
    decision.update(id=str(uuid4()), change="Accept exception", note="Confirmed the visit with the outlet.")
    assert manager.post("/api/actions", json=decision).is_success


def test_live_draft_without_outlet_pin_keeps_the_device_reading(pair):
    field, manager = pair
    shop = own_shops(field)[0]
    with contextmanager(field.app.dependency_overrides[database])() as db:
        outlet = db.get(Outlet, shop["code"])
        outlet.data = {**outlet.data, "pin": None}
        db.commit()
    body = draft(shop)
    assert field.post(CHECK_IN, json=body).is_success
    [row] = manager.get(FEED).json()
    assert row["location_status"] == "Missing pin" and row["fix"] == body["fix"]
    assert row["pin"] is None and row["comparison"] is None


def test_live_check_in_respects_cover_and_discard(pair):
    field, manager = pair
    shop = own_shops(field)[0]
    request = dict(id=str(uuid4()), day=datetime.now(IST).date().isoformat(),
                   outlets=[shop["code"]], reason="Supplier meeting")
    assert field.post("/api/cover-requests", json=request).is_success
    assert field.post("/api/login", json={"code": "BDM003"}).is_success
    body = draft(shop)
    assert field.post(CHECK_IN, json=body).status_code == 403
    decision = dict(revision=1, action="assign", assignments={shop["code"]: "BDM003"}, note="Approved")
    assert manager.post(f"/api/cover-requests/{request['id']}", json=decision).is_success
    assert field.post(CHECK_IN, json=body).is_success
    [row] = manager.get(FEED).json()
    assert row["cover"] and row["rep"] == "BDM003"
    assert field.post(CHECK_IN + "/end", json={key: body[key] for key in ("code", "started")}).is_success
    assert manager.get(FEED).json() == []
