from datetime import datetime, timedelta
from uuid import uuid4

import pytest

from conftest import visit
from test_workflow import command


def thread(client, path, category):
    return next(t for t in client.get(path).json()["threads"] if t["category"] == category)


def response(case, change, note="Checked with the owner", **details):
    return dict(actor=case["rep"], id=str(uuid4()), data=dict(kind="reply", thread=case["thread"],
                revision=case["revision"], change=change, note=note, **details))


@pytest.mark.parametrize(("category", "decision", "correction", "key", "expected", "finish"), [
    ("Review", "Return report", dict(kind="report", review="Revised purchase comparison",
         blocker="Credit", questions=[dict(question="Next delivery?", answer="Friday")]),
     "review", "Revised purchase comparison", "Accept exception"),
    ("Order", "Request correction", dict(kind="order", order="128 GB", quantity=5),
     "quantity", 5, "Accept order"),
    ("Collection", "Request correction", dict(kind="collection", amount=1250, reference="Receipt 42"),
     "amount", 1250, "Reconcile"),
])
def test_structured_correction_round_trip(pair, category, decision, correction, key, expected, finish):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    event = visit(pack["days"][pack["today"]][0])
    assert field.post("/api/sync", json=event).is_success
    before = field.get("/api/conversation-version").json()["version"]
    case = thread(manager,"/api/overview",category)
    assert manager.post("/api/actions", json=command(case,decision)).is_success
    assert field.get("/api/conversation-version").json()["version"] == before + 1

    case = thread(field,"/api/field-pack",category)
    assert case["action_for"] == "BDM" and case["correction_kind"] == correction["kind"]
    assert manager.post("/api/actions", json=command(case,finish)).status_code == 409
    assert field.post("/api/sync", json=response(case,"Correct")).status_code == 422
    stale = response(case,"Correct",correction=correction)
    assert field.post("/api/sync", json=response(case,"Reply",note="Checking now")).is_success
    assert thread(field,"/api/field-pack",category)["action_for"] == "BDM"
    assert field.post("/api/sync", json=stale).status_code == 409

    new_case = thread(field,"/api/field-pack",category)
    if category == "Review":
        current = datetime.fromisoformat(event["data"]["started"]).date()
        correction.update(review_previous=(current - timedelta(days=30)).isoformat(),
                          review_current=(current + timedelta(days=1)).isoformat())
        assert field.post("/api/sync", json=response(new_case,"Correct",correction=correction)).status_code == 422
        correction["review_current"] = current.isoformat()
    fixed = response(new_case,"Correct",correction=correction)
    result = field.post("/api/sync", json=fixed)
    assert result.is_success, result.text
    assert field.post("/api/sync", json=fixed).json() == result.json()
    assert field.get("/api/conversation-version").json()["version"] == before + 3
    assert manager.get("/api/conversation-version").json()["version"] == before + 3

    updated = manager.get("/api/overview").json()
    assert updated["conversationVersion"] == before + 3
    row = next(v for v in updated["visits"] if v["id"] == event["id"])
    assert row["data"][key] == expected
    assert row["evidence"]["status"] == "Needs review"
    case = next(t for t in updated["threads"] if t["category"] == category)
    assert case["action_for"] == "Manager" and case["messages"][-1]["correction"] == correction["kind"]
    assert manager.post("/api/actions", json=command(case,finish)).is_success
    final = thread(field,"/api/field-pack",category)
    assert final["action_for"] is None and final["confirmation_for"] == "BDM"
    assert field.post("/api/sync",json=response(final,"Confirm")).is_success
    pack = field.get("/api/field-pack").json()
    assert next(e for e in pack["events"] if e["id"] == event["id"])["data"][key] == expected
    assert next(r for r in pack["reports"] if r["id"] == event["id"])["data"][key] == expected
    assert field.post("/api/sync", json=event).is_success  # Original event is retained verbatim.


