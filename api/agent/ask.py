"""Ask: questions about one report, answered only from that report's data, with every sentence citing its evidence.

The AI gets a compact copy of the report (sites, footprint, fixes, actions, decisions, Also found) where each fact
has a reference. It must cite references for every sentence; a sentence citing nothing real, or using a number
that isn't in the report, is dropped and the reader is told. What the data can't answer is said, not guessed.
With the AI off, a handful of common questions are answered by rules.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

from . import llm

_NUMS = re.compile(r"-?\d[\d,]*(?:\.\d+)?")


def _r(x, d=0):
    return round(x, d) if isinstance(x, (int, float)) else x


def context(res: Dict[str, Any], files: List[str]) -> Dict[str, Any]:
    """The report as facts with references: ev:<id>, action:<id>, issue:<n>, found:<id>, file:<name>, decision:<n>."""
    base = res.get("baseline") or {}
    acts = (res.get("scenario") or {}).get("actions") or res.get("actions") or []
    p = (res.get("scenario") or {}).get("portfolio") or {}
    ev = res.get("evidence") or {}
    return {
        "files": [f"file:{f}" for f in files],
        "sites": [{"ref": f"ev:t:{s['name']}:electricity", "name": s["name"], "type": s.get("type"), "floor_area_m2": s.get("area"),
                   "heating": s.get("heating"), "lighting": s.get("lighting"), "tenure": s.get("tenure"), "roof_m2": s.get("roof"),
                   "notes": s.get("notes"),
                   "tCO2e": {f: _r((base.get("sites", {}).get(s["name"], {}).get(f) or {}).get("t"), 1) for f in ("electricity", "gas")}}
                  for s in res.get("sites") or []],
        "total_tCO2e": {"ref": "ev:t:total", "value": _r(base.get("total_t"), 1), "includes": "Scope 1 and 2"},
        "beyond_electricity_and_gas": [{"ref": c.get("ev") and f"ev:{c['ev']}", "category": k, "scope": c.get("scope"), "tCO2e": _r(c.get("t"), 2),
                                        "sites": c.get("sites"), "files": c.get("files")} for k, c in ((base.get("other") or {}).get("cats") or {}).items()],
        "suppliers": [{"name": x["name"], "industry": ", ".join(x.get("industries") or []), "spend_gbp": round(x.get("spend") or 0),
                       "tCO2e": _r(x.get("t"), 2), "basis": "their own figure" if x.get("basis") == "supplier" else "spend-based estimate (Defra multipliers)",
                       "top_80_percent_of_spend": x.get("top")}
                      for x in (((res.get("wider") or {}).get("spend") or {}).get("suppliers") or [])[:12]],
        "workforce": (lambda w: w and {"ref": "ev:people:headcount", "year": w.get("year"), "headcount": w.get("headcount"), "fte": w.get("fte"),
                                       "gender": w.get("gender"), "contracts": w.get("contract"), "leavers": w.get("leavers"), "turnover": w.get("turnover"),
                                       "lost_time_injuries": w.get("lost_time"), "days_lost": w.get("days_lost"), "near_misses": w.get("near_misses")})((res.get("wider") or {}).get("workforce")),
        "out_of_hours_electricity": [{"ref": f"ev:{m['ev']}", "site": m.get("site"), "share_out_of_hours": m.get("ooh_share"), "night_kw": m.get("night_kw"),
                                      "quietest_nights_kw": m.get("best_night_kw"), "avoidable_kwh_a_year": m.get("avoidable_kwh"), "avoidable_gbp_a_year": m.get("avoidable_gbp")}
                                     for m in ((res.get("wider") or {}).get("meters") or [])],
        "plan": {"capex_gbp": p.get("capex"), "saving_gbp_a_year": p.get("annual_saving"), "real_cut_t": _r(p.get("tonnes"), 1),
                 "share_of_footprint": _r(p.get("share_of_baseline"), 3), "net_value_gbp": p.get("npv"), "on_paper_cut_t": _r(p.get("market_tonnes"), 1)},
        "actions": [{"ref": f"action:{a['id']}", "name": a["name"], "site": a["site"], "in_plan": a.get("selected"), "capex_gbp": a.get("capex"),
                     "saving_gbp_a_year": a.get("annual_saving"), "cut_t_a_year": _r(a.get("tonnes"), 1), "payback_years": a.get("payback_years"),
                     "net_value_gbp": a.get("npv"), "why": a.get("why"), "risk": a.get("risk"),
                     "only_on_paper": a.get("type") == "tariff"} for a in acts],
        "data_fixes": [{"ref": f"issue:{i}", "kind": x.get("level"), "text": x.get("text")} for i, x in enumerate(res.get("issues") or [])],
        "also_found": [{"ref": f"found:{c['id']}", "category": c["category"], "scope": c["scope"], "title": c["title"], "detail": c["detail"],
                        "owner": c["owner"], "status": c.get("status")} for c in res.get("found") or []],
        "frameworks": [{"ref": f"fw:{r['id']}", "requirement": r["title"], "status": r["status"], "detail": r["detail"],
                        "asked_by": {k: v for k, v in r["asks"].items() if v}} for r in (res.get("frameworks") or {}).get("requirements", [])],
        "framework_status": [{"framework": f["name"], "status": f["status"]} for f in (res.get("frameworks") or {}).get("frameworks", [])],
        "disclosure": {"period": (res.get("disclosure") or {}).get("period"),
                       "measured_share": (res.get("disclosure") or {}).get("measured_share"),
                       "still_needed": [n["title"] for n in (res.get("disclosure") or {}).get("needs", []) if not n.get("done")]},
        "assumptions": {k: v for k, v in (res.get("assumptions") or {}).items() if isinstance(v, (int, float))},
        "figures": [{"ref": f"ev:{k}", "label": e.get("label"), "value": _r(e.get("value"), 2), "unit": e.get("unit"), "formula": (e.get("formula") or "")[:160]}
                    for k, e in list(ev.items())[:400]],
    }


def refs_in(ctx: Dict[str, Any], decisions: List[Dict]) -> set:
    found = set(re.findall(r'"((?:ev|action|issue|found|file|fw):[^"]+)"', json.dumps(ctx)))
    return found | {f"decision:{i}" for i in range(len(decisions))}


PROMPT = (
    "You answer questions about one company's energy and carbon report, for its sustainability lead. Use ONLY the report "
    "JSON you are given. Every fact in it has a ref. Reply as JSON: "
    '{"answer":[{"text":"one sentence","refs":["refs that support it"],"kind":"point"|"step","owner":"who does it, for steps only, else empty"}],'
    '"gaps":"what the report cannot tell you for this question, in plain English with no refs, or empty"}. '
    "Rules: lead with one or two short point sentences that answer the question. Then, if something needs doing, give each thing "
    "to do as its own step: one short imperative sentence (e.g. \"Agree an emissions target and the year to reach it.\"), with its "
    "owner taken from the report (a role or team named in it), or empty if the report doesn't say. Up to six steps; no step repeats "
    "another. Plain English. Each sentence must cite at least one ref from the report. "
    "Only use numbers that appear in the report (round them as they are shown). Never estimate, never use outside figures. "
    "If the report can't answer, say so in gaps and give an empty answer."
)


def _clean(out: Any, ctx: Dict[str, Any], decisions: List[Dict]):
    from .graph import numbers_ok
    if not isinstance(out, dict) or not isinstance(out.get("answer"), list):
        return None
    allowed = [float(n.replace(",", "")) for n in _NUMS.findall(json.dumps(ctx) + json.dumps(decisions))]
    known = refs_in(ctx, decisions)
    kept, dropped = [], 0
    ctx_text = json.dumps(ctx).lower() + json.dumps(decisions).lower()
    for s in out["answer"][:9]:
        if not isinstance(s, dict):
            continue
        text = str(s.get("text") or "").strip()
        refs = [r for r in (s.get("refs") or []) if isinstance(r, str) and r in known]
        if not text:
            continue
        if not refs or not numbers_ok(text, allowed):
            dropped += 1
            continue
        step = s.get("kind") == "step"
        owner = str(s.get("owner") or "").strip() if step else ""
        if owner and not all(w in ctx_text for w in re.findall(r"[a-z]{4,}", owner.lower())):
            owner = ""  # an owner the report doesn't name is left blank, not made up
        kept.append({"text": text, "refs": refs[:4], "kind": "step" if step else "point", **({"owner": owner} if owner else {})})
    # The gaps note is for people: drop any internal reference codes the model copied into it, e.g. "(fw:scope2, ev:t:total)".
    gaps = re.sub(r"\s*\((?:\s*(?:ev|action|issue|found|file|fw|decision):[^)]*)\)", "", str(out.get("gaps") or ""))
    gaps = re.sub(r"\b(?:ev|action|issue|found|file|fw|decision):[\w:.\-]+", "", gaps)
    gaps = re.sub(r"\s+([,.;])", r"\1", re.sub(r"\s{2,}", " ", gaps)).strip()
    return {"answer": kept, "gaps": gaps, "dropped": dropped}


def _rules(q: str, res: Dict[str, Any], files: List[str]) -> Dict[str, Any]:
    q = q.lower()
    acts = [a for a in ((res.get("scenario") or {}).get("actions") or []) if a.get("selected")]
    base = res.get("baseline") or {}
    p = (res.get("scenario") or {}).get("portfolio") or {}
    out: List[Dict] = []
    if re.search(r"start|first|priorit|best|quick", q) and acts:
        real = [a for a in acts if a.get("type") != "tariff"] or acts
        a = max(real, key=lambda x: x.get("npv") or 0)
        pb = f", paying back in {a['payback_years']} years" if a.get("payback_years") else ""
        out.append({"text": f"{a['name']} at {a['site']} gives the most value: £{a['capex']:,} to install, saving £{a['annual_saving']:,} a year{pb}.", "refs": [f"action:{a['id']}"]})
        out += [{"text": x["step"].rstrip(".") + ".", "refs": [f"action:{a['id']}"], "kind": "step", **({"owner": x["owner"]} if x.get("owner") else {})}
                for x in (a.get("next_steps") or [])[:4]]
    elif re.search(r"biggest|most|largest|worst|emit", q) and res.get("sites"):
        tot = {s["name"]: sum((base.get("sites", {}).get(s["name"], {}).get(f) or {}).get("t") or 0 for f in ("electricity", "gas")) for s in res["sites"]}
        top = max(tot, key=tot.get)
        out.append({"text": f"{top} emits the most: {tot[top]:,.0f} of {base.get('total_t', 0):,.0f} tCO2e a year.", "refs": [f"ev:t:{top}:electricity", "ev:t:total"]})
    elif re.search(r"estimat|missing|gap|confiden|trust|quality", q):
        bad = [(i, x) for i, x in enumerate(res.get("issues") or []) if x.get("level") in ("estimated", "missing", "filled")]
        out = ([{"text": f"{len(bad)} reading{'s are' if len(bad) != 1 else ' is'} estimated, filled in or missing.", "refs": [f"issue:{i}" for i, _ in bad[:4]]}]
               + [{"text": f"Confirm: {x['text']}", "refs": [f"issue:{i}"], "kind": "step", **({"owner": x["ask"]["to"]} if (x.get("ask") or {}).get("to") else {})}
                  for i, x in bad[:6]]) if bad else [{"text": "No readings were estimated or filled in.", "refs": ["ev:t:total"]}]
    elif re.search(r"left out|exclud|not (?:in|count)|beyond|water|waste|fleet|scope 3|refrigerant|else", q):
        fc = (res.get("found") or [])[:6]
        out = ([{"text": f"{len(fc)} item{'s' if len(fc) != 1 else ''} beyond electricity and gas: {'; '.join(c['title'] for c in fc)}.", "refs": [f"found:{c['id']}" for c in fc[:4]]}]
               + [{"text": c["next_step"], "refs": [f"found:{c['id']}"], "kind": "step", **({"owner": c["owner"]} if c.get("owner") else {})}
                  for c in fc if c.get("next_step") and not c.get("counted_t")]) if fc else \
              [{"text": "Nothing beyond electricity and gas was in these files, so nothing was left out.", "refs": [f"file:{f}" for f in files[:3]]}]
    elif re.search(r"cost|invest|budget|spend|sav|pay", q):
        out.append({"text": f"The plan costs £{p.get('capex', 0):,} and saves £{p.get('annual_saving', 0):,} a year, for £{p.get('npv', 0):,} of net value.", "refs": ["ev:t:total"] + [f"action:{a['id']}" for a in acts[:3]]})
    out = [{"kind": "point", **x} for x in out]  # every sentence says whether it's a point or a step, as the AI answers do
    return {"answer": out, "gaps": "" if out else "With the AI off I can answer: where to start, which site emits most, what's estimated, what the plan costs, and what was left out.",
            "dropped": 0, "mode": "rules"}


def ask(question: str, res: Dict[str, Any], files: List[str], decisions: Optional[List[Dict]] = None) -> Dict[str, Any]:
    question = (question or "").strip()[:500]
    if not question:
        return {"answer": [], "gaps": "Type a question first.", "dropped": 0, "mode": "rules"}
    if not llm.enabled():
        return _rules(question, res, files)
    decisions = [{"ref": f"decision:{i}", **{k: d.get(k) for k in ("type", "label", "reason", "by", "at", "status") if d.get(k) is not None}}
                 for i, d in enumerate(decisions or [])]
    ctx = context(res, files)
    out = _clean(llm.json_call(PROMPT, f"Report:\n{json.dumps(ctx)}\n\nDecisions recorded by the team:\n{json.dumps(decisions)}\n\nQuestion: {question}"), ctx, decisions)
    if out is None:
        return _rules(question, res, files) | {"gaps": "The AI couldn't answer just now, so this is the rules answer."}
    if not out["answer"] and not out["gaps"]:
        out["gaps"] = "I couldn't answer that from this report's data without guessing."
    return out | {"mode": "ai"}
