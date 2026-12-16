"""The Return on Action agent, as a LangGraph pipeline:

    ingest → footprint → recommend → simulate → brief → disclose → uncover

Each node writes what it did to `trace`, and every number it produces to `evidence`,
so any figure in the UI can be traced back to a file, a row and a formula.
AI is used where judgement or messy text is involved; everything else is deterministic.
"""
from __future__ import annotations

import copy
import uuid
from concurrent.futures import ThreadPoolExecutor
import json
import hashlib
import re
from typing import Any, Dict, List, TypedDict

from langgraph.graph import END, START, StateGraph

from . import llm
from .clean import MONTH_NAMES, _expand, canonical_site, classify, clean_bills, extract_readings_offline, read_csv, unit_prices
from .finance import simulate
from .reference import NEXT_STEPS, ACTIONS, DEFAULT_ASSUMPTIONS, FACTORS


class State(TypedDict, total=False):
    files: Dict[str, str]
    feedback: List[Dict[str, Any]]
    assumptions: Dict[str, Any]
    sites: List[Dict[str, Any]]
    records: List[Dict[str, Any]]
    issues: List[Dict[str, Any]]
    baseline: Dict[str, Any]
    library: Dict[str, Any]
    actions: List[Dict[str, Any]]
    scenario: Dict[str, Any]
    brief: Dict[str, Any]
    evidence: Dict[str, Any]
    trace: List[Dict[str, Any]]
    learned: List[str]
    disclosure: Dict[str, Any]
    found: List[Dict[str, Any]]
    frameworks: Dict[str, Any]
    activities: List[Dict[str, Any]]
    spend: Dict[str, Any]
    wider: Dict[str, Any]
    known: List[Dict[str, Any]]
    docs_key: str


def _ev(state: State, id: str, label: str, value, unit: str, formula: str = "", inputs=None, sources=None, confidence=1.0):
    state["evidence"][id] = {"id": id, "label": label, "value": value, "unit": unit, "formula": formula,
                             "inputs": inputs or [], "sources": sources or [], "confidence": confidence}
    return id


def _trace(state: State, node: str, summary: str, mode: str):
    state["trace"].append({"node": node, "summary": summary, "mode": mode})


# 1. Ingest: read the sites, clean the bills, and pull readings out of free text.
class MissingInput(ValueError):
    """The upload is missing something the agent cannot work without."""


def _num(v) -> float:
    m = re.search(r"\d+(?:\.\d+)?(?:e\d+)?", str(v or "").replace(",", ""))
    return float(m.group()) if m else 0.0


def _area(v) -> float:
    """Floor area in m²; anything impossible counts as unknown rather than skewing every figure."""
    a = 0.0 if str(v or "").strip().startswith("-") else _num(v)
    return a if a <= 2_000_000 else 0.0


# Typical annual use per m² when a site has no bills: CIBSE TM46 (2008) energy benchmarks.
BENCHMARKS = {"Office": {"electricity": 95, "gas": 120}, "Warehouse": {"electricity": 35, "gas": 160}}
BENCH_SRC = "CIBSE TM46 (2008) typical energy benchmarks"


def _site_type(raw: str) -> str:
    return "Warehouse" if re.search(r"ware|depot|storage|distribution|logistic|industrial|w/h", raw or "", re.I) else "Office"


def _sites_from_bills(bill_files) -> List[str]:
    """No sites list: take the site names from the bills, merging spellings of the same site."""
    groups: Dict[str, List[str]] = {}
    for text in bill_files.values():
        for r in read_csv(text):
            raw = " ".join((r.get("Site") or "").split())
            if raw:
                match = canonical_site(raw, list(groups))[0]
                groups.setdefault(match or raw, []).append(raw)
    # Name each site by its most common spelling, preferring one that isn't all capitals.
    return [max(set(v), key=lambda n: (not n.isupper(), _expand(n) == " ".join(n.lower().split()), v.count(n))) for v in groups.values()]


