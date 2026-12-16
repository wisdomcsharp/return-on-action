"""Beyond the meters: what the company buys, who it buys from, its people, and half-hourly meter data.

- Purchase ledgers (an accounting export: supplier, category, net amount) become Scope 3 category 1,
  purchased goods and services, using Defra's spend-based multipliers (kgCO2e per £, by industry).
  Each line keeps its supplier, the industry it was matched to and the factor's source. A supplier's
  own figure, once given, replaces the spend estimate: the GHG Protocol's preferred order.
- HR exports (one row per employee) and incident logs give the workforce figures CSRD asks for (ESRS S1).
- Half-hourly meter data shows when electricity is used: what runs at night and at weekends is
  usually the cheapest saving there is.

Every number is worked out from the rows, with the row it came from. Nothing is assumed beyond the
factors, whose source travels with them.
"""
from __future__ import annotations

import json
import re
import statistics
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

from .clean import canonical_site, parse_money, read_csv

_F = json.loads((Path(__file__).resolve().parents[2] / "data" / "factors" / "defra_spend_multipliers_2023.json").read_text())
SPEND_SRC = f"{_F['publisher']}, {_F['title']} ({_F['release']})"
MULT = {r["sic"]: r for r in _F["rows"]}
CAVEAT = _F["caveat"]

# Ledger categories (or the description) → the closest Defra industry row. First match wins, so the specific comes first.
CATEGORY_SIC = [
    (r"software|saas|licen[cs]e|subscription|cloud|hosting|it (services|support)|it\b|developer|programming", "62"),
    (r"laptop|computer|hardware|monitor|server|printer(s)?\b|tablet|electronic", "26"),
    (r"telecom|broadband|mobile|phone|internet|connectivity", "61"),
    (r"cleaning|facilities management|grounds|landscap|pest control", "81"),
    (r"security|guard|cctv", "80"),
    (r"legal|solicitor|law firm", "69.1"),
    (r"accountan|audit|bookkeep|payroll services|tax advi", "69.2"),
    (r"consult|advisory|management services", "70"),
    (r"architect|engineer(ing)? services|survey|testing|inspection", "71"),
    (r"recruit|agency staff|temporary staff|staffing", "78"),
    (r"advertis|marketing|market research|pr agency|media buying", "73"),
    (r"printing|print services", "18"),
    (r"paper|stationery|envelopes", "17"),
    (r"catering|canteen|food|hospitality|refreshments|coffee", "56"),
    (r"hotel|accommodation", "55"),
    (r"courier|postage|post|parcel|delivery", "53"),
    (r"insurance", "65.1-2"),
    (r"bank|finance charges|card fees|financial services", "64"),
    (r"furniture|desks|chairs", "31"),
    (r"refurb|fit[- ]?out|building works|construction", "41.2"),
    (r"repair|maintenance|servicing|installation", "33OTHER"),
    (r"lease|leasing|rental|hire", "77"),
    (r"training|course|education|learning", "85"),
    (r"electrical (equipment|supplies)|lighting supplies|cabling", "27"),
    (r"machinery|plant|equipment", "28"),
    (r"packaging|plastic", "22"),
    (r"chemical|cleaning products|detergent", "20.4"),
    (r"office supplies|office services|admin services|business support", "82"),
    (r"uniform|workwear|clothing|ppe", "14"),
    (r"medical|occupational health|health services", "86"),
]
# Spend already counted from activity data (or as energy): counting it again from £ would double count.
COUNTED_ELSEWHERE = [
    (r"electric|gas\b|energy|utilit", "energy", "electricity and gas are counted from the bills"),
    (r"fuel|diesel|petrol|fuel card", "Fleet", "fuel is counted from litres"),
    (r"water\b|sewer", "Water", "water is counted from m³"),
    (r"waste|recycling|skip hire", "Waste", "waste is counted from tonnes"),
    (r"travel|flight|rail|train|taxi|mileage", "Business travel", "travel is counted from distance"),
    (r"rent\b|rates\b|salar|wages|pension|tax\b|vat\b|depreciation|interest", None, "not a purchase from a supplier"),
]

SUPPLIER_COLS = ("Supplier", "Vendor", "Payee", "Contact", "Supplier name")
AMOUNT_COLS = ("Net (£)", "Net amount", "Net", "Amount (£)", "Amount", "Total (£)", "Value", "Spend", "Cost (£)")
CATEGORY_COLS = ("Category", "Account", "Nominal", "Nominal code", "Expense type", "Description", "Details")


def _col(row: Dict[str, str], names) -> Optional[str]:
    low = {k.lower().strip(): k for k in row if k}
    return next((low[n.lower()] for n in names if n.lower() in low), None)


