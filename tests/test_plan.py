"""The plan: within budget, worth the money, every figure editable, and every action ready to hand over."""
from agent.finance import simulate
from agent.graph import run
from conftest import sample_files


def test_the_plan_stays_within_budget(report):
    p = report["scenario"]["portfolio"]
    assert p["capex"] <= p["budget"]


def test_no_money_losing_action_is_picked(report):
    assert all(a["npv"] > 0 for a in report["scenario"]["actions"] if a["selected"])


def test_the_plan_beats_or_equals_a_greedy_pick(report):
    p = report["scenario"]["portfolio"]
    greedy, spent = 0, 0
    for a in sorted([a for a in report["scenario"]["actions"] if a["npv"] > 0], key=lambda a: a["npv"] / max(a["capex"], 1), reverse=True):
        if spent + a["capex"] <= p["budget"]:
            greedy, spent = greedy + a["npv"], spent + a["capex"]
    assert p["npv"] >= greedy


def test_tariff_tonnes_never_inflate_the_physical_cut(report):
    p = report["scenario"]["portfolio"]
    high = simulate(report["actions"], {**report["assumptions"], "carbon_price": 200}, report["baseline"]["total_t"])["portfolio"]
    assert high["tonnes"] <= p["tonnes"] + 60 and high["share_of_baseline"] < 0.5


def test_every_figure_behind_an_action_is_live_and_editable(report):
    missing = [(a["id"], e["what"]) for a in report["scenario"]["actions"] for e in a.get("evidence", []) if not isinstance(e.get("value"), (int, float))]
    assert not missing
    assert all(a.get("evidence") for a in report["scenario"]["actions"]), "every action shows where its numbers come from"


def test_no_note_asks_for_something_without_a_field_to_do_it_in(report):
    import re
    assert not [e["note"] for a in report["scenario"]["actions"] for e in a["evidence"] if re.search(r"\breplace with\b|\bcheck the\b", e["note"], re.I)]


def test_a_site_quote_replaces_the_estimated_cost():
    q = run(sample_files(), [{"type": "quote", "action": "led:Leeds Warehouse", "value": 60000}])
    led = next(a for a in q["scenario"]["actions"] if a["id"] == "led:Leeds Warehouse")
    assert led["capex"] == 60000 and any(e.get("quote") == 60000 for e in led["evidence"])


def test_a_figure_set_for_warehouses_changes_warehouses_only():
    t = run(sample_files(), [{"type": "set", "key": "led.lighting_share.Warehouse", "value": 0.4}])
    acts = {a["id"]: a for a in t["scenario"]["actions"]}
    assert acts["led:Leeds Warehouse"]["evidence"][1]["value"] == 0.4 and acts["led:Leeds Warehouse"]["evidence"][1]["basis"] == "yours"
    assert acts["led:Manchester Office"]["evidence"][1]["value"] == 0.2


def test_every_action_has_next_steps_with_owners(report):
    assert all(a.get("next_steps") and all(x["owner"] for x in a["next_steps"]) for a in report["actions"])


def test_every_uncertain_reading_has_a_drafted_request_to_the_right_person(report):
    needs_ask = [i for i in report["issues"] if i["level"] in ("estimated", "filled") or "too high" in i["text"]]
    assert needs_ask and all(i.get("ask", {}).get("text") for i in needs_ask)
    assert any(i["ask"]["to"] == "Facilities Manager" for i in needs_ask if i["level"] == "filled")