def ingest(state: State) -> State:
    site_files, bill_files, note_files, unknown = classify(state["files"])
    if not site_files and not bill_files:
        found = ", ".join(state["files"]) or "nothing"
        raise MissingInput(f"I couldn't find any sites or energy use in {found}. Add either a list of your sites "
                           "(name and floor area is enough) or a bill export (site, month, and kWh or cost). "
                           "Notes and emails are read alongside those.")
    issues: List[Dict[str, Any]] = []
    sites = [{"name": " ".join(r["Site"].split()), "type": _site_type(r.get("Type") or r["Site"]), "area": _area(r.get("Floor area (m2)")),
              "heating": r.get("Heating", ""), "lighting": r.get("Lighting", ""), "tenure": r.get("Tenure", ""),
              "roof": _num(r.get("Usable roof (m2)")), "notes": r.get("Notes", ""),
              "annual": {"electricity": _num(r.get("Annual electricity (kWh)")), "gas": _num(r.get("Annual gas (kWh)"))},
              "row": {"file": f, "row": n, "raw": ", ".join(v for v in r.values() if v)}}
             for f, text in site_files for n, r in enumerate(read_csv(text), start=2) if r.get("Site", "").strip()]
    seen_names = set()
    sites = [x for x in sites if not (x["name"].lower() in seen_names or seen_names.add(x["name"].lower()))]
    if not sites:
        sites = [{"name": n, "type": _site_type(n), "area": 0.0, "heating": "", "lighting": "", "tenure": "", "roof": 0.0,
                  "notes": "", "annual": {}, "row": None} for n in _sites_from_bills(bill_files)]
        issues.append({"level": "missing", "source": {"file": next(iter(bill_files))},
                       "text": f"No sites list, so I took {len(sites)} site{'s' if len(sites) != 1 else ''} from the bills. "
                               "Add a sites list with floor area, heating, lighting and whether you own each site to get "
                               "lighting, heating and solar actions."})
    # The company model: what earlier reports already established about a site fills what this upload leaves out.
    prior = {(k.get("name") or "").lower(): k for k in state.get("known") or []}
    for x in sites:
        k = prior.get(x["name"].lower()) or prior.get((canonical_site(x["name"], list(prior))[0] or "").lower())
        if not k:
            continue
        filled = [f for f, key in (("floor area", "area"), ("heating", "heating"), ("lighting", "lighting"), ("tenure", "tenure")) if not x.get(key) and k.get(key)]
        for f, key in (("floor area", "area"), ("heating", "heating"), ("lighting", "lighting"), ("tenure", "tenure")):
            if not x.get(key) and k.get(key):
                x[key] = float(k[key]) if key == "area" else k[key]
        if not x.get("type") or x["type"] == _site_type(x["name"]) and k.get("type"):
            x["type"] = k.get("type") or x["type"]
        if filled:
            x["row"] = x.get("row") or {"file": f"Company model: {k.get('from') or 'an earlier report'}"}
            issues.append({"level": "info", "source": {"file": f"Company model: {k.get('from') or 'an earlier report'}"},
                           "text": f"{x['name']}: {', '.join(filled)} taken from the company model ({k.get('from') or 'an earlier report'}), as this upload has no sites list for it"})
    # Bills for a site that isn't on the sites list: add the site rather than drop its bills.
    known = [s["name"] for s in sites]
    for n in _sites_from_bills(bill_files):
        if not canonical_site(n, known)[0]:
            sites.append({"name": n, "type": _site_type(n), "area": 0.0, "heating": "", "lighting": "", "tenure": "", "roof": 0.0,
                          "notes": "", "annual": {}, "row": None})
            known.append(n)
            if site_files:
                issues.append({"level": "missing", "source": {"file": next(iter(bill_files))},
                               "text": f"{n}: in the bills but not on the sites list, so it was added. Add its floor area, heating and lighting to the sites list."})
    names = [s["name"] for s in sites]
    defaults = {**DEFAULT_ASSUMPTIONS, **(state.get("assumptions") or {})}
    records, more = clean_bills(bill_files, names, fallback_prices={"electricity": defaults["elec_price"], "gas": defaults["gas_price"]})
    issues += more

    # The same month in two files (a monthly export and a quarterly PDF, say): keep one, and say which.
    def _rank(r):  # a monthly figure beats one split from a longer bill; a figure from a bill beats an estimate
        return (r["confidence"], "of a" not in (r.get("note") or ""))
    best: Dict[Any, Dict[str, Any]] = {}
    for r in records:
        k = (r["site"], r["year"], r["month"], r["fuel"])
        if k not in best or _rank(r) > _rank(best[k]):
            best[k] = r
    for r in records:
        k = (r["site"], r["year"], r["month"], r["fuel"])
        if best[k] is not r and r["source"]["file"] != best[k]["source"]["file"]:
            keep = best[k]
            issues.append({"level": "fixed", "source": r["source"],
                           "text": f"{r['site']}, {MONTH_NAMES[r['month']-1]} {r['fuel']}: in two files ({keep['source']['file']} "
                                   f"{(keep['kwh'] or 0):,.0f} kWh, {r['source']['file']} {(r['kwh'] or 0):,.0f} kWh); used {keep['source']['file']}"})
    records = [r for r in records if best[(r["site"], r["year"], r["month"], r["fuel"])] is r]
    for f in unknown:
        issues.append({"level": "error", "text": f"{f}: not a sites list or a bill export I recognise, skipped", "source": {"file": f}})

    if not records and not sites:
        raise MissingInput("I found site names but no energy use and no floor areas, so there is nothing to build a footprint from. "
                           "Add a bill export, or floor areas for your sites.")
    # Sites with no bills: use an annual figure from the sites list, or else a benchmark for the floor area.
    years = [r["year"] for r in records]
    year = max(set(years), key=years.count) if years else 2025
    for s in sites:
        if any(r["site"] == s["name"] for r in records):
            continue
        no_gas = re.search(r"heat pump|electric", s["heating"], re.I)
        for fuel in ("electricity", "gas"):
            stated = (s.get("annual") or {}).get(fuel) or 0
            if stated:
                annual, conf, src = stated, 0.8, s["row"]
                how = f"Annual {fuel} from the sites list: {stated:,.0f} kWh, spread evenly over 12 months"
                why = "given as a yearly total in the sites list, not from bills"
            elif s["area"] and not (fuel == "gas" and no_gas):
                kpm = BENCHMARKS[s["type"]][fuel]
                annual, conf, src = kpm * s["area"], 0.4, {"file": BENCH_SRC, "raw": f"{s['type']}: {kpm} kWh/m² a year {fuel}"}
                how = f"No bills: {s['type'].lower()} benchmark {kpm} kWh/m² × {s['area']:,.0f} m² = {annual:,.0f} kWh/yr, spread evenly over 12 months"
                why = f"estimated from a typical {s['type'].lower()} of this size ({kpm} kWh/m²), not from bills"
            else:
                continue
            for m in range(1, 13):
                records.append({"site": s["name"], "year": year, "month": m, "fuel": fuel, "kwh": annual / 12, "cost": None,
                                "confidence": conf, "source": src, "note": "", "steps": [how], "benchmark": True})
            issues.append({"level": "estimated", "source": src, "key": {"site": s["name"], "month": 0, "fuel": fuel}, "kwh": round(annual),
                           "text": f"{s['name']}, {fuel}: {annual:,.0f} kWh a year, {why}",
                           "ask": {"to": "Energy supplier or bill payer",
                                   "text": f"Hi, could you send the last 12 months of {fuel} bills for {s['name']}, or a usage export from the supplier's portal? "
                                           f"We have estimated about {annual:,.0f} kWh a year for now and need the real figure for our emissions report. Thanks."}})
        if not any(r["site"] == s["name"] for r in records):
            issues.append({"level": "missing", "source": s["row"] or {"file": "sites"},
                           "text": f"{s['name']}: no bills and no floor area, so its energy can't be estimated. Add its bills, or its floor area."})
        if s["row"] and not s["area"]:
            issues.append({"level": "missing", "source": s["row"], "text": f"{s['name']}: no floor area, so lighting, heating and controls can't be sized. Add it to the sites list."})

    mode = "rules"
    for fname, text in note_files.items():
        found = None
        if llm.enabled():
            out = llm.json_call(
                "You extract monthly energy meter readings from emails. Reply as JSON: "
                '{"readings":[{"site":one of the known sites,"month":1-12,"fuel":"gas"|"electricity","kwh":number,'
                '"confidence":0-1 (lower if the writer hedges, e.g. "about", "rough"),"quote":"exact words used"}]}. '
                "Only include readings stated as numbers. Known sites: " + ", ".join(names),
                text)
            if out and isinstance(out.get("readings"), list):
                found, mode = out["readings"], "ai"
                for r in found:
                    q = str(r.get("quote", ""))
                    line = next((i for i, l in enumerate(text.splitlines(), 1) if q[:25] and q[:25] in l), 0)
                    r["source"] = {"file": fname, "row": line, "raw": q}
        if found is None:
            found = extract_readings_offline(text, names, fname)
        have = {(r["site"], r["month"], r["fuel"]) for r in records}
        for r in found:
            key = (r.get("site"), int(r.get("month", 0)), r.get("fuel"))
            if key[0] not in names or key in have:
                continue
            conf = float(r.get("confidence", 0.7))
            records.append({"site": key[0], "year": 2025, "month": key[1], "fuel": key[2], "kwh": float(r["kwh"]),
                            "cost": None, "confidence": conf, "source": r["source"], "note": "",
                            "steps": [f"Read from email: “{r.get('quote', '')}”"]})
            sender = next((l.split(":", 1)[1].strip() for l in text.splitlines() if l.lower().startswith("from:")), "") or f"Facilities, {key[0]}"
            issues.append({"level": "filled", "source": r["source"], "key": {"site": key[0], "month": key[1], "fuel": key[2]}, "kwh": round(float(r["kwh"])),
                           "text": f"{key[0]}, {MONTH_NAMES[key[1]-1]} {key[2]}: missing from the bills, filled from {fname}"
                                   + (" (writer said the reading is rough)" if conf < 0.7 else ""),
                           "ask": {"to": sender,
                                   "text": f"Hi, thanks for the {MONTH_NAMES[key[1]-1]} {key[2]} figure for {key[0]} ({float(r['kwh']):,.0f} kWh). "
                                           + ("You mentioned it was rough. Could you confirm it from the meter or the supplier's bill? "
                                              if conf < 0.7 else "Could you send the supplier's bill for that month so we have it on file? ")
                                           + "It goes into our emissions report. Thanks."}})

    if not records:
        bad = [i["text"] for i in issues if i["level"] == "error"][:3]
        raise MissingInput("None of the files gave any energy use, and no site has a floor area to estimate from"
                           + (": " + "; ".join(bad) if bad else "") + ". Add a bill export, or floor areas for your sites.")
    # Readings a person has confirmed or corrected (from the disclosure checklist) override what was inferred.
    for fb in state.get("feedback") or []:
        if fb.get("type") != "reading":
            continue
        k, who = fb.get("key") or {}, fb.get("by") or "you"
        why = f": {fb['reason']}" if fb.get("reason") else ""
        for r in records:
            if k.get("month") == 0 and r.get("benchmark") and (r["site"], r["fuel"]) == (k.get("site"), k.get("fuel")):
                if fb.get("kwh") is not None:
                    r["kwh"] = float(fb["kwh"]) / 12
                    r["steps"].append(f"Year set to {float(fb['kwh']):,.0f} kWh by {who}{why}")
                else:
                    r["steps"].append(f"Estimate accepted by {who}{why}")
                r["confidence"] = 1.0 if fb.get("kwh") is not None else 0.8
            elif (r["site"], r["month"], r["fuel"]) == (k.get("site"), k.get("month"), k.get("fuel")):
                if fb.get("kwh") is not None:
                    r["kwh"] = float(fb["kwh"])
                    r["steps"].append(f"Set to {r['kwh']:,.0f} kWh by {who}{why}")
                else:
                    r["steps"].append(f"Confirmed by {who}{why}")
                r["confidence"] = 1.0
        for i in issues:
            if i.get("key") == k:
                i["resolved"] = {"how": "corrected" if fb.get("kwh") is not None else "confirmed", "by": who,
                                 "kwh": fb.get("kwh")}

    state.update(sites=sites, records=records, issues=issues)
    fixed = sum(1 for i in issues if i["level"] in ("fixed", "estimated", "filled"))
    _trace(state, "ingest", f"Read {len(records)} monthly readings for {len(sites)} sites; fixed or filled {fixed} problems.", mode)
    return state


