"""AI text is checked, not trusted: every number it writes must come from the data, and every answer must cite it."""
import re

from agent.ask import _clean, ask, context
from agent.graph import numbers_ok
from conftest import sample_files


def test_numbers_in_the_data_are_accepted():
    assert numbers_ok("Costs £15,600 and pays back in 2.3 years", [15600, 2.3])
    assert numbers_ok("cuts 15% of emissions", [0.15]), "a share written as a percentage"


def test_a_number_not_in_the_data_is_rejected():
    assert not numbers_ok("Saves £99,999 a year", [15600, 2.3])


def test_every_number_in_the_board_brief_comes_from_the_data(report):
    r, p = report, report["scenario"]["portfolio"]
    allowed = set()
    for a in r["scenario"]["actions"]:
        allowed |= {a["capex"], a["annual_saving"], round(a["tonnes"]), a["npv"], a["payback_years"]}
    allowed |= {p["capex"], p["annual_saving"], round(p["tonnes"]), p["npv"], round(r["baseline"]["total_t"]), round(p["share_of_baseline"] * 100),
                r["assumptions"]["horizon_years"], len(p["ids"])}
    text = " ".join([r["brief"]["headline"], r["brief"]["summary"], *r["brief"]["points"], r["brief"]["decision"]])
    nums = {float(x.replace(",", "")) for x in re.findall(r"\d[\d,]*\.?\d*", text)}
    stray = [n for n in nums if not any(abs(n - float(a)) <= max(1, 0.02 * abs(float(a))) for a in allowed if a is not None)]
    assert not stray


def test_answers_cite_the_report(report):
    a = ask("Which site emits the most?", report, list(sample_files()))
    assert a["answer"] and all(x["refs"] for x in a["answer"])


def test_it_says_so_when_the_data_cant_answer(report):
    a = ask("What's the CEO's favourite colour?", report, list(sample_files()))
    assert not a["answer"] and a["gaps"]


def test_a_sentence_with_a_number_not_in_the_report_is_removed(report):
    fake = {"answer": [{"text": "Leeds emits 4,321,987 tCO2e.", "refs": ["ev:t:total"]}, {"text": "The plan is sensible.", "refs": ["ev:made-up"]},
                       {"text": f"The total is {report['baseline']['total_t']:,.0f} tCO2e.", "refs": ["ev:t:total"]}], "gaps": ""}
    c = _clean(fake, context(report, list(sample_files())), [])
    assert c["dropped"] == 2 and len(c["answer"]) == 1


def test_things_to_do_come_back_as_steps_with_owners(report):
    a = ask("What's estimated?", report, list(sample_files()))
    steps = [x for x in a["answer"] if x.get("kind") == "step"]
    assert a["answer"][0]["kind"] != "step", "the answer leads with what's true, then what to do"
    assert steps and all(x.get("owner") for x in steps)


def test_an_owner_the_report_doesnt_name_is_left_blank(report):
    fake = {"answer": [{"text": "Set a target.", "refs": ["fw:targets"], "kind": "step", "owner": "Chief Sustainability Wizard"},
                       {"text": "Confirm the scenario work.", "refs": ["fw:scenario"], "kind": "step", "owner": "Finance Director"}], "gaps": ""}
    c = _clean(fake, context(report, list(sample_files())), [])
    assert "owner" not in c["answer"][0] and c["answer"][1]["owner"] == "Finance Director"


def test_internal_reference_codes_never_reach_the_reader(report):
    c = _clean({"answer": [], "gaps": "It doesn't say who confirms pay (fw:governance, fw:carbon_price)."}, context(report, list(sample_files())), [])
    assert c["gaps"] == "It doesn't say who confirms pay."