def kind(text: str) -> Optional[str]:
    """What a table is, from its columns: 'ledger', 'people', 'incidents', 'interval', or None."""
    rows = read_csv(text)[:3] if text.strip() else []
    if not rows:
        return None
    import csv as _csv
    first = text.lstrip("\ufeff").split("\n", 1)[0]
    raw = next(_csv.reader([first], delimiter=max((",", ";", "\t", "|"), key=first.count)), [])
    head = {k.lower().strip() for k in list(rows[0]) + raw if k}  # the reader renames columns for bills (kWh → Usage), so keep the originals too
    if any(h in head for h in ("timestamp", "datetime", "date time", "interval start", "reading time")) and any("kwh" in h for h in head):
        return "interval"
    if _col(rows[0], SUPPLIER_COLS) and _col(rows[0], AMOUNT_COLS + ("Cost (£)",)) and not head & {"usage", "fuel", "litres"}:
        return "ledger"
    if {"gender", "employee id"} & head or ("fte" in head and ("contract" in head or "start date" in head)):
        return "people"
    if "incident" in " ".join(head) or ("days lost" in head and "type" in head):
        return "incidents"
    return None


def kinds(files: Dict[str, str]) -> Dict[str, str]:
    out = {}
    for name, text in files.items():
        if name.lower().endswith((".csv", ".tsv")) or "," in text.split("\n", 1)[0]:
            k = kind(text)
            if k:
                out[name] = k
    return out


def _sic(text: str) -> Optional[str]:
    t = text.lower()
    return next((sic for pat, sic in CATEGORY_SIC if re.search(pat, t)), None)


def spend(files: Dict[str, str], counted_cats: List[str], feedback: Optional[List[Dict]] = None) -> Dict[str, Any]:
    """Purchase ledger lines → counted Scope 3 rows (shaped like activity rows), plus suppliers and lines left out."""
    given = {(f.get("supplier") or "").strip().lower(): f for f in (feedback or []) if f.get("type") == "supplier" and f.get("t") is not None}
    lines, left, unmatched = [], [], []
    for file, k in kinds(files).items():
        if k != "ledger":
            continue
        for i, r in enumerate(read_csv(files[file]), start=2):
            sup_c, amt_c = _col(r, SUPPLIER_COLS), _col(r, AMOUNT_COLS)
            supplier = " ".join(str(r.get(sup_c) or "").split())
            amount = parse_money(str(r.get(amt_c) or ""))
            if not supplier or not amount or amount <= 0:
                continue
            words = " ".join(str(r.get(c) or "") for c in (_col(r, CATEGORY_COLS), _col(r, ("Description", "Details", "Memo"))) if c)
            source = {"file": file, "row": i, "raw": ",".join(str(v) for v in r.values())}
            sic = str(r.get(_col(r, ("SIC", "SIC code")) or "") or "").strip() or None
            skip = None if sic in MULT else next(((cat, why) for pat, cat, why in COUNTED_ELSEWHERE if re.search(pat, (words + " " + supplier).lower())), None)
            if skip:
                cat, why = skip
                # Spend on something counted from activity data is left out; with no activity data it is still left out
                # (energy, salaries) or, for travel, water and waste, counted from £ as a fallback.
                if cat is None or cat == "energy" or cat in counted_cats:
                    left.append({"supplier": supplier, "amount": amount, "why": why, "source": source})
                    continue
            sic = sic if sic in MULT else _sic(words + " " + supplier) or (_sic(words) if words else None)
            if skip and not sic:
                sic = {"Fleet": "19", "Water": "36", "Waste": "38", "Business travel": "49.3-5"}.get(skip[0])
            if not sic:
                unmatched.append({"supplier": supplier, "amount": amount, "category": words.strip(), "source": source})
                continue
            m = MULT[sic]
            lines.append({"key": f"spend:{sic}", "label": f"{supplier}: {m['name']}", "cat": "Purchased goods and services", "scope": 3,
                          "qty": round(amount, 2), "unit": "£", "factor": m["kg_per_gbp"], "kg": amount * m["kg_per_gbp"], "kwh": 0,
                          "factor_src": f"{SPEND_SRC}, SIC {sic} {m['name']}", "site": None, "supplier": supplier, "sic": sic,
                          "industry": m["name"], "basis": "spend", "cost": amount, "source": source,
                          "formula": f"£{amount:,.2f} × {m['kg_per_gbp']:g} kgCO2e per £ (SIC {sic}) ÷ 1000"})
    # Suppliers, largest spend first; a supplier's own figure replaces the estimate for all their lines.
    sups: Dict[str, Dict[str, Any]] = {}
    for ln in lines:
        s = sups.setdefault(ln["supplier"], {"name": ln["supplier"], "spend": 0.0, "kg": 0.0, "industries": [], "lines": 0, "basis": "spend"})
        s["spend"] += ln["qty"]
        s["kg"] += ln["kg"]
        s["lines"] += 1
        if ln["industry"] not in s["industries"]:
            s["industries"].append(ln["industry"])
    for name, s in sups.items():
        g = given.get(name.lower())
        if g:
            mine = [ln for ln in lines if ln["supplier"] == name]
            share = float(g["t"]) * 1000 / s["spend"] if s["spend"] else 0
            for ln in mine:  # spread their figure over their lines by spend, so the totals stay traceable per line
                ln.update(kg=ln["qty"] * share, factor=round(share, 6), basis="supplier",
                          factor_src=f"{name}'s own figure: {float(g['t']):g} tCO2e for this spend, given by {g.get('by') or 'the team'}"
                                     + (f" on {g['at'][:10]}" if g.get("at") else ""),
                          formula=f"£{ln['qty']:,.2f} × {share:.4g} kgCO2e per £ (from {name}'s own figure) ÷ 1000")
            s.update(kg=float(g["t"]) * 1000, basis="supplier", by=g.get("by"))
    total = sum(s["spend"] for s in sups.values()) or 1
    ranked = sorted(sups.values(), key=lambda s: -s["spend"])
    run = 0.0
    for s in ranked:
        s["share"] = s["spend"] / total
        run += s["share"]
        s["t"] = round(s["kg"] / 1000, 2)
        s["top"] = run - s["share"] < 0.8  # the suppliers making up 80% of spend: where to ask first
        s["ask"] = None if s["basis"] == "supplier" else {
            "to": f"{s['name']} (account manager)",
            "text": (f"Hi, we're measuring the emissions from what we buy. We spent £{s['spend']:,.0f} with you last year. "
                     "Could you share the emissions for our share of your business (tCO2e), or your company's total emissions and revenue "
                     "so we can work it out? If you report to CDP or publish a carbon report, a link is perfect. Thanks.")}
    return {"lines": lines, "suppliers": ranked, "left_out": left, "unmatched": unmatched,
            "spend": round(sum(s["spend"] for s in ranked), 2), "source": {"name": SPEND_SRC, "url": _F["url"], "file": _F["file"], "caveat": CAVEAT}}