# 2. Footprint: annual energy and emissions per site, each figure linked to its readings.
def footprint(state: State) -> State:
    for fuel, f in FACTORS.items():
        _ev(state, f"factor:{fuel}", f"Emission factor, {fuel}", f["kg_per_kwh"], "kgCO2e/kWh", f["scope"], sources=[{"file": f["source"]}])
    for i, r in enumerate(state["records"]):
        _ev(state, f"rec:{i}", f"{r['site']}, {MONTH_NAMES[r['month']-1]} {r['year']} {r['fuel']}", round(r["kwh"]), "kWh",
            " · ".join(r["steps"]), sources=[r["source"]], confidence=r["confidence"])

    base, total = {}, 0.0
    for s in state["sites"]:
        base[s["name"]] = {}
        for fuel in FACTORS:
            recs = sorted([(i, r) for i, r in enumerate(state["records"]) if r["site"] == s["name"] and r["fuel"] == fuel],
                          key=lambda x: (x[1]["year"], x[1]["month"]))
            months = len({r["month"] for _, r in recs})
            kwh = sum(r["kwh"] for _, r in recs) * (12 / months if months else 0)
            conf = min([r["confidence"] for _, r in recs] or [1.0])
            if 0 < months < 6:
                conf = min(conf, 0.6)
                state["issues"].append({"level": "estimated", "source": recs[0][1]["source"],
                    "text": f"{s['name']}, {fuel}: only {months} month{'s' if months != 1 else ''} of bills, scaled up to a year ({sum(r['kwh'] for _, r in recs) * 12 / months:,.0f} kWh). "
                            + ("Heating use changes a lot by season, so" if fuel == "gas" else "So") + " treat it as rough until you add the other months.",
                    "ask": {"to": "Energy supplier or bill payer",
                            "text": f"Hi, could you send the last 12 months of {fuel} bills for {s['name']}? We only have {months} so far, and need the full year for our emissions report. Thanks."}})
            kid = _ev(state, f"kwh:{s['name']}:{fuel}", f"{s['name']} annual {fuel}", round(kwh), "kWh",
                      f"Sum of {months} monthly readings" + ("" if months == 12 else f" × 12/{months} (annualised)"),
                      inputs=[f"rec:{i}" for i, _ in recs], confidence=conf)
            t = kwh * FACTORS[fuel]["kg_per_kwh"] / 1000
            tid = _ev(state, f"t:{s['name']}:{fuel}", f"{s['name']} {fuel} emissions", round(t, 1), "tCO2e",
                      "kWh × emission factor ÷ 1000", inputs=[kid, f"factor:{fuel}"], confidence=conf)
            monthly = [0.0] * 12
            for _, r in recs:
                monthly[r["month"] - 1] += r["kwh"]
            base[s["name"]][fuel] = {"monthly": [round(x) for x in monthly],
                                     "low": [r["month"] for _, r in recs if r["confidence"] < 0.8], "kwh": kwh, "t": t, "ev_kwh": kid, "ev_t": tid, "months": months, "confidence": conf}
            total += t
    # Beyond electricity and gas: other fuels, vehicles, refrigerants (Scope 1) and water, waste, travel (Scope 3),
    # each row with its DESNZ 2025 factor (sheet and row). Scope 1 joins the total; Scope 3 is reported beside it.
    from .activity import activities
    acts = activities(state["files"], [x["name"] for x in state["sites"]])
    # What the company buys: Scope 3 purchased goods and services from the ledger, by supplier (see wider.py).
    from .wider import spend as _spend
    sp = _spend(state["files"], sorted({a["cat"] for a in acts}), state.get("feedback"))
    acts = acts + sp["lines"]
    state["spend"] = sp
    state["activities"] = acts
    # A table that was skipped by the energy reader but counted here: say what it was counted as, not "skipped".
    for f in {a["source"]["file"] for a in acts}:
        mine = [a for a in acts if a["source"]["file"] == f]
        what = ", ".join(sorted({a["cat"].lower() for a in mine}))
        for i in state["issues"]:
            if i.get("source", {}).get("file") == f and "not a sites list or a bill export" in i["text"]:
                i.update(level="info", text=f"{f}: {len(mine)} row{'s' if len(mine) != 1 else ''} of {what}, counted with DESNZ 2025 factors (see Beyond electricity and gas)")
            m = re.match(rf"{re.escape(f)}: rows for (.+?) left out of the energy figures", i["text"])
            if i.get("source", {}).get("file") == f and m:
                same = [a for a in mine if m.group(1).lower() in a["source"]["raw"].lower()]
                if same:
                    sc = same[0]["scope"]
                    i.update(level="info", text=f"{f}: rows for {m.group(1)} kept out of the energy figures and counted as Scope {sc} instead"
                                                + (" (not energy, so not in the SECR kWh)" if not any(a["kwh"] for a in same) else "")
                                                + ", with DESNZ 2025 factors")
    from .wider import kinds as _kinds
    said = {"ledger": "a purchase ledger: spend by supplier, counted as Scope 3 purchased goods and services with Defra's spend-based multipliers (see Suppliers)",
            "people": "an HR export: headcount, FTE, gender and leavers, for the workforce figures CSRD asks for",
            "incidents": "an incident log: lost-time injuries, days lost and near misses",
            "interval": "half-hourly electricity readings: used to see what runs out of hours (see Also found)"}
    for f, k in _kinds(state["files"]).items():
        for i in state["issues"]:
            if i.get("source", {}).get("file") == f and ("not a sites list or a bill export" in i["text"] or "counted with DESNZ" in i["text"]):
                i.update(level="info", text=f"{f}: read as {said[k]}")
    cats: Dict[str, Dict[str, Any]] = {}
    for i, a in enumerate(acts):
        a["ev"] = _ev(state, f"o:{i}", f"{a['label']}, £{a['qty']:,.0f}" if a["unit"] == "£" else f"{a['site'] or a['source']['file']}: {a['label']}, {a['qty']:,g} {a['unit']}",
                      round(a["kg"] / 1000, 3), "tCO2e",
                      a.get("formula") or f"{a['qty']:,g} {a['unit']} × {a['factor']:g} kgCO2e per {a['unit'].rstrip('s') if a['unit'] != 'miles' else 'mile'} ÷ 1000",
                      sources=[a["source"], {"file": a["factor_src"]}], confidence=0.5 if a.get("basis") == "spend" else 0.9 if a.get("basis") == "supplier" else 1.0)
        c = cats.setdefault(a["cat"], {"t": 0.0, "scope": a["scope"], "ids": [], "kwh": 0.0, "sites": [], "files": []})
        c["t"] += a["kg"] / 1000
        c["kwh"] += a["kwh"]
        c["ids"].append(a["ev"])
        for k, v in (("sites", a["site"]), ("files", a["source"]["file"])):
            if v and v not in c[k]:
                c[k].append(v)
    for cat, c in cats.items():
        c["ev"] = _ev(state, f"t:other:{cat}", f"{cat} (Scope {c['scope']})", round(c["t"], 1), "tCO2e", f"Sum of {len(c['ids'])} rows", inputs=c["ids"])
    s1o = sum(c["t"] for c in cats.values() if c["scope"] == 1)
    s3 = sum(c["t"] for c in cats.values() if c["scope"] == 3)
    okwh = sum(c["kwh"] for c in cats.values())
    if s1o:
        _ev(state, "t:scope1:other", "Scope 1 beyond gas: other fuels, vehicles, refrigerants", round(s1o, 1), "tCO2e", "Sum of the categories",
            inputs=[c["ev"] for c in cats.values() if c["scope"] == 1])
    if s3:
        _ev(state, "t:scope3", "Scope 3 calculated from your files", round(s3, 1), "tCO2e", "Sum of the categories",
            inputs=[c["ev"] for c in cats.values() if c["scope"] == 3])
    if okwh:
        _ev(state, "kwh:other", "Energy from other fuels and vehicle fuel", round(okwh), "kWh", "Litres × DESNZ kgCO2e per litre ÷ kgCO2e per kWh (gross CV), per row",
            inputs=[a["ev"] for a in acts if a["kwh"]])
    total += s1o
    _ev(state, "t:total", "Total emissions (Scope 1 + 2)", round(total, 1), "tCO2e", "Sum of all sites and fuels" + (", plus other Scope 1 sources" if s1o else ""),
        inputs=[f"t:{s}:{f}" for s in base for f in FACTORS] + (["t:scope1:other"] if s1o else []))
    prices = unit_prices(state["records"])
    _ev(state, "price:electricity", "Electricity unit price (median of bills)", prices["electricity"], "£/kWh", "Median of cost ÷ kWh across bills")
    _ev(state, "price:gas", "Gas unit price (median of bills)", prices["gas"], "£/kWh", "Median of cost ÷ kWh across bills")
    # People and safety (CSRD ESRS S1), and when electricity is used (half-hourly data): see wider.py.
    from .wider import interval as _interval, workforce as _workforce
    names = [x["name"] for x in state["sites"]]
    years = [r["year"] for r in state["records"]]
    wf = _workforce(state["files"], names, max(set(years), key=years.count) if years else None)
    if wf:
        _ev(state, "people:headcount", f"Employees on 31 December {wf['year']}", wf["headcount"], "people", wf["method"], sources=[{"file": f} for f in wf["files"]])
        if wf["fte"]:
            _ev(state, "people:fte", f"Full-time equivalents on 31 December {wf['year']}", wf["fte"], "FTE", "Sum of FTE of everyone employed on that date",
                sources=[{"file": f} for f in wf["files"]])
            _ev(state, "int:fte", "Emissions per full-time employee", round(total / wf["fte"], 2), "tCO2e/FTE", "Total Scope 1 + 2 ÷ FTE",
                inputs=["t:total", "people:fte"])
    meters = _interval(state["files"], names, prices["electricity"], FACTORS["electricity"]["kg_per_kwh"])
    for i, m in enumerate(meters):
        m["ev"] = _ev(state, f"ooh:{i}", f"{m['site'] or m['file']}: electricity that looks avoidable out of hours", m["avoidable_kwh"], "kWh a year", m["method"],
                      inputs=["price:electricity", "factor:electricity"], sources=[{"file": m["file"]}], confidence=0.7)
    state["wider"] = {"spend": {k: v for k, v in sp.items() if k != "lines"}, "workforce": wf, "meters": meters}
    state["baseline"] = {"sites": base, "total_t": total, "prices": prices,
                         "other": {"cats": {k: {x: v for x, v in c.items() if x != "ids"} for k, c in cats.items()}, "scope1_t": s1o, "scope3_t": s3, "kwh": okwh}}
    _trace(state, "footprint", f"Baseline: {total:,.0f} tCO2e a year across {len(base)} sites"
           + (f", including {s1o:,.1f} t of other Scope 1" if s1o else "") + (f"; {s3:,.1f} t of Scope 3 from your files, reported separately" if s3 else "") + ".", "rules")
    return state


