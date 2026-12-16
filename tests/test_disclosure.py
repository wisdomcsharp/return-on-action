"""The disclosure uses the same numbers as everything else, and every item before publishing can be done in the app."""
import pytest

from agent.graph import run
from conftest import sample_files


def need(d, nid):
    return next(n for n in d["needs"] if n["id"] == nid)


def test_scope_1_plus_scope_2_is_the_total(report):
    E = report["evidence"]
    assert abs(E["t:scope1"]["value"] + E["t:scope2"]["value"] - report["baseline"]["total_t"]) < 0.2


def test_every_disclosure_figure_links_to_evidence(report):
    ids = [i for sec in report["disclosure"]["sections"] for row in sec.get("rows", []) for i in row.get("ev", [])]
    assert ids and all(i in report["evidence"] for i in ids)


def test_market_based_scope_2_is_not_made_up(report):
    assert not any(i.startswith(("t:mkt", "t:scope2m")) for i in report["evidence"])
    assert not need(report["disclosure"], "market")["done"]


def test_readings_to_confirm_are_on_the_checklist(report):
    assert not need(report["disclosure"], "readings")["done"] and not report["disclosure"]["ready"]


class TestEverythingDone:
    """Confirm every reading, give supplier figures, decide Scope 3 and set a target: the report is ready."""

    @pytest.fixture(scope="class")
    def done(self, report):
        asks = [i for i in report["issues"] if i.get("ask")]
        fb = [{"type": "reading", "key": asks[0]["key"], "kwh": 30000, "by": "Sam"}] + [{"type": "reading", "key": i["key"]} for i in asks[1:]]
        fb += [{"type": "market", "site": x["name"], "kg_per_kwh": 0.0 if k == 0 else 0.2} for k, x in enumerate(report["sites"])]
        fb += [{"type": "scope3", "reason": "not material"}, {"type": "target", "base_year": 2025, "cut": 0.4, "by_year": 2030}]
        return asks, run(sample_files(), fb)

    def test_confirming_every_reading_ticks_it_off(self, done):
        _, r2 = done
        assert need(r2["disclosure"], "readings")["done"] and r2["disclosure"]["measured_share"] == 1.0

    def test_a_corrected_reading_flows_into_the_footprint(self, report, done):
        asks, r2 = done
        k = asks[0]["key"]
        assert any(rec["id"].startswith("rec:") and k["site"] in rec["label"] and rec["label"].endswith(k["fuel"]) and rec["value"] == 30000
                   for rec in r2["evidence"].values())
        assert abs(r2["baseline"]["total_t"] - report["baseline"]["total_t"]) > 0.1

    def test_market_based_scope_2_uses_the_supplier_figures(self, done):
        _, r2 = done
        exp = sum(r2["baseline"]["sites"][x["name"]]["electricity"]["kwh"] * (0.0 if k == 0 else 0.2) / 1000 for k, x in enumerate(r2["sites"]))
        assert abs(r2["evidence"]["t:scope2m"]["value"] - exp) < 0.2

    def test_the_target_is_worked_out_from_the_base_year(self, done):
        _, r2 = done
        assert abs(r2["evidence"]["t:target"]["value"] - r2["baseline"]["total_t"] * 0.6) < 0.2

    def test_with_all_four_done_the_report_is_ready(self, done):
        _, r2 = done
        assert r2["disclosure"]["ready"] and all(n["done"] for n in r2["disclosure"]["needs"])
