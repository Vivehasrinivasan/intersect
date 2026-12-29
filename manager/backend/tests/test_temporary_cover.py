from datetime import date, datetime, timedelta
from uuid import uuid4

from sqlalchemy.orm import Session

from conftest import visit
from src.modules.coordination import routes as coordination
from src.modules.coordination.store import Pulse
from src.shared.config import IST


def sign_in(client, code):
    assert client.post("/api/login", json={"code": code}).is_success


def test_multi_outlet_cover_transfer_and_late_visit(pair):
    field, manager = pair
    original = field.get("/api/field-pack").json()
    day = original["today"]
    first, second, removed, added = [
        s for s in original["shops"] if s["eligible"] and s["pin"]
    ][:4]
    a, b, c, d = [shop["code"] for shop in (first, second, removed, added)]
    request = dict(id=str(uuid4()), day=day, outlets=[a, b, c], reason="Supplier meeting")
    path = "/api/cover-requests"
    url = path + "/" + request["id"]
    response = field.post(path, json=request)
    assert response.status_code == 201, response.text
    assert field.post(path, json=request).json() == response.json()
    assert field.post(path, json=dict(request, id=str(uuid4()))).status_code == 409
    assert manager.get("/api/overview").json()["pendingCover"] == 1
    items = manager.get(path).json()
    assert len(items) == 1 and len(items[0]["shops"]) == 3

    sign_in(field, "BDM003")
    assert not field.get("/api/field-pack").json()["cover_requests"]
    at = visit(a, "BDM003")["data"]["started"]
    assert field.post("/api/cover-location", json=dict(
        actor="BDM003", lat=first["pin"][0], lng=first["pin"][1], accuracy=25, captured=at)).is_success
    assert field.post("/api/cover-location", json=dict(actor="BDM003", lat=90, lng=180, accuracy=2500, captured=at)).status_code == 422
    assert field.post("/api/cover-location", json=dict(actor="BDM004", lat=0, lng=0, accuracy=25, captured=at)).status_code == 403
    third_pack = field.get("/api/field-pack").json()
    nearby = manager.get(url + "/nearby", params={"outlet": a}).json()
    closest = nearby["candidates"][0]
    assert closest["code"] == "BDM003" and closest["km"] < 1
    assert "lat" not in closest and len(closest["week"]) == 7
    assert any(day["stops"] for day in closest["week"]) and third_pack["days"]

    approve = dict(revision=1, action="assign", assignments={a: "BDM003", b: "BDM003", d: "BDM004"}, note="Cover approved")
    response = manager.post(url, json=approve)
    assert response.is_success, response.text
    assert manager.post(url, json=approve).status_code == 409
    current = field.get("/api/field-pack").json()
    assert {s["code"] for s in current["shops"] if s.get("cover")} == {a, b}
    assert any(s["billing"] and s["cover_day"] == day for s in current["shops"] if s["code"] == a)
    attempt = visit(b, "BDM003")
    attempt["data"].update(outcome="Closed", order="", quantity=0, payment="None", amount=0)
    assert field.post("/api/sync", json=attempt).is_success
    assert field.post("/api/sync", json=visit(a, "BDM003")).is_success
    assignments = {t["code"]: t for t in field.get("/api/field-pack").json()["threads"] if t["category"] == "Cover"}
    assert assignments[a]["completed_by"] == current["rep"]["name"]
    assert "completed_by" not in assignments[b]
    late = visit(b, "BDM003")
    transfer = dict(approve, revision=2, assignments={a: "BDM004", b: "BDM004"})
    assert manager.post(url, json=transfer).status_code == 409
    transfer["assignments"][a] = "BDM003"
    assert manager.post(url, json=transfer).is_success
    after = field.get("/api/field-pack").json()
    assert {s["code"] for s in after["shops"] if s.get("cover")} == {a}
    assert not any(t["code"] == b for t in after["threads"])
    assert field.post("/api/sync", json=visit(b, "BDM003")).status_code == 403
    assert field.post("/api/sync", json=late).is_success

    sign_in(field, "BDM004")
    assignee = field.get("/api/field-pack").json()
    assert {s["code"] for s in assignee["shops"] if s.get("cover")} == {b}
    assignment = next(t for t in assignee["threads"] if t["category"] == "Cover" and t["code"] == b)
    assert assignment["completed_by"] == current["rep"]["name"]
    assert field.post("/api/sync", json=visit(b, "BDM004")).is_success
    detail = manager.get(url).json()
    outlets = {s["code"]: s for s in detail["shops"]}
    assert outlets[b]["assigned"]["code"] == "BDM004"
    assert outlets[b]["completed"]["code"] == "BDM003"
    assert outlets[c]["removed"]
    monthly = [v for v in manager.get("/api/overview").json()["visits"] if v["cover"] and v["data"]["outcome"] == "Owner"]
    assert len(monthly) == 3 and {v["rep"] for v in monthly if v["data"]["code"] == b} == {"BDM003", "BDM004"}
    transferred = next(t for t in manager.get("/api/overview").json()["threads"] if t["category"] == "Cover" and t["code"] == b)
    assert [m["change"] for m in transferred["messages"]] == ["Assign cover", "Transfer cover"]

    sign_in(field, "BDM002")
    with Session(coordination.office_engine()) as office, office.begin():
        office.get(Pulse, "BDM002").at = (datetime.now(IST) - timedelta(minutes=2)).isoformat()
    response = field.get("/api/field-pack")
    assert response.is_success
    result = response.json()["cover_requests"][0]
    assert result["state"] == "Approved"
    shops = {s["code"]: s for s in result["shops"]}
    assert shops[a]["completed"]["code"] == "BDM003"
    assert shops[b]["assigned"]["code"] == "BDM004" and shops[b]["completed"]["code"] == "BDM003"
    assert shops[c]["removed"] and shops[c]["completed"] is None