def test_new_bdm_owned_promise_and_private_refresh(pair):
    field, manager = pair
    pack = field.get("/api/field-pack").json()
    source = visit(pack["days"][pack["today"]][0])
    source["data"]["assignee"] = "BDM"
    assert field.post("/api/sync", json=source).is_success
    order = thread(field,"/api/field-pack","Order")
    assert order["action_for"] == "Manager" and order["revision"] == 0
    assert field.post("/api/sync",json=response(order,"Reply",note="Retailer will accept either colour")).is_success
    manager_order = thread(manager,"/api/overview","Order")
    assert manager_order["action_for"] == "Manager" and manager_order["messages"][-1]["change"] == "Reply"
    case = thread(field,"/api/field-pack","Promise")
    assert case["action_for"] == "BDM" and case["revision"] == 0
    assert field.post("/api/sync",json=response(case,"Resolve",note="Retailer accepted the delivery date")).is_success
    complete = thread(manager,"/api/overview","Promise")
    assert complete["confirmation_for"] == "Manager"
    assert manager.post("/api/actions",json=command(complete,"Confirm")).is_success
    assert field.post("/api/login",json={"code":"BDM003"}).is_success
    assert field.get("/api/conversation-version").json()["version"] == 0
    other = response(complete,"Reply")
    other["actor"] = "BDM003"
    assert field.post("/api/sync",json=other).status_code == 403
    assert manager.post("/api/logout",json={}).is_success
    assert manager.get("/api/conversation-version").status_code == 401


def test_survey_permission_repeat_review_and_archive(pair):
    field, manager = pair
    fresh = field.get("/api/field-pack").json()
    code = fresh["days"][fresh["today"]][0]
    first = visit(code)
    second = visit(code)
    previous = visit(code)
    older = (datetime.fromisoformat(previous["data"]["started"]).replace(day=1) - timedelta(days=1)).isoformat()
    previous["data"].update(started=older, finished=older)
    for item in (first, second, previous):
        assert field.post("/api/sync", json=item).is_success

    def report(visit_id):
        return next(v for v in manager.get("/api/overview").json()["visits"] if v["id"] == visit_id)

    assert report(first["id"])["survey_repeat"] == 2 and report(second["id"])["survey_match"]
    assert "survey_repeat" not in report(previous["id"])
    rep = first["actor"]
    case = dict(category="Survey", visit=first["id"], thread=f"{rep}:{first['id']}:Survey",
                revision=0, rep=rep, code=code)
    correction = dict(kind="report", review="Updated purchase note", blocker="Terms")
    assert field.post("/api/sync", json=response(case,"Correct",correction=correction)).status_code == 409
    request = response(case,"Request edit",note="Need to correct the purchase note")
    assert field.post("/api/sync", json=request).is_success
    waiting = thread(manager,"/api/overview","Survey")
    assert waiting["edit_requested"] and waiting["action_for"] == "Manager"
    assert manager.post("/api/actions",json=command(waiting,"Decline edit")).is_success
    denied = thread(field,"/api/field-pack","Survey")
    assert not denied["edit_requested"] and not denied["action_for"]
    assert field.post("/api/sync",json=response(denied,"Correct",correction=correction)).status_code == 409
    assert field.post("/api/sync",json=response(denied,"Request edit")).is_success
    assert manager.post("/api/actions",json=command(thread(manager,"/api/overview","Survey"),"Return report")).is_success
    granted = thread(field,"/api/field-pack","Survey")
    assert granted["correction_kind"] == "report"
    amendment = response(granted,"Correct",correction=correction)
    assert field.post("/api/sync",json=amendment).is_success
    assert manager.post("/api/actions",json=command(thread(manager,"/api/overview","Survey"),"Approve survey")).is_success
    approved = thread(manager,"/api/overview","Survey")
    assert approved["state"] == "Resolved" and report(first["id"])["data"]["review"] == correction["review"]
    assert manager.post("/api/actions",json=command(approved,"Return report")).is_success
    reopened = thread(manager,"/api/overview","Survey")
    assert reopened["action_for"] == "BDM"
    assert manager.post("/api/actions",json=command(reopened,"Archive survey")).is_success
    archived = thread(field,"/api/field-pack","Survey")
    assert archived["archived"] and not archived["action_for"]
    assert field.post("/api/sync",json=response(archived,"Correct",correction=correction)).status_code == 409
    assert report(first["id"])["survey_archived"] and "survey_repeat" not in report(second["id"])
    assert report(first["id"])["data"]["amount"] == first["data"]["amount"]
    assert not any(r["id"]==first["id"] for r in field.get("/api/field-pack").json()["reports"])
    assert field.post("/api/sync",json=first).is_success
    assert manager.post("/api/actions",json=command(archived,"Restore survey")).is_success
    assert not report(first["id"])["survey_archived"] and report(second["id"])["survey_repeat"] == 2
    assert manager.post("/api/logout",json={}).is_success
    assert manager.post("/api/actions",json=command(archived,"Archive survey")).status_code == 401