# 3. Recommend: candidate actions from the site facts, shaped by what the user taught it before.
def recommend(state: State) -> State:
    lib = copy.deepcopy(ACTIONS)
    learned, rejected, yours, quotes = [], set(), {}, {}
    for fb in state.get("feedback") or []:
        if fb.get("type") == "set":
            group, path = fb["key"].split(".", 1)
            if group not in lib:
                continue
            _put(lib[group], path, float(fb["value"]))
            yours[(group, path)] = fb.get("reason") or ""
            learned.append(f"Using {fb.get('label') or lib[group]['name'] + ' ' + path} = {fb['value']}" + (f" ({fb['reason']})" if fb.get("reason") else ""))
        elif fb.get("type") == "quote":
            quotes[fb["action"]] = (float(fb["value"]), fb.get("reason") or "")
            learned.append(f"Quote for {fb.get('label', fb['action'])}: £{float(fb['value']):,.0f}" + (f" ({fb['reason']})" if fb.get("reason") else ""))
        elif fb.get("type") == "reject":
            rejected.add(fb["action"])
            learned.append(f"Not proposing “{fb.get('label', fb['action'])}”" + (f": {fb['reason']}" if fb.get("reason") else ""))

    actions = []

    def add(type_, site, d_elec, d_gas, capex, note, ev_inputs, premium=0.0):
        id_ = f"{type_}:{site['name']}"
        if id_ in rejected:
            return
        a = lib[type_]
        quote = quotes.get(id_)
        if quote:
            capex = quote[0]
        evidence = _evidence(type_, a, site, yours, quote)
        t_loc = -(d_elec * FACTORS["electricity"]["kg_per_kwh"] + d_gas * FACTORS["gas"]["kg_per_kwh"]) / 1000
        t_mkt = t_loc
        if type_ == "tariff":
            # A tariff changes no physical energy use, but takes market-based Scope 2 to zero.
            t_loc, t_mkt = 0.0, state["baseline"]["sites"][site["name"]]["electricity"]["t"]
        _ev(state, f"act:{id_}", f"{a['name']} at {site['name']}", round(t_loc if type_ != "tariff" else t_mkt, 1), "tCO2e/yr",
            note, inputs=ev_inputs, sources=[{"file": a["source"]}])
        actions.append({"id": id_, "type": type_, "name": a["name"], "site": site["name"], "capex": round(capex),
                        "life_years": a["life_years"], "d_elec_kwh": d_elec, "d_gas_kwh": d_gas, "premium": premium,
                        "t_location": t_loc, "t_market": t_mkt, "assumption": a["source"], "evidence": evidence, "quoted": bool(quote), "ev": f"act:{id_}",
                        "next_steps": [{"step": st, "owner": ow} for st, ow in NEXT_STEPS.get(type_, [])]})

    for s in state["sites"]:
        b = state["baseline"]["sites"][s["name"]]
        e, g = b["electricity"]["kwh"], b["gas"]["kwh"]
        owned = s["tenure"].lower().startswith("owned")
        if "fluorescent" in s["lighting"].lower() and s["area"]:
            a = lib["led"]
            saved = e * a["lighting_share"][s["type"]] * a["saving"]
            add("led", s, -saved, 0, s["area"] * a["capex_per_m2"][s["type"]],
                f"{e:,.0f} kWh × {a['lighting_share'][s['type']]:.0%} lighting × {a['saving']:.0%} saving = {saved:,.0f} kWh/yr", [b["electricity"]["ev_kwh"]])
        if "boiler" in s["heating"].lower() and owned and s["area"]:
            a = lib["heat_pump"]
            heat = g * a["boiler_efficiency"]
            new_e = heat / a["scop"]
            add("heat_pump", s, new_e, -g, s["area"] * a["capex_per_m2"],
                f"Removes {g:,.0f} kWh gas; heat {heat:,.0f} kWh ÷ SCOP {a['scop']} adds {new_e:,.0f} kWh electricity",
                [b["gas"]["ev_kwh"]])
        if "warm-air" in s["heating"].lower() and s["area"]:
            a = lib["destrat"]
            add("destrat", s, 0, -g * a["gas_saving"], s["area"] * a["capex_per_m2"],
                f"{g:,.0f} kWh gas × {a['gas_saving']:.0%} = {g * a['gas_saving']:,.0f} kWh/yr", [b["gas"]["ev_kwh"]])
        if s["tenure"] and not owned and s["area"]:
            a = lib["controls"]
            add("controls", s, -e * a["elec_saving"], -g * a["gas_saving"], s["area"] * a["capex_per_m2"],
                f"{a['gas_saving']:.0%} of {g:,.0f} kWh gas and {a['elec_saving']:.0%} of {e:,.0f} kWh electricity",
                [b["gas"]["ev_kwh"], b["electricity"]["ev_kwh"]])
        if owned and s["roof"] > 0:
            a = lib["solar"]
            # Size the array to the roof, or to 70% of demand if that is smaller (no point exporting most of it).
            kwp = min(s["roof"] * a["kwp_per_m2"], e * a["max_share_of_demand"] / a["yield_kwh_per_kwp"])
            gen = kwp * a["yield_kwh_per_kwp"]
            add("solar", s, -gen, 0, kwp * a["capex_per_kwp"],
                f"{kwp:,.0f} kWp (roof allows {s['roof'] * a['kwp_per_m2']:,.0f}; sized to ≤{a['max_share_of_demand']:.0%} of demand) × {a['yield_kwh_per_kwp']:.0f} kWh/kWp = {gen:,.0f} kWh/yr",
                [b["electricity"]["ev_kwh"]])
        if not e:
            continue
        a = lib["tariff"]
        add("tariff", s, 0, 0, 0, f"{e:,.0f} kWh switched to a green tariff: reported emissions near zero, costs +{a['premium_per_kwh']*100:.1f}p/kWh",
            [b["electricity"]["ev_t"]], premium=e * a["premium_per_kwh"])

    # AI adds the judgement a spreadsheet can't: why each action fits this site, and what could go wrong.
    mode = "rules"
    notes = None
    if llm.enabled():
        notes = llm.json_call(
            "You are a pragmatic sustainability engineer. For each proposed action, write one short sentence on why it "
            "fits this specific site and one short sentence on the main risk or dependency. Use only the facts given and "
            "write no number that is not in them. Risks are real-world steps (surveys, approvals, people), never "
            "instructions about this software. "
            'Reply as JSON: {"notes":{"<action id>":{"why":"...","risk":"..."}}}',
            json.dumps({"sites": state["sites"], "actions": [{k: a[k] for k in ("id", "name", "site", "capex")} for a in actions]}))
        if notes and isinstance(notes.get("notes"), dict):
            mode = "ai"
    for a in actions:
        n = (notes or {}).get("notes", {}).get(a["id"]) if notes else None
        allowed = _site_numbers(_site(state, a["site"])) + [a["capex"]]
        why, risk = (n or {}).get("why"), (n or {}).get("risk")
        a["why"] = why if why and numbers_ok(why, allowed) else _why(a, state)
        a["risk"] = risk if risk and numbers_ok(risk, allowed) else _risk(a, state)

    state.update(actions=actions, learned=learned, library=lib)
    _trace(state, "recommend", f"Proposed {len(actions)} actions across {len(state['sites'])} sites" +
           (f"; applied {len(learned)} thing{'s' if len(learned) != 1 else ''} you taught it" if learned else "") + ".", mode)
    return state


