"""Scenario maths: the financial and environmental return on each action, and the best portfolio."""
from __future__ import annotations

from typing import Dict, List


def simulate(actions: List[Dict], assumptions: Dict, baseline_t: float, include=(), exclude=()) -> Dict:
    """include/exclude: action ids the user has switched on or off by hand; the optimiser fills the rest."""
    ep, gp = assumptions["elec_price"], assumptions["gas_price"]
    cp, r = assumptions["carbon_price"], assumptions["discount_rate"]
    horizon, budget = int(assumptions["horizon_years"]), float(assumptions["budget"])
    rows = []
    for a in actions:
        years = min(horizon, a["life_years"])
        # Tariffs are judged on market-based tonnes; everything else on location-based (physical) tonnes.
        tonnes = a["t_market"] if a["type"] == "tariff" else a["t_location"]
        energy_saving = -(a["d_elec_kwh"] * ep + a["d_gas_kwh"] * gp) - a.get("premium", 0.0)
        benefit = energy_saving + tonnes * cp
        pv = sum(benefit / (1 + r) ** t for t in range(1, years + 1))
        npv = pv - a["capex"]
        payback = a["capex"] / benefit if benefit > 0 else None
        abatement = (a["capex"] - sum(energy_saving / (1 + r) ** t for t in range(1, years + 1))) / (tonnes * years) if tonnes > 0 else None
        rows.append({**a, "years": years, "tonnes": round(tonnes, 1), "annual_saving": round(energy_saving),
                     "annual_benefit": round(benefit), "npv": round(npv), "payback_years": round(payback, 1) if payback else None,
                     "cost_per_tonne": round(abatement) if abatement is not None else None})

    forced = [a for a in rows if a["id"] in include and a["id"] not in exclude]
    free = [a for a in rows if a["id"] not in include and a["id"] not in exclude]
    chosen = [a["id"] for a in forced] + best_portfolio(free, budget - sum(a["capex"] for a in forced))
    for a in rows:
        a["selected"] = a["id"] in chosen
        a["pinned"] = "on" if a["id"] in include else "off" if a["id"] in exclude else None
    sel = [a for a in rows if a["selected"]]
    physical = sum(a["tonnes"] for a in sel if a["type"] != "tariff")
    market = sum(a["tonnes"] for a in sel if a["type"] == "tariff")
    return {
        "actions": rows,
        "portfolio": {
            "ids": chosen,
            "capex": round(sum(a["capex"] for a in sel)),
            "annual_saving": round(sum(a["annual_saving"] for a in sel)),
            "npv": round(sum(a["npv"] for a in sel)),
            "tonnes": round(physical, 1),            # real (location-based) reductions
            "market_tonnes": round(market, 1),       # from green tariffs: reporting only
            "share_of_baseline": round(physical / baseline_t, 3) if baseline_t else 0,
            "budget": round(budget),
        },
    }


def best_portfolio(rows: List[Dict], budget: float) -> List[str]:
    """Highest total NPV within the budget; only positive-NPV actions qualify.
    With a handful of candidates, trying every combination is instant and, unlike a greedy pick, always optimal."""
    cands = [a for a in rows if a["npv"] > 0]
    if len(cands) > 18:  # keep it fast if someone loads a big estate
        cands = sorted(cands, key=lambda a: a["npv"], reverse=True)[:18]
    best, best_npv = [], 0.0
    for mask in range(1 << len(cands)):
        pick = [cands[i] for i in range(len(cands)) if mask >> i & 1]
        if sum(a["capex"] for a in pick) <= budget:
            npv = sum(a["npv"] for a in pick)
            if npv > best_npv:
                best, best_npv = pick, npv
    return [a["id"] for a in best]