def test_cover_date_independent_of_beat_and_location(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    day = (date.fromisoformat(pack["today"]) + timedelta(days=14)).isoformat()
    code = next(s["code"] for s in pack["shops"] if s["eligible"])
    path = "/api/cover-requests"
    req = dict(id=str(uuid4()), day=day, outlets=[code], reason="Leave")
    assert field.post(path, json=req).is_success
    outlook = manager.get(path+"/"+req["id"]+"/nearby", params={"outlet":code}).json()
    assert all(p["km"] is None for p in outlook["candidates"])
    assert manager.post(path+"/"+req["id"], json=dict(revision=1, action="assign", assignments={code:"BDM003"})).is_success
    sign_in(field, "BDM003")
    assert next(s for s in field.get("/api/field-pack").json()["shops"] if s["code"]==code)["cover_day"] == day
    assert field.post("/api/sync", json=visit(code, "BDM003")).status_code == 403
    own = next(s["code"] for s in field.get("/api/field-pack").json()["shops"] if not s.get("cover"))
    assert field.post("/api/sync", json=visit(own, "BDM003")).is_success


def test_existing_single_outlet_cover_can_be_managed(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    day = pack["today"]
    code = pack["days"][day][0]
    old = visit(code)
    old["data"].update(outcome="Cover request", action="Need cover", exception="Leave",
                       payment="None", amount=0, order="", quantity=0)
    assert field.post("/api/sync", json=old).is_success
    pending = next(t for t in manager.get("/api/overview").json()["threads"] if t["category"]=="Cover request")
    body = {k: pending[k] for k in ("thread","revision","category","code","rep","visit")}
    body.update(id=str(uuid4()), change="Approve cover", cover_rep="BDM003", due=day, note="Please visit")
    assert manager.post("/api/actions", json=body).is_success
    legacy = {"thread": f"cover:{code}:{day}"}
    endpoint = "/api/cover-requests/adopt"
    response = manager.post(endpoint, json=legacy)
    assert response.is_success, response.text
    assert manager.post(endpoint, json=legacy).json() == response.json()
    linked = field.get("/api/field-pack").json()["cover_requests"][0]
    assert linked["legacy_visit"] == old["id"]
    uri = "/api/cover-requests/" + response.json()["id"]
    assert manager.post(uri, json=dict(revision=1, action="assign", assignments={code:"BDM004"})).is_success
    sign_in(field, "BDM003")
    assert all(s["code"] != code for s in field.get("/api/field-pack").json()["shops"])
    sign_in(field, "BDM004")
    assert any(s["code"] == code and s.get("cover") for s in field.get("/api/field-pack").json()["shops"])