def _date(v: str) -> Optional[datetime]:
    v = (v or "").strip()
    for text in (v, v[:10]):
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%d %b %Y", "%d %B %Y"):
            try:
                return datetime.strptime(text, fmt)
            except ValueError:
                continue
    return None


def workforce(files: Dict[str, str], sites: List[str], year: Optional[int]) -> Optional[Dict[str, Any]]:
    """Headcount, FTE, gender, contracts, leavers and safety, as CSRD ESRS S1 asks for them, from HR exports."""
    people, incidents, src = [], [], []
    for file, k in kinds(files).items():
        rows = read_csv(files[file])
        if k == "people":
            src.append(file)
            for i, r in enumerate(rows, start=2):
                g = (r.get(_col(r, ("Gender", "Sex")) or "") or "").strip().lower()
                g = "female" if g.startswith(("f", "w")) else "male" if g.startswith("m") else "not given" if (not g or "prefer" in g or "not" in g) else "other"
                site_raw = r.get(_col(r, ("Site", "Location", "Office")) or "") or ""
                people.append({"gender": g,
                               "fte": float(re.sub(r"[^\d.]", "", r.get(_col(r, ("FTE",)) or "") or "1") or 1),
                               "contract": "temporary" if re.search(r"temp|fixed|contract", (r.get(_col(r, ("Contract", "Contract type")) or "") or "").lower()) else "permanent",
                               "start": _date(r.get(_col(r, ("Start date", "Start")) or "") or ""),
                               "leave": _date(r.get(_col(r, ("Leave date", "Leaving date", "End date", "Leaver date")) or "") or ""),
                               "site": canonical_site(site_raw, sites)[0] if site_raw and sites else None, "row": i, "file": file})
        elif k == "incidents":
            src.append(file)
            for i, r in enumerate(rows, start=2):
                t = (r.get(_col(r, ("Type", "Incident type", "Category")) or "") or "").lower()
                days = float(re.sub(r"[^\d.]", "", r.get(_col(r, ("Days lost", "Lost days")) or "") or "0") or 0)
                incidents.append({"lost_time": "lost" in t or days > 0, "near_miss": "near" in t, "days": days, "row": i, "file": file,
                                  "raw": ",".join(str(v) for v in r.values()), "fatal": "fatal" in t})
    if not people and not incidents:
        return None
    y = year or max([p["start"].year for p in people if p["start"]] or [datetime.now().year])
    end, start = datetime(y, 12, 31), datetime(y, 1, 1)
    at_end = [p for p in people if not p["leave"] or p["leave"] > end]
    leavers = [p for p in people if p["leave"] and start <= p["leave"] <= end]
    at_start = [p for p in people if (not p["start"] or p["start"] < start) and (not p["leave"] or p["leave"] >= start)]
    avg = (len(at_start) + len(at_end)) / 2 or 1
    by = lambda key: {k: sum(1 for p in at_end if p[key] == k) for k in sorted({p[key] for p in at_end})}
    return {"year": y, "headcount": len(at_end), "fte": round(sum(p["fte"] for p in at_end), 1), "gender": by("gender"), "contract": by("contract"),
            "by_site": {k: v for k, v in by("site").items() if k}, "leavers": len(leavers), "turnover": round(len(leavers) / avg, 3) if people else None,
            "incidents": len(incidents), "lost_time": sum(1 for x in incidents if x["lost_time"]), "near_misses": sum(1 for x in incidents if x["near_miss"]),
            "days_lost": sum(x["days"] for x in incidents), "fatalities": sum(1 for x in incidents if x["fatal"]), "files": src,
            "method": f"Headcount and FTE on 31 December {y}; turnover = leavers in {y} ÷ average of headcount on 1 January and 31 December."}