def _get(d, path):
    for k in path.split("."):
        d = d[k]
    return d


def _put(d, path, value):
    keys = path.split(".")
    for k in keys[:-1]:
        d = d[k]
    d[keys[-1]] = value


def _evidence(type_, a, site, yours, quote):
    """The figures behind one action at one site, with today's values and who set them."""
    out = []
    for e in a.get("evidence", []):
        path = e["param"].replace("{type}", site["type"])
        row = {**e, "param": path, "value": _get(a, path)}
        if (type_, path) in yours:
            row.update(basis="yours", note="Set by you" + (f": {yours[(type_, path)]}" if yours[(type_, path)] else "") + ". Applies to every report.", source="", url="")
        if path.startswith("capex"):
            row["quote"] = quote[0] if quote else None
            if quote:
                row.update(basis="yours", note="Your quote for this site" + (f": {quote[1]}" if quote[1] else "") + ".", source="", url="")
        out.append(row)
    return out


# AI text is checked, not trusted: any number it writes must already be in the facts it was given.
_NUM = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?")


def numbers_ok(text: str, allowed) -> bool:
    vals = [abs(float(v)) for v in allowed if isinstance(v, (int, float))]
    for m in _NUM.findall(text or ""):
        n = float(m.replace(",", ""))
        if n <= 10 and n == int(n):
            continue  # small counts and list numbers ("3 actions", "2 sites") are fine
        if not any(abs(n - v) <= max(1, 0.02 * v) or abs(n - v * 100) <= 1 for v in vals):
            return False
    return True


def _site_numbers(site):
    return [v for v in site.values() if isinstance(v, (int, float))] + [float(x) for x in re.findall(r"\d{4}", str(site))]


def _site(state, name):
    return next(s for s in state["sites"] if s["name"] == name)


