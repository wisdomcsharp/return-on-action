"""Beyond the meters: purchased goods by supplier, the workforce, and half-hourly electricity."""
import json

import pytest

from agent.graph import run
from agent.wider import MULT, interval, kind, spend, workforce
from conftest import ROOT, SITES, by_id, sample_files

LEDGER = "Date,Supplier,Category,Description,Net (£)\n"


def test_the_spend_factors_are_defras_and_cite_their_source():
    f = json.loads((ROOT / "data" / "factors" / "defra_spend_multipliers_2023.json").read_text())
    assert f["publisher"].startswith("Defra") and f["url"].startswith("https://www.gov.uk/")
    assert "excluding VAT" in f["unit"] and f["licence"] == "Open Government Licence 3.0"
    assert len(f["rows"]) > 100
    assert MULT["62"]["kg_per_gbp"] == pytest.approx(0.099918)  # computer programming and consultancy, as published


def test_files_are_recognised_by_their_columns_not_their_names():
    assert kind("Date,Supplier,Category,Net (£)\n2025-01-01,A Ltd,IT,100\n") == "ledger"
    assert kind("Timestamp,Site,kWh\n2025-01-01 00:00,HQ,4.2\n") == "interval"
    assert kind("Employee ID,Site,Gender,FTE\nE1,HQ,Female,1\n") == "people"
    assert kind("Date,Site,Incident type,Days lost\n2025-01-01,HQ,Near miss,0\n") == "incidents"
    assert kind("Site,Period,Fuel,Usage\nHQ,Jan-25,Gas,100\n") is None  # a bill export stays with the energy reader


def test_each_ledger_line_becomes_spend_times_its_industry_factor():
    sp = spend({"ledger.csv": LEDGER + "2025-01-05,Acme Software,IT services,Licences,1000\n"}, [])
    line = sp["lines"][0]
    assert line["sic"] == "62" and line["scope"] == 3 and line["cat"] == "Purchased goods and services"
    assert line["kg"] == pytest.approx(1000 * MULT["62"]["kg_per_gbp"])
    assert "Defra" in line["factor_src"] and line["source"] == {"file": "ledger.csv", "row": 2, "raw": line["source"]["raw"]}


def test_spend_already_counted_elsewhere_is_left_out_not_double_counted():
    files = {"ledger.csv": LEDGER + "2025-01-05,Big Energy,Utilities,Electricity,5000\n2025-01-06,Landlord Ltd,Rent,Q1 rent,20000\n"
                                    "2025-01-07,FuelCo,Fuel card,Diesel,900\n2025-01-08,Paper Co,Stationery,Paper,300\n"}
    sp = spend(files, ["Fleet"])
    assert [ln["supplier"] for ln in sp["lines"]] == ["Paper Co"]
    assert {x["supplier"] for x in sp["left_out"]} == {"Big Energy", "Landlord Ltd", "FuelCo"}
    # With no fuel records, fuel spend is the only evidence there is: it is counted from £ instead.
    assert "FuelCo" in [ln["supplier"] for ln in spend(files, [])["lines"]]


def test_a_line_with_no_category_is_listed_not_guessed():
    sp = spend({"ledger.csv": LEDGER + "2025-01-05,J Smith,Sundry,Misc,250\n"}, [])
    assert not sp["lines"] and sp["unmatched"][0]["supplier"] == "J Smith"


def test_a_suppliers_own_figure_replaces_the_estimate_for_all_their_lines():
    files = {"ledger.csv": LEDGER + "2025-01-05,Acme Software,IT services,,600\n2025-02-05,Acme Software,IT services,,400\n"}
    sp = spend(files, [], [{"type": "supplier", "supplier": "Acme Software", "t": 2.0, "by": "Sam", "at": "2026-01-02T10:00:00"}])
    assert sum(ln["kg"] for ln in sp["lines"]) == pytest.approx(2000)
    assert {ln["basis"] for ln in sp["lines"]} == {"supplier"} and "Sam" in sp["lines"][0]["factor_src"]
    assert sp["suppliers"][0]["basis"] == "supplier" and sp["suppliers"][0]["ask"] is None


def test_the_largest_suppliers_are_asked_first(report):
    sups = report["wider"]["spend"]["suppliers"]
    top = [s for s in sups if s["top"]]
    assert top and sum(s["share"] for s in top) >= 0.8 and sum(s["share"] for s in top[:-1]) < 0.8
    assert all(s["ask"] and "£" in s["ask"]["text"] for s in top)


def test_purchased_goods_join_scope_3_with_every_line_traceable(report):
    cats = report["baseline"]["other"]["cats"]
    pg = cats["Purchased goods and services"]
    ev = report["evidence"]
    assert pg["scope"] == 3 and pg["t"] > 0
    lines = ev[pg["ev"]]["inputs"]
    assert sum(ev[i]["value"] for i in lines) == pytest.approx(pg["t"], abs=0.05)
    assert all("Defra" in ev[i]["sources"][1]["file"] for i in lines)
    assert report["baseline"]["other"]["scope3_t"] == pytest.approx(sum(c["t"] for c in cats.values() if c["scope"] == 3))
    assert report["baseline"]["total_t"] < 330  # Scope 3 is reported beside Scope 1 + 2, never added to it


