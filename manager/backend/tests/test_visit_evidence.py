from contextlib import contextmanager
from datetime import datetime, timedelta
from uuid import uuid4

import pytest

from conftest import visit
from src.shared.database import Event, Outlet, database


def evidence_path(event):
    return f"/api/visits/{event['actor']}/{event['id']}/evidence"


def test_evidence_preserves_assessed_pin_and_review_uses_existing_thread(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    shop = next(s for s in pack["shops"] if s["eligible"] and s["pin"])
    lat, lng = shop["pin"]
    event = visit(shop["code"])
    event["data"].update(fix=dict(lat=lat + 133_302 / 111_195, lng=lng, accuracy=100_000,
                                  captured=event["data"]["started"]),
                         card="fixture card identifier", exception="Missing pin")
    receipt = field.post("/api/sync", json=event)
    assert receipt.is_success
    assert "location_snapshot" not in receipt.json()["result"]
    assert "location_snapshot" not in field.get("/api/field-pack").json()["events"][0]["result"]

    path = evidence_path(event)
    assert field.get(path).status_code == 404
    assert manager.get(path.replace("BDM002", "BDM003")).status_code == 404
    assert manager.post("/api/logout", json={}).is_success
    assert manager.get(path).status_code == 401
    assert manager.post("/api/login", json={}).is_success
    response = manager.get(path)
    data = response.json()
    assert response.headers["Cache-Control"] == "private, no-store"
    assert data["pin_source"] == "assessment" and data["pin"] == shop["pin"]
    assert data["assessed_at"] and data["capture_offset_s"] == 0 and data["radius_m"] == 50
    assert data["comparison"]["relationship"] == "outside"
    assert data["comparison"]["distance_m"] == pytest.approx(133_302, abs=1)
    assert data["comparison"]["nearest_m"] == pytest.approx(33_302, abs=1)
    assert data["original"]["card"] == "Unregistered"
    assert "fixture card identifier" not in response.text

    with contextmanager(field.app.dependency_overrides[database])() as db:
        outlet = db.get(Outlet, shop["code"])
        outlet.data = {**outlet.data, "pin": [lat + 1, lng]}
        db.commit()
    assert manager.get(path).json() == data
    assert field.post("/api/sync", json=event).json() == receipt.json()

    overview = manager.get("/api/overview").json()
    assert "location_snapshot" not in overview["visits"][0]["evidence"]
    assert "fix" not in overview["visits"][0]["data"]
    review = next(t for t in overview["threads"] if t["category"] == "Review")
    decision = {key: review[key] for key in ("thread", "revision", "code", "rep", "visit", "category")}
    decision.update(id=str(uuid4()), change="Request pin correction", note="Verify the storefront pin.")
    assert manager.post("/api/actions", json={**decision, "note": " "}).status_code == 422
    assert manager.post("/api/actions", json=decision).json()["status"] == "Returned"
    thread = next(t for t in field.get("/api/field-pack").json()["threads"] if t["thread"] == review["thread"])
    assert thread["action_for"] == "BDM" and thread["decision"] == "Request pin correction"
    assert manager.get(path).json() == data


def test_legacy_stale_and_missing_location_cases(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    shop = next(s for s in pack["shops"] if s["eligible"] and s["pin"])
    lat, lng = shop["pin"]
    event = visit(shop["code"])
    event["data"]["fix"] = dict(lat=lat + 64 / 111_195, lng=lng, accuracy=20,
                                captured=event["data"]["started"])
    assert field.post("/api/sync", json=event).is_success
    before = manager.get(evidence_path(event)).json()
    assert before["comparison"]["relationship"] == "overlap" and before["original"]["proximity"] == "Uncertain"

    stale = visit(shop["code"])
    timestamp = datetime.fromisoformat(stale["data"]["started"]) - timedelta(seconds=35)
    stale["data"]["fix"] = dict(lat=lat, lng=lng, accuracy=8, captured=timestamp.isoformat())
    assert field.post("/api/sync", json=stale).is_success
    old_reading = manager.get(evidence_path(stale)).json()
    assert old_reading["capture_offset_s"] == 35 and old_reading["comparison"]["relationship"] == "within"
    assert old_reading["original"]["proximity"] == "Unavailable"

    missing = visit(shop["code"])
    assert field.post("/api/sync", json=missing).is_success
    assert manager.get(evidence_path(missing)).json()["fix"] is None
    with contextmanager(field.app.dependency_overrides[database])() as db:
        row = db.get(Event, (event["actor"], event["id"]))
        row.result = {key: value for key, value in row.result.items() if key != "location_snapshot"}
        outlet = db.get(Outlet, shop["code"])
        outlet.data = {**outlet.data, "pin": [lat + 0.01, lng]}
        db.commit()
    legacy = manager.get(evidence_path(event)).json()
    assert legacy["pin_source"] == "current" and legacy["pin"] == [lat + 0.01, lng]
    assert legacy["original"] == before["original"] and legacy["comparison"]["relationship"] == "outside"

    unpinned = next(s for s in pack["shops"] if s["eligible"] and s["pin"] is None)
    no_pin = visit(unpinned["code"])
    no_pin["data"]["fix"] = dict(lat=lat, lng=lng, accuracy=10, captured=no_pin["data"]["started"])
    assert field.post("/api/sync", json=no_pin).is_success
    with contextmanager(field.app.dependency_overrides[database])() as db:
        outlet = db.get(Outlet, unpinned["code"])
        outlet.data = {**outlet.data, "pin": [lat, lng]}
        db.commit()
    recorded = manager.get(evidence_path(no_pin)).json()
    assert recorded["pin_source"] == "assessment" and recorded["pin"] is None
    assert recorded["fix"] is not None and recorded["comparison"] is None