def _why(a, state):
    s = _site(state, a["site"])
    return {
        "led": f"{s['name']} still runs {s['lighting']} lighting across {s['area']:,.0f} m².",
        "heat_pump": f"{s['name']} is owned, so the {s['heating'].lower()} can be replaced directly.",
        "destrat": f"Warm air rises in a {s['area']:,.0f} m² warehouse; fans push it back down to where people work.",
        "controls": f"{s['name']} is {s['tenure'].lower()}, so the quick wins are in how the building is run.",
        "solar": f"{s['name']} has {s['roof']:,.0f} m² of usable roof and daytime demand.",
        "tariff": "No capital needed, and your reported electricity emissions drop to near zero straight away.",
    }[a["type"]]


def _risk(a, state):
    return {
        "led": "Low risk; check fittings and emergency lighting compliance.",
        "heat_pump": "Needs a heat-loss survey; radiators may need upsizing, and electricity costs rise.",
        "destrat": "Savings depend on ceiling height and how often doors are left open.",
        "controls": "Needs the landlord's and facilities team's cooperation.",
        "solar": "Roof condition and grid-connection (DNO) approval.",
        "tariff": "It lowers the emissions you report, not the energy you use or what the grid emits. Check each kWh is backed by a renewable certificate (REGO), and prefer a supplier that funds new wind or solar.",
    }[a["type"]]


# 4. Simulate: the return on every action under the current assumptions.
def simulate_node(state: State) -> State:
    assumptions = complete_assumptions(state.get("assumptions") or {}, state["baseline"]["prices"])
    state["assumptions"] = assumptions
    state["scenario"] = simulate(state["actions"], assumptions, state["baseline"]["total_t"])
    p = state["scenario"]["portfolio"]
    _trace(state, "simulate", f"Best plan within £{p['budget']:,}: {len(p['ids'])} actions, £{p['capex']:,} capex, "
           f"£{p['annual_saving']:,}/yr saved, {p['tonnes']:,.0f} tCO2e/yr physical cut ({p['share_of_baseline']:.0%})"
           + (f" plus {p['market_tonnes']:,.0f} t market-based from green tariffs" if p['market_tonnes'] else "") + ".", "rules")
    return state


def complete_assumptions(given: Dict, prices: Dict) -> Dict:
    a = {**DEFAULT_ASSUMPTIONS, **{k: v for k, v in given.items() if v is not None}}
    a["elec_price"] = a["elec_price"] or prices["electricity"]
    a["gas_price"] = a["gas_price"] or prices["gas"]
    return a


# 5. Brief: a one-page business case in the board's language.
def brief(state: State) -> State:
    state["brief"], mode = make_brief(state["scenario"], state["baseline"]["total_t"], state["assumptions"])
    _trace(state, "brief", "Drafted a one-page business case for the board.", mode)
    return state


def make_brief(scenario: Dict, total_t: float, assumptions: Dict, ai: bool = True):
    sel = [a for a in scenario["actions"] if a["selected"]]
    p = scenario["portfolio"]
    if ai and llm.enabled():
        out = llm.json_call(
            "You write one-page sustainability business cases for a UK board. Plain English, no jargon, every number "
            "taken from the data given (never invent one, never compute a new one). Do not mention this software or "
            "tell the reader to click or enter anything. Reply as JSON: "
            '{"headline":"...","summary":"2 sentences","points":["3-4 bullets"],"risks":["2 bullets"],"decision":"the one decision you need"}',
            json.dumps({"baseline_tCO2e": round(total_t), "portfolio": p, "assumptions": assumptions,
                        "actions": [{k: a[k] for k in ("name", "site", "capex", "annual_saving", "tonnes", "payback_years", "npv", "risk")} for a in sel]}))
        if out and out.get("headline"):
            allowed = [total_t, p["capex"], p["annual_saving"], p["npv"], p["tonnes"], p["share_of_baseline"], p["budget"],
                       p.get("market_tonnes", 0), assumptions["horizon_years"], len(p["ids"])]
            for a in sel:
                allowed += [a["capex"], a["annual_saving"], a["tonnes"], a["npv"], a["payback_years"] or 0]
            text = " ".join([str(out.get("headline", "")), str(out.get("summary", "")), *map(str, out.get("points", [])),
                             *map(str, out.get("risks", [])), str(out.get("decision", ""))])
            if numbers_ok(text, allowed):
                return out, "ai"
            print("[llm] brief had a number not in the data; using the rules version")
    best = max(sel, key=lambda a: a["npv"], default=None)
    return {
        "headline": "Nothing worth doing yet: there isn't enough about the sites to size any action" if not sel else
                    (f"£{p['capex']:,} " if p["capex"] else "No capital spend; this plan ")
                    + (f"cuts emissions {p['share_of_baseline']:.0%}" if round(p["share_of_baseline"] * 100) else
                       "cuts no physical emissions" + (f" ({p['market_tonnes']:,.0f} t on paper, from a green tariff)" if p.get("market_tonnes") else ""))
                    + (f" and saves £{p['annual_saving']:,} a year" if p["annual_saving"] >= 0 else f" and costs £{-p['annual_saving']:,} a year more"),
        "summary": f"{len(sel)} actions across our sites remove {p['tonnes']:,.0f} tCO2e a year from a {total_t:,.0f} t baseline. "
                   f"Over {assumptions['horizon_years']} years they return £{p['npv']:,} more than they cost, in today's money.",
        "points": [f"{a['name']} at {a['site']}: £{a['capex']:,}, pays back in {a['payback_years']} yrs, {a['tonnes']:,.0f} t/yr" for a in sel][:4],
        "risks": list(dict.fromkeys(a["risk"] for a in sel))[:2],
        "decision": f"Approve £{p['capex']:,} of capital, starting with {best['name']} at {best['site']}." if best else "No action clears the bar at these assumptions.",
    }, "rules"


