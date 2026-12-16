"""The company model, reuse of what it knows, live feeds and their safety checks."""
import pytest

import feeds
from agent.graph import run
from agent.model import build
from conftest import BILL_HEADER


def _r(id, created, period, t, area=2600, by=None):
    return {"id": id, "name": f"Report {id}", "created": created, "period": period, "files": ["bills.csv"],
            "sites": [{"name": "London HQ", "type": "Office", "area": area, "t": t}],
            "suppliers": [{"name": "Acme", "spend": 1000, "t": 0.1, "basis": "spend", "industries": ["IT"]}],
            "owners": [{"role": "Facilities manager", "what": "Lighting survey"}], "methods": ["DESNZ GHG conversion factors 2025"],
            "signoff": {"status": "approved", "history": [{"action": "approve", "label": "Approved", "by": by, "role": "Approver", "at": created}]} if by else None}


def test_the_model_joins_reports_into_one_history_per_site():
    m = build([_r("b", "2026-02-01", "2025", 90), _r("a", "2025-02-01", "2024", 100)], [])
    site = m["sites"][0]
    assert [h["period"] for h in site["history"]] == ["2024", "2025"] and site["change"] == pytest.approx(-0.1)
    assert m["suppliers"][0]["spend"] == 2000 and m["reports"] == 2


def test_two_reports_for_the_same_period_are_not_a_trend():
    m = build([_r("a", "2026-01-01", "2025", 100), _r("b", "2026-02-01", "2025", 100)], [])
    assert len(m["sites"][0]["history"]) == 1 and m["sites"][0]["change"] is None


def test_the_model_records_who_decided_and_who_approved():
    memory = [{"type": "reject", "label": "Skip solar", "by": "Ada", "at": "2026-01-05", "reason": "Leased roof"}]
    m = build([_r("a", "2026-01-01", "2025", 100, by="Ben")], memory)
    people = {p["name"]: p for p in m["people"]}
    assert people["Ada"]["decisions"] == 1 and people["Ben"]["signoffs"] == 1 and "Approver" in people["Ben"]["roles"]
    assert any("Leased roof" in e["detail"] for e in m["timeline"])
    assert m["roles"][0]["role"] == "Facilities manager"


def test_a_floor_area_change_is_an_event():
    m = build([_r("a", "2025-01-01", "2024", 100, area=2600), _r("b", "2026-01-01", "2025", 100, area=2900)], [])
    assert any("floor area changed" in e["what"] for e in m["timeline"]) and m["sites"][0]["area"] == 2900


def test_a_new_report_starts_from_what_the_model_knows():
    bills = BILL_HEADER + "".join(f"London HQ,2025-{m:02d},Electricity,30000,kWh,7500,\n" for m in range(1, 13))
    known = [{"name": "London HQ", "type": "Office", "area": 2600, "heating": "Gas boiler (2009)", "from": "Report 2024"}]
    r = run({"bills.csv": bills}, [], known=known)
    site = r["sites"][0]
    assert site["area"] == 2600 and site["heating"] == "Gas boiler (2009)"
    assert any("company model" in i["text"] for i in r["issues"])
    assert "int:London HQ" in r["evidence"] or any(k.startswith("int:") for k in r["evidence"])  # floor area makes the ratio possible


def test_google_sheet_links_become_csv_exports():
    assert feeds.csv_url("https://docs.google.com/spreadsheets/d/abc123/edit#gid=42") == \
        "https://docs.google.com/spreadsheets/d/abc123/export?format=csv&gid=42"
    assert feeds.csv_url("https://example.com/data.csv") == "https://example.com/data.csv"


@pytest.mark.parametrize("url", ["http://example.com/x.csv", "https://localhost/x.csv", "https://127.0.0.1/x.csv", "https://10.0.0.5/x.csv",
                                 "https://169.254.169.254/latest/meta-data", "file:///etc/passwd"])
def test_feeds_only_fetch_public_https_addresses(url):
    with pytest.raises(ValueError):
        feeds.pull(url)


def test_pushed_readings_build_up_and_a_wrong_key_is_refused(monkeypatch):
    monkeypatch.setattr(feeds, "_db", lambda: False)
    made = feeds.create("team1", "HQ meter")
    feeds.push(made["token"], "Timestamp,Site,kWh\n2026-01-01 00:00,HQ,4\n")
    feeds.push(made["token"], "Timestamp,Site,kWh\n2026-01-01 00:30,HQ,5\n")
    feeds.push(made["token"], "2026-01-01 01:00,HQ,6\n")  # a batch without a header: every line is a reading
    got = feeds.read("team1", made["id"])
    assert got["rows"] == 3 and got["text"].count("Timestamp") == 1
    assert feeds.read("another team", made["id"]) is None
    with pytest.raises(KeyError):
        feeds.push("not-the-key", "a,b\n1,2\n")


def test_the_push_address_works_without_the_sign_in_cookie_but_nothing_else_does(monkeypatch):
    from fastapi.testclient import TestClient
    import index
    monkeypatch.setenv("DEMO_PASSWORD", "secret")
    monkeypatch.setattr(feeds, "_db", lambda: False)
    c = TestClient(index.app)
    assert c.post("/api/feeds", json={"name": "x"}).status_code == 401
    assert c.post("/api/feeds/push/wrong-key", content="a,b\n1,2\n").status_code == 404  # reached the handler, refused by key
