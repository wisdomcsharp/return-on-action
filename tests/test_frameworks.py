"""The framework map (SECR, UK SRS, CSRD, CDP, TCFD): what the report answers, from data, documents or the team, and what's missing."""
from agent.frameworks import assess
from agent.graph import run
from conftest import by_id, sample_files


def reqs(res):
    return by_id(res["frameworks"]["requirements"])


def test_all_five_frameworks_are_mapped_with_official_sources(report):
    fw = report["frameworks"]["frameworks"]
    assert {f["id"] for f in fw} == {"secr", "uksrs", "esrs", "cdp", "tcfd"}
    assert all(f["url"].startswith("https://") for f in fw)


def test_measured_items_are_covered_with_evidence(report):
    r = reqs(report)
    assert r["method"]["status"] == "covered" and r["intensity"]["status"] == "covered" and r["intensity"]["refs"]


def test_scope_1_is_partly_while_vans_and_aircon_are_only_mentioned(report_without_records):
    r = reqs(report_without_records)["scope1"]
    assert r["status"] == "partial" and any(x.startswith("found:") for x in r["refs"])


def test_scope_1_is_covered_once_their_records_are_uploaded(report):
    assert reqs(report)["scope1"]["status"] == "covered"


def test_governance_comes_from_the_board_minutes_quoted(report):
    g = reqs(report)["governance"]
    assert g["basis"] == "document" and "file:board_minutes.txt" in g["refs"] and "“" in g["detail"]


def test_without_the_minutes_governance_and_scenarios_are_missing():
    r = reqs(run(sample_files(without=("board_minutes.txt",)), []))
    assert r["governance"]["status"] == "missing" and r["scenario"]["status"] == "missing"


def test_a_typed_answer_covers_a_requirement_with_who_and_when():
    ans = run(sample_files(), [{"type": "answer", "req": "scenario", "text": "We ran a 1.5°C and a 3°C scenario in October.", "by": "Sam", "at": "2026-12-16T10:00:00Z"}])
    s = reqs(ans)["scenario"]
    assert s["status"] == "covered" and s["basis"] == "stated" and "Sam" in s["detail"]


def test_answers_update_the_map_without_rerunning_the_agent(report):
    quick = assess({**report, "files": sample_files(), "feedback": [{"type": "answer", "req": "carbon_price", "text": "£50/t in all capex cases", "by": "Jo"}]},
                   matches=report["frameworks"]["matches"])
    assert by_id(quick["requirements"])["carbon_price"]["basis"] == "stated"


def test_every_gap_has_a_drafted_request_or_a_fix_in_the_app(report):
    assert all((x["ask"] and x["ask"]["to"]) or x["fix"] for x in report["frameworks"]["requirements"] if x["status"] != "covered")


def test_secr_doesnt_ask_for_scope_3_but_uk_srs_does(report):
    s3 = reqs(report)["scope3"]["asks"]
    assert not s3["secr"] and s3["uksrs"]


def test_setting_a_target_covers_the_targets_requirement():
    done = run(sample_files(), [{"type": "target", "base_year": 2025, "cut": 0.42, "by_year": 2030}, {"type": "scope3"}])
    assert reqs(done)["targets"]["status"] == "covered"


def test_summary_counts_add_up(report):
    assert all(v["covered"] + v["partial"] + v["missing"] == v["asked"] for v in report["frameworks"]["summary"].values())