# 6. Disclose: the same numbers, laid out as an emissions disclosure (the content UK SECR asks for, and the
#    core of a CDP emissions answer). Every figure links to the same evidence as the plan.
def disclose(state: State) -> State:
    base, sites = state["baseline"]["sites"], state["sites"]
    def total(fuel, key):
        return sum(base[s["name"]][fuel][key] for s in sites)
    other = state["baseline"].get("other") or {"cats": {}, "scope1_t": 0, "scope3_t": 0, "kwh": 0}
    oc = other["cats"]
    s1, s2 = total("gas", "t") + other["scope1_t"], total("electricity", "t")
    _ev(state, "t:scope1", "Scope 1 (gas burned on site" + (", other fuels, vehicles, refrigerants)" if other["scope1_t"] else ")"), round(s1, 1), "tCO2e",
        "Sum of each site's gas emissions" + (" plus other Scope 1 sources" if other["scope1_t"] else ""),
        inputs=[f"t:{x['name']}:gas" for x in sites] + (["t:scope1:other"] if other["scope1_t"] else []))
    _ev(state, "t:scope2", "Scope 2, location-based (electricity)", round(s2, 1), "tCO2e", "Sum of each site's electricity emissions",
        inputs=[f"t:{x['name']}:electricity" for x in sites])
    kwh_e, kwh_g = total("electricity", "kwh"), total("gas", "kwh")
    _ev(state, "kwh:total", "Total energy use", round(kwh_e + kwh_g + other["kwh"]), "kWh",
        "Electricity + gas, all sites" + (" + other fuels and vehicle fuel" if other["kwh"] else ""),
        inputs=[f"kwh:{x['name']}:{f}" for x in sites for f in FACTORS] + (["kwh:other"] if other["kwh"] else []))
    area = sum(x["area"] for x in sites)
    rows_int = []
    for x in sites:
        b = base[x["name"]]
        if x["area"]:
            iid = _ev(state, f"int:{x['name']}", f"{x['name']} intensity", round((b["gas"]["t"] + b["electricity"]["t"]) * 1000 / x["area"], 1),
                      "kgCO2e/m²", f"(gas + electricity tCO2e) × 1000 ÷ {x['area']:,.0f} m²", inputs=[b["gas"]["ev_t"], b["electricity"]["ev_t"]])
            rows_int.append({"label": x["name"], "ev": [iid]})
    if area:
        rows_int.append({"label": "All sites", "ev": [_ev(state, "int:total", "Intensity, all sites", round((s1 + s2) * 1000 / area, 1), "kgCO2e/m²",
                                                       f"Total tCO2e × 1000 ÷ {area:,.0f} m² floor area", inputs=["t:total"])], "total": True})

    recs = state["records"]
    measured = sum(1 for r in recs if r["confidence"] >= 1.0)  # straight from a bill, or confirmed by a person
    share = measured / len(recs) if recs else 0
    asked = [i for i in state["issues"] if i.get("ask")]   # readings that were estimated, filled or corrected
    gaps = [i for i in asked if not i.get("resolved")]
    fb = state.get("feedback") or []
    market = {f["site"]: f for f in fb if f.get("type") == "market"}
    scope3 = next((f for f in reversed(fb) if f.get("type") == "scope3"), None)
    target = next((f for f in reversed(fb) if f.get("type") == "target"), None)
    months = sorted({(r["year"], r["month"]) for r in recs})
    period = f"{MONTH_NAMES[months[0][1]-1]} {months[0][0]} to {MONTH_NAMES[months[-1][1]-1]} {months[-1][0]}" if months else "not known"

    # Market-based Scope 2, per site, only from what the company tells us (a supplier's disclosed factor, or REGO-backed = 0).
    mkt_rows, mkt_ids = [], []
    for x in sites:
        f = market.get(x["name"])
        if f is None:
            mkt_rows.append({"label": x["name"], "text": "Needs your supplier's figure"})
            continue
        b = base[x["name"]]["electricity"]
        mid = _ev(state, f"t:mkt:{x['name']}", f"{x['name']} electricity, market-based", round(b["kwh"] * float(f["kg_per_kwh"]) / 1000, 1), "tCO2e",
                  f"kWh × {float(f['kg_per_kwh']):.3f} kgCO2e/kWh ({f.get('label') or 'your supplier'}) ÷ 1000", inputs=[b["ev_kwh"]],
                  sources=[{"file": f"Set by {f.get('by') or 'you'}" + (f": {f['reason']}" if f.get("reason") else "")}])
        mkt_rows.append({"label": x["name"], "ev": [mid]})
        mkt_ids.append(mid)
    mkt_done = len(mkt_ids) == len(sites)
    if mkt_done:
        mkt_rows.append({"label": "Total Scope 2 (market-based)", "total": True,
                         "ev": [_ev(state, "t:scope2m", "Scope 2, market-based", round(sum(state["evidence"][i]["value"] for i in mkt_ids), 1),
                                    "tCO2e", "Sum of each site's market-based electricity emissions", inputs=mkt_ids)]})

    target_rows = []
    if target:
        cut, by_year = float(target["cut"]), int(target["by_year"])
        target_rows = [
            {"label": f"Base year {target['base_year']}", "ev": ["t:total"]},
            {"label": f"Target for {by_year}: −{cut:.0%}", "total": True,
             "ev": [_ev(state, "t:target", f"Target emissions in {by_year}", round(state["baseline"]["total_t"] * (1 - cut), 1), "tCO2e",
                        f"Base-year total × (1 − {cut:.0%})", inputs=["t:total"],
                        sources=[{"file": f"Set by {target.get('by') or 'you'}" + (f": {target['reason']}" if target.get("reason") else "")}])]}]

    needs = [
        {"id": "readings", "done": not gaps,
         "title": f"Confirm {len(gaps)} reading{'s' if len(gaps) != 1 else ''} that were estimated, filled or corrected" if gaps
                  else f"All {len(asked)} uncertain readings confirmed or corrected",
         "action": "Review readings"},
        {"id": "market", "done": mkt_done,
         "title": "Market-based Scope 2 is calculated from your suppliers' figures" if mkt_done
                  else f"Add your electricity supplier's emissions figure ({len(market)} of {len(sites)} sites done)",
         "action": "Add supplier figures"},
        {"id": "scope3", "done": bool(scope3),
         "title": "Scope 3 is stated as not included, with the reason" if scope3 else "Say whether Scope 3 (suppliers, travel, waste) is included",
         "action": "Decide on Scope 3"},
        {"id": "target", "done": bool(target),
         "title": f"Target set: −{float(target['cut']):.0%} by {target['by_year']} against {target['base_year']}" if target
                  else "Set a base year and a target, to report progress against a goal",
         "action": "Set a target"},
    ]

    state["disclosure"] = {
        "period": period,
        "sections": [
            {"id": "boundary", "title": "What is covered",
             "text": f"{len(sites)} UK sites under the company's operational control, {area:,.0f} m² of floor area, {period}. "
                     + ("Energy is from supplier bills; sites without a full year are scaled up to twelve months."
                        if not any(r.get("benchmark") for r in recs) else
                        "Energy is from supplier bills where there are any; sites without bills are estimated and flagged below. "
                        "Sites without a full year of bills are scaled up to twelve months.")},
            {"id": "energy", "title": "Energy use", "rows": [
                *[{"label": f"{x['name']}", "ev": [base[x['name']]['electricity']['ev_kwh'], base[x['name']]['gas']['ev_kwh']], "cols": ["Electricity kWh", "Gas kWh"]} for x in sites],
                *([{"label": "Other fuels and vehicle fuel", "ev": ["kwh:other"]}] if other["kwh"] else []),
                {"label": "Total energy" + (", all sources" if other["kwh"] else ", electricity + gas"), "ev": ["kwh:total"], "total": True}]},
            {"id": "scope1", "title": "Scope 1: direct emissions",
             "text": "Natural gas burned in boilers and heaters, kWh × the DESNZ 2025 factor for natural gas (gross calorific value)."
                     + (" Other fuels, company vehicles and refrigerant top-ups from your files, each row × its DESNZ 2025 factor (sheet and row shown on each figure)."
                        if other["scope1_t"] else ""),
             "rows": [*[{"label": x["name"], "ev": [f"t:{x['name']}:gas"]} for x in sites],
                      *[{"label": k, "ev": [c["ev"]]} for k, c in oc.items() if c["scope"] == 1],
                      {"label": "Total Scope 1", "ev": ["t:scope1"], "total": True}]},
            {"id": "scope2", "title": "Scope 2: purchased electricity, location-based",
             "text": "kWh × the DESNZ 2025 UK grid factor.",
             "rows": [*[{"label": x["name"], "ev": [f"t:{x['name']}:electricity"]} for x in sites],
                      {"label": "Total Scope 2 (location-based)", "ev": ["t:scope2"], "total": True}]},
            {"id": "scope2m", "title": "Scope 2: purchased electricity, market-based",
             "text": "kWh × each supplier's own emissions figure (from its fuel mix disclosure), or zero where every kWh is backed by REGO certificates.",
             "rows": mkt_rows},
            {"id": "total", "title": "Total Scope 1 + 2", "rows": [{"label": "Total, location-based", "ev": ["t:total"]}]},
            {"id": "scope3", "title": "Scope 3",
             "text": ((f"Calculated from your files with DESNZ 2025 factors: {', '.join(k.lower() for k, c in oc.items() if c['scope'] == 3)}. "
                       "Other categories, such as purchased goods and services, are not calculated. ") if other["scope3_t"] else "")
                     + (f"Not included otherwise: {scope3['reason']}" if scope3 and scope3.get("reason") else
                        ("Not included otherwise." if other["scope3_t"] else "Not included in this report.") if scope3 else "Not yet decided which categories to include."),
             **({"rows": [*[{"label": k, "ev": [c["ev"]]} for k, c in oc.items() if c["scope"] == 3],
                          {"label": "Scope 3 calculated", "ev": ["t:scope3"], "total": True}]} if other["scope3_t"] else {})},
            *([{"id": "target", "title": "Target", "rows": target_rows,
                "text": f"Reduce Scope 1 and 2 emissions by {float(target['cut']):.0%} by {target['by_year']}, from a {target['base_year']} base year."}] if target else []),
            {"id": "intensity", "title": "Intensity ratio", "text": "Emissions per square metre of floor area, so sites of different sizes can be compared year on year.", "rows": rows_int},
            {"id": "quality", "title": "Data quality",
             "text": f"{measured} of {len(recs)} monthly readings ({share:.0%}) come from supplier bills or were confirmed by the team."
                     + (f" The other {len(recs) - measured} were estimated from cost, filled from correspondence, or corrected; each is listed below with its source." if gaps else ""),
             "gaps": [{"text": g["text"], "source": g["source"]} for g in gaps]},
            {"id": "method", "title": "Method and sources",
             "text": "GHG Protocol Corporate Standard, operational control. Emission factors: "
                     f"{FACTORS['gas']['source']}; {FACTORS['electricity']['source']}. "
                     + ("Other fuels, vehicles, refrigerants, water, waste and travel: DESNZ GHG conversion factors 2025, full set; flights include radiative forcing. " if oc else "")
                     + 
                     "Calculations are repeatable: every figure links to the readings and factors behind it."},
        ],
        "needs": needs,
        "ready": all(n["done"] for n in needs),
        "measured_share": share,
        "target": {"cut": float(target["cut"]), "by_year": int(target["by_year"]), "base_year": target["base_year"]} if target else None,
    }
    _trace(state, "disclose", f"Drafted an emissions disclosure: Scope 1 {s1:,.0f} t, Scope 2 {s2:,.0f} t, "
                              f"{share:.0%} of readings confirmed, {sum(not n['done'] for n in needs)} things to do before publishing.", "rules")
    return state