def test_workforce_figures_come_from_the_hr_export():
    hr = ("Employee ID,Site,Gender,Contract,FTE,Start date,Leave date\n"
          "E1,London HQ,Female,Permanent,1.0,2020-01-01,\nE2,London HQ,Male,Temporary,0.5,2025-03-01,\n"
          "E3,Leeds Warehouse,Female,Permanent,1.0,2019-01-01,2025-06-30\nE4,Leeds Warehouse,Prefer not to say,Permanent,1.0,2018-05-01,\n")
    inc = "Date,Site,Incident type,Days lost\n2025-02-01,Leeds Warehouse,Lost time injury,4\n2025-03-01,Leeds Warehouse,Near miss,0\n"
    w = workforce({"hr.csv": hr, "incidents.csv": inc}, SITES, 2025)
    assert w["headcount"] == 3 and w["fte"] == 2.5 and w["leavers"] == 1
    assert w["gender"] == {"female": 1, "male": 1, "not given": 1} and w["contract"] == {"permanent": 2, "temporary": 1}
    assert w["turnover"] == pytest.approx(1 / 3, abs=0.001)  # 1 leaver ÷ average of 3 on 1 January and 3 on 31 December
    assert (w["lost_time"], w["days_lost"], w["near_misses"]) == (1, 4, 1)


def test_emissions_per_employee_is_a_traceable_intensity_ratio(report):
    ev = report["evidence"]
    assert ev["int:fte"]["inputs"] == ["t:total", "people:fte"]
    assert ev["int:fte"]["value"] == pytest.approx(ev["t:total"]["value"] / ev["people:fte"]["value"], abs=0.01)


def _meter(night_kw, quiet_kw, quiet_days=(2, 9, 16)):
    from datetime import datetime, timedelta
    t0, rows = datetime(2025, 1, 6), ["Timestamp,Site,kWh"]
    for i in range(28 * 48):
        t = t0 + timedelta(minutes=30 * i)
        working = t.weekday() < 5 and 7 <= t.hour < 19
        kw = 80 if working else quiet_kw if (t - t0).days in quiet_days else night_kw
        rows.append(f"{t:%Y-%m-%d %H:%M},London HQ,{kw / 2}")
    return "\n".join(rows) + "\n"


def test_out_of_hours_waste_is_measured_against_the_buildings_own_quietest_nights():
    m = interval({"hh.csv": _meter(30, 18)}, SITES, 0.25, 0.177)[0]
    assert m["site"] == "London HQ" and m["night_kw"] == 30 and m["best_night_kw"] == 18
    assert m["avoidable_kwh"] == round(12 * (8760 - 52 * 5 * 12))
    assert m["avoidable_gbp"] == round(m["avoidable_kwh"] * 0.25)
    # A building that is already as low as it gets has nothing to find.
    assert interval({"hh.csv": _meter(20, 20)}, SITES, 0.25, 0.177)[0]["avoidable_kwh"] == 0


def test_under_a_week_of_readings_says_nothing():
    short = "\n".join(_meter(30, 18).split("\n")[:200]) + "\n"
    assert interval({"hh.csv": short}, SITES, 0.25, 0.177) == []


def test_the_newest_readings_speak_for_a_site():
    old = _meter(30, 18)
    new = old.replace("2025-01", "2025-02").replace("2025-02-0", "2025-02-1")
    got = interval({"old.csv": old, "new.csv": new}, SITES, 0.25, 0.177)
    assert len(got) == 1 and got[0]["file"] == "new.csv"


def test_the_sample_finds_out_of_hours_use_with_an_owner_and_a_draft(report):
    card = next(c for c in report["found"] if c["category"] == "Out-of-hours electricity")
    assert card["owner"] == "Facilities manager" and card["draft"] and card["counted_ev"]
    assert report["evidence"][card["counted_ev"][0]]["value"] > 0


def test_new_files_are_named_for_what_they_are_never_skipped(report):
    for f in ("purchase_ledger.csv", "hr_employees.csv", "incident_log.csv", "smart_meter_london.csv"):
        notes = [i["text"] for i in report["issues"] if i.get("source", {}).get("file") == f]
        assert notes and all("read as" in n and "skipped" not in n for n in notes)
    assert not [c for c in report["found"] if c["source"].get("file") in ("purchase_ledger.csv", "hr_employees.csv")]


def test_frameworks_now_cover_suppliers_and_workforce(report):
    reqs = by_id(report["frameworks"]["requirements"])
    assert reqs["suppliers"]["status"] == "partial" and reqs["suppliers"]["ask"]
    assert reqs["workforce"]["status"] == "covered" and "S1-6" in reqs["workforce"]["asks"]["esrs"]
    bare = run(sample_files(without=("purchase_ledger.csv", "hr_employees.csv", "incident_log.csv", "smart_meter_london.csv")), [])
    reqs = by_id(bare["frameworks"]["requirements"])
    assert reqs["suppliers"]["status"] == "missing" and reqs["workforce"]["status"] == "missing"
