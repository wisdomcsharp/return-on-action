"""The footprint: messy bills cleaned up, and a report from whatever data there is."""
from agent.graph import MissingInput, run
from conftest import SAMPLE

import pytest


def issues_text(r):
    return " ".join(i["text"] for i in r["issues"])


def test_the_duplicate_row_is_removed(report):
    assert any(i["level"] == "fixed" and "duplicate" in i["text"] for i in report["issues"])


def test_the_10x_meter_typo_is_caught(report):
    assert "too high" in issues_text(report)
    leeds = [e for e in report["evidence"].values() if e["label"] == "Leeds Warehouse, August 2025 electricity"]
    assert leeds and 15000 < leeds[0]["value"] < 30000, "corrected to a normal month"


def test_a_bill_with_no_reading_is_estimated(report):
    assert "estimated" in [i["level"] for i in report["issues"]]


def test_both_missing_months_are_filled_from_the_email(report):
    assert [i["level"] for i in report["issues"]].count("filled") == 2
    assert report["baseline"]["sites"]["Manchester Office"]["gas"]["months"] == 12


def test_energy_baseline_is_in_range(report_without_records):
    assert 280 < report_without_records["baseline"]["total_t"] < 330


class TestWhateverDataYouHave:
    def test_a_sites_list_alone_gives_a_report_from_benchmarks(self):
        only_sites = run({"sites.csv": SAMPLE["sites.csv"]}, [])
        est = [i for i in only_sites["issues"] if i["level"] == "estimated"]
        assert only_sites["baseline"]["total_t"] > 0 and len(est) == 6
        assert all(i.get("ask") and i["key"]["month"] == 0 for i in est), "each estimate can be replaced"

    def test_a_real_annual_figure_replaces_the_estimate(self):
        fixed = run({"sites.csv": SAMPLE["sites.csv"]}, [{"type": "reading", "key": {"site": "London HQ", "month": 0, "fuel": "electricity"}, "kwh": 300000}])
        assert abs(fixed["baseline"]["sites"]["London HQ"]["electricity"]["kwh"] - 300000) < 1

    @pytest.fixture(scope="class")
    def only_bills(self):
        return run({"energy_bills.csv": SAMPLE["energy_bills.csv"]}, [])

    def test_bills_alone_take_sites_from_the_bills(self, only_bills):
        assert sorted(s["name"] for s in only_bills["sites"]) == sorted(["London HQ", "Manchester Office", "Leeds Warehouse"])

    def test_bills_alone_dont_invent_actions_that_need_a_floor_area(self, only_bills):
        assert all(a["capex"] > 0 or a["type"] == "tariff" for a in only_bills["scenario"]["actions"])
        assert any(i["level"] == "missing" for i in only_bills["issues"]), "it says what to add"

    def test_nothing_usable_explains_what_to_add(self):
        with pytest.raises(MissingInput, match="sites") as e:
            run({"note.txt": "hello"}, [])
        assert "bill" in str(e.value)