def uncover_node(state: State) -> State:
    """Also found: data and notes beyond electricity and gas, as items to triage (see uncover.py)."""
    from .uncover import uncover
    cards, mode = uncover(state["files"], state["sites"], state["actions"], state.get("feedback") or [], state.get("activities") or [])
    # Scope 1 sources found but not counted (no quantity) leave the disclosure incomplete: say so where it matters.
    s1 = [c for c in cards if c["scope"] == "Scope 1" and c["status"] != "dismiss" and not c.get("counted_t") and not c.get("counted_by")]
    for sec in (state.get("disclosure") or {}).get("sections", []):
        if sec["id"] == "scope1" and s1:
            sec["gaps"] = (sec.get("gaps") or []) + [{"text": f"Not counted yet: {c['title']} (from {c['source']['file']}; see Also found)", "source": c["source"]} for c in s1]
    for m in (state.get("wider") or {}).get("meters", []):
        if m["avoidable_kwh"] <= 0:
            continue
        cards.append({"id": "ooh-" + hashlib.sha1(m["file"].encode()).hexdigest()[:8], "category": "Out-of-hours electricity", "scope": "Scope 2",
            "title": f"{m['site'] or m['file']}: about {m['avoidable_kwh']:,} kWh a year used out of hours that the building has shown it can do without",
            "detail": (f"{m['ooh_share']:.0%} of the electricity in {m['file']} was used outside 07:00-19:00 on weekdays. Most nights ran at {m['night_kw']} kW, "
                       f"but the quietest nights ran at {m['best_night_kw']} kW. Matching that every night saves about £{m['avoidable_gbp']:,} and {m['avoidable_t']} tCO2e a year."),
            "why": "What runs when nobody is in (lights, heating pumps, servers, vending machines) is usually the cheapest saving: it needs timers and a walk round, not capital.",
            "sites": [m["site"]] if m["site"] else [], "owner": "Facilities manager",
            "next_step": "Walk round after hours to list what is on, then set timers or controls for it.",
            "source": {"file": m["file"]}, "quote": "", "draft": {"to": "Facilities manager", "text":
                f"Hi, the half-hourly data shows {m['site'] or 'the site'} using about {m['night_kw']} kW overnight, against {m['best_night_kw']} kW on its quietest nights. "
                "Could you do an after-hours walk round to see what's left on, and set timers where you can? It's worth about "
                f"£{m['avoidable_gbp']:,} a year. Thanks."},
            "origin": "rules", "mode": "rules", "status": None, "counted_ev": [m["ev"]]})
    state["found"] = cards
    from .frameworks import assess  # which framework requirements this report answers, now that everything is known
    pending = _DOCS.pop(state.get("docs_key") or "", None)
    state["frameworks"] = assess(state, matches=pending.result() if pending else None)
    n = len(cards)
    _trace(state, "uncover", f"{n} item{'s' if n != 1 else ''} beyond electricity and gas, each with its source and an owner" if n
           else "Nothing beyond electricity and gas in these files", mode)
    return state


def build():
    g = StateGraph(State)
    for name, fn in [("ingest", ingest), ("footprint", footprint), ("recommend", recommend),
                     ("simulate", simulate_node), ("brief", brief), ("disclose", disclose), ("uncover", uncover_node)]:
        g.add_node(name, fn)
    g.add_edge(START, "ingest")
    g.add_edge("ingest", "footprint")
    g.add_edge("footprint", "recommend")
    g.add_edge("recommend", "simulate")
    g.add_edge("simulate", "brief")
    g.add_edge("brief", "disclose")
    g.add_edge("disclose", "uncover")
    g.add_edge("uncover", END)
    return g.compile()


GRAPH = build()


# Reading board papers and policies doesn't depend on the numbers, so it runs alongside the rest of the agent.
_POOL = ThreadPoolExecutor(max_workers=4)
_DOCS: Dict[str, Any] = {}


def run(files: Dict[str, str], feedback=None, assumptions=None, known=None) -> Dict:
    from .clean import classify
    from .frameworks import doc_matches
    key = uuid.uuid4().hex
    _DOCS[key] = _POOL.submit(doc_matches, classify(files)[2])
    try:
        state = GRAPH.invoke({"files": files, "feedback": feedback or [], "assumptions": assumptions or {},
                              "evidence": {}, "trace": [], "learned": [], "docs_key": key, "known": known or []})
    finally:
        _DOCS.pop(key, None)
    return {k: state[k] for k in ("sites", "issues", "baseline", "actions", "scenario", "brief", "evidence", "library",
                                  "trace", "learned", "assumptions", "disclosure", "found", "frameworks", "wider")} | {"ai": llm.enabled(), "model": llm.model() if llm.enabled() else None}