def interval(files: Dict[str, str], sites: List[str], price: float, factor: float) -> List[Dict[str, Any]]:
    """Half-hourly electricity → how much runs out of hours, and how much of that looks avoidable, per meter."""
    out = []
    for file, k in kinds(files).items():
        if k != "interval":
            continue
        rows = read_csv(files[file])
        if not rows:
            continue
        tcol = _col(rows[0], ("Timestamp", "Datetime", "Date time", "Interval start", "Reading time"))
        kcol = next((c for c in rows[0] if c and ("kwh" in c.lower() or c == "Usage")), None)
        scol = _col(rows[0], ("Site", "Location", "Meter", "MPAN"))
        pts = []
        for r in rows:
            v = parse_money(str(r.get(kcol) or ""))
            t = str(r.get(tcol) or "").strip().replace("T", " ")[:16]
            try:
                ts = datetime.strptime(t, "%Y-%m-%d %H:%M")
            except ValueError:
                try:
                    ts = datetime.strptime(t, "%d/%m/%Y %H:%M")
                except ValueError:
                    continue
            if v is not None:
                pts.append((ts, v))
        if len(pts) < 48 * 7:
            continue  # under a week says little about a building's habits
        raw_site = next((str(r.get(scol)) for r in rows if scol and r.get(scol)), "")
        site = canonical_site(raw_site, sites)[0] if raw_site and sites else None
        working = lambda ts: ts.weekday() < 5 and 7 <= ts.hour < 19
        total = sum(v for _, v in pts)
        ooh = sum(v for ts, v in pts if not working(ts))
        nights: Dict[Any, float] = {}
        for ts, v in pts:
            if ts.hour < 5:
                nights[ts.date()] = nights.get(ts.date(), 0) + v
        n = sorted(nights.values())
        days = (max(ts for ts, _ in pts) - min(ts for ts, _ in pts)).days + 1
        if len(n) < 5:
            continue
        typical_kw = statistics.median(n) / 5      # five night hours
        best_kw = n[max(0, int(len(n) * 0.1) - 1)] / 5   # the quietest tenth of nights: what this building can already do
        hours_out = 8760 - 52 * 5 * 12                # out-of-hours hours in a year (outside 07:00-19:00 weekdays)
        avoid = max(0.0, (typical_kw - best_kw) * hours_out)
        out.append({"end": max(ts for ts, _ in pts).isoformat(), "file": file, "site": site or raw_site or None, "days": days, "points": len(pts), "kwh": round(total),
                    "ooh_share": round(ooh / total, 3) if total else 0, "night_kw": round(typical_kw, 1), "best_night_kw": round(best_kw, 1),
                    "avoidable_kwh": round(avoid), "avoidable_gbp": round(avoid * price), "avoidable_t": round(avoid * factor / 1000, 1),
                    "method": (f"{len(pts):,} half-hourly readings over {days} days. Out of hours = outside 07:00-19:00 on weekdays. "
                               f"Night load = median kW between 00:00 and 05:00 ({typical_kw:.1f} kW); the quietest tenth of nights ran at {best_kw:.1f} kW. "
                               f"Avoidable = the difference × {hours_out:,} out-of-hours hours a year.")})
    # Two sources for one site (an old export and a live feed): the most recent data speaks for it.
    latest: Dict[str, Dict[str, Any]] = {}
    for m in out:
        k = (m["site"] or m["file"]).lower()
        if k not in latest or m["end"] > latest[k]["end"]:
            latest[k] = m
    return list(latest.values())
