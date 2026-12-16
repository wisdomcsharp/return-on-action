"""Also found: what the files say beyond the energy plan, turned into items someone can triage.

Water bills, fleet fuel, refrigerant top-ups, waste, travel and supplier notes are not counted in the energy
figures (there are no defensible numbers for them yet), but they are not thrown away either. Each becomes a card:
what was found, where it came from (file, row or the exact words), who should own it, and a drafted message.

Rows and tables are summarised by rules, so their figures are exact. Free text (emails, notes, documents) is read
by the AI when it is on; every card it writes must quote its source word for word and use no number that isn't
in that source, or it is dropped. With the AI off, sentences are matched by keyword instead.
"""
from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from typing import Any, Dict, List, Optional

from . import llm
from .clean import canonical_site, classify, parse_fuel, parse_money, read_csv

# category, what to look for, who usually owns it, scope, and why it matters (no figures: there are none to stand behind)
CATEGORIES = [
    ("Other fuels", r"heating oil|kerosene|burning oil|\blpg\b|propane|gas oil|red diesel|biomass|wood pellet", "Facilities manager", "Scope 1",
     "Fuel burned on site is Scope 1, so the footprint above is short by this amount until it is counted."),
    ("Refrigerants", r"refrigerant|f-?gas|\br-?(?:410a|32|404a|134a|407c|22)\b|re-?gass|chiller|air[- ]?con\w*[^.]{0,40}(?:leak|top|gas)", "Facilities manager", "Scope 1",
     "Refrigerant leaks are Scope 1 and often larger than expected: a few kilos of common air-con gas can equal tonnes of CO2e."),
    ("Fleet", r"diesel|petrol|fuel card|\bvans?\b|vehicles?|fleet|mileage|\blitres?\b|forklift", "Fleet manager", "Scope 1",
     "Fuel for company vehicles is Scope 1, and fleets are often the quickest cut after buildings."),
    ("Water", r"\bwater\b|sewer|wastewater|\bm3\b|m³|cubic met", "Facilities manager", "Scope 3",
     "Water supply and treatment are Scope 3; use per site is also a quick way to spot leaks."),
    ("Waste", r"\bwaste\b|recycl|landfill|\bskips?\b|general refuse|food waste|tonnes? collected", "Facilities manager", "Scope 3",
     "Waste is Scope 3, and contractors can usually give tonnage by stream for free."),
    ("Travel", r"flights?\b|\bflew\b|\brail\b|\btrains?\b|hotel|business travel|taxis?\b|air miles", "Finance lead", "Scope 3",
     "Business travel is Scope 3 and is usually in the expenses system already."),
    ("Suppliers", r"supplier|procure|purchas|packaging|plastics?\b|tender|contract(?:or)? renewal", "Procurement lead", "Scope 3",
     "Purchased goods are usually the largest part of Scope 3, and supplier questions take months, so they are worth starting early."),
]
CAT = {c[0]: c for c in CATEGORIES}


def category(text: str) -> Optional[str]:
    t = text.lower()
    for name, rx, *_ in CATEGORIES:
        if re.search(rx, t):
            return name
    return None


def _id(*parts) -> str:
    return hashlib.md5("|".join(map(str, parts)).encode()).hexdigest()[:10]


def _num(v) -> Optional[float]:
    m = re.search(r"-?\d+(?:\.\d+)?", str(v or "").replace(",", ""))
    return float(m.group()) if m else None


def _card(cat: str, title: str, detail: str, sites: List[str], source: Dict, origin: str, mode: str,
          next_step: str = "", message: str = "", quote: str = "", owner: str = "") -> Dict[str, Any]:
    _, _, own, scope, why = CAT[cat]
    owner = owner or own
    return {"id": _id(cat, source.get("file"), quote or title), "category": cat, "scope": scope, "title": title, "detail": detail,
            "why": why, "sites": sites, "owner": owner, "next_step": next_step, "source": source, "quote": quote,
            "draft": {"to": owner, "text": message} if message else None, "origin": origin, "mode": mode, "status": None}


def _rows_cards(bill_files: Dict[str, str], unknown: Dict[str, str], site_names: List[str], areas: Dict[str, float]) -> List[Dict]:
    """Rows in bill exports that aren't electricity or gas, and tables the energy reader didn't recognise."""
    groups: Dict[tuple, Dict[str, Any]] = {}
    for file, text in bill_files.items():
        for i, r in enumerate(read_csv(text), start=2):
            stated = (r.get("Fuel") or "").strip()
            if not stated or parse_fuel(stated):
                continue
            cat = category(f"{stated} {r.get('Unit', '')} {r.get('Notes', '')}")
            if not cat:
                continue
            g = groups.setdefault((cat, file), {"rows": 0, "qty": defaultdict(float), "cost": 0.0, "sites": defaultdict(float),
                                                "first": i, "raw": ",".join(str(v) for v in r.values()), "stated": stated})
            site = canonical_site(r.get("Site", ""), site_names)[0] or " ".join((r.get("Site") or "").split())
            q, unit = _num(r.get("Usage")), (r.get("Unit") or "").strip() or "units"
            g["rows"] += 1
            if q is not None and q > 0:
                g["qty"][unit] += q
                g["sites"][site] += q
            elif site:
                g["sites"][site] += 0
            c = parse_money(r.get("Cost (£)", ""))
            g["cost"] += c if c and c > 0 else 0

    cards = []
    for (cat, file), g in groups.items():
        sites = [s for s in g["sites"] if s]
        qty = "; ".join(f"{v:,.0f} {u}" for u, v in g["qty"].items())
        bits = [f"{g['rows']} row{'s' if g['rows'] != 1 else ''}"] + ([qty] if qty else []) + ([f"£{g['cost']:,.0f}"] if g["cost"] else [])
        detail = f"{file} has {cat.lower()} data for {len(sites)} site{'s' if len(sites) != 1 else ''} ({', '.join(bits)}). It is kept here, not in the energy figures."
        # Connect it to the sites list: use per m² shows which site to look at first.
        per = {s: q / areas[s] for s, q in g["sites"].items() if areas.get(s) and q > 0}
        if len(per) >= 2 and len(g["qty"]) == 1:
            top = max(per, key=per.get)
            rest = sorted(v for s, v in per.items() if s != top)
            mid = rest[len(rest) // 2]
            if mid and per[top] >= 1.8 * mid:
                detail += f" {top} uses {per[top] / mid:.1f}× as much per m² as the next site: worth checking for a leak or a meter fault first."
        where = ", ".join(sites) if len(sites) <= 2 else f"{len(sites)} sites"
        title = (f"{g['stated']} at {where}: not counted in Scope 1 yet" if CAT[cat][3] == "Scope 1"
                 else f"{cat} bills for {where}, outside the plan")
        step = (f"Decide whether {cat.lower()} joins this year's reporting, and ask for any sites that are missing."
                if CAT[cat][3] == "Scope 3" else f"Count this {cat.lower()} in Scope 1: it is direct emissions, so the disclosure is incomplete without it.")
        msg = (f"Hi, I'm putting together our sustainability figures. I have {cat.lower()} records for {', '.join(sites) or 'some sites'} from {file}. "
               f"Could you confirm they are complete for the year, and tell me about any site that isn't listed? Thanks.")
        cards.append(_card(cat, title, detail, sites, {"file": file, "row": g["first"], "raw": g["raw"]}, "data", "rules", step, msg))

    for file, text in unknown.items():
        cat = category(text[:4000])
        if not cat:
            continue
        rows = read_csv(text)
        first = text.strip().split("\n")[:2]
        cards.append(_card(cat, f"{cat}: {file} wasn't used in the energy figures",
                           f"{file} has {len(rows)} row{'s' if len(rows) != 1 else ''} of what looks like {cat.lower()} data. It is kept here so it can be added to reporting.",
                           [], {"file": file, "row": 1, "raw": "\n".join(first)}, "data", "rules",
                           f"Check what {file} covers and whether it belongs in this year's reporting.",
                           f"Hi, I found {file} among our files. Could you tell me what period and sites it covers, and whether it is complete? Thanks."))
    return cards


_ENERGY = re.compile(r"\b(gas|electric\w*|kwh|meters?|boilers?|bills?|lighting|heat pump)\b", re.I)
_HEADER = re.compile(r"^\s*(from|to|cc|subject|date|sent)\s*:", re.I)


def _sentences(text: str) -> List[str]:
    lines = [l for l in text.split("\n") if not _HEADER.match(l)]
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", "\n".join(lines)) if len(s.strip()) > 20]


def _site_in(text: str, sites: List[Dict]) -> List[str]:
    t = text.lower()
    return [s["name"] for s in sites if s["name"].split()[0].lower() in t]


def _note_cards_rules(notes: Dict[str, str], sites: List[Dict]) -> List[Dict]:
    cards, seen = [], set()
    for file, text in notes.items():
        for sent in _sentences(text):
            cat = category(sent)
            if cat and cat not in ("Other fuels", "Refrigerants") and _ENERGY.search(sent):
                continue  # "the supplier changed portals" in an email about gas bills is about energy, not suppliers
            if not cat or (cat, file) in seen:
                continue
            seen.add((cat, file))
            cards.append(_card(cat, f"{cat}: raised in {file}", f"“{sent}”", _site_in(sent, sites),
                               {"file": file, "raw": sent}, "note", "rules",
                               f"Ask the {CAT[cat][2].lower()} what records exist for this, so it can be counted.", quote=sent))
    return cards


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("“", '"').replace("”", '"')).strip().lower()


AI_PROMPT = (
    "You triage a UK company's sustainability material that falls OUTSIDE its electricity and gas plan: water, waste, vehicle "
    "fuel, heating oil or LPG, refrigerants, business travel, suppliers. Reply as JSON: "
    '{"cards":[{"category":"Other fuels"|"Refrigerants"|"Fleet"|"Water"|"Waste"|"Travel"|"Suppliers","title":"under 12 words",'
    '"detail":"one or two sentences: what was found and why it matters","sites":["site names from the list"],"owner":"a role, e.g. Fleet manager",'
    '"next_step":"one sentence","message":"a short, polite message to the owner asking for what is needed","file":"the file it came from",'
    '"quote":"the exact words from that file, copied character for character"}]}. '
    "Rules: only use what the material says. Never add a number that isn't in the quote. Skip anything about electricity or gas use, "
    "boilers, lighting or anything the energy plan already covers. At most 5 cards; an empty list is fine."
)


def _note_cards_ai(notes: Dict[str, str], sites: List[Dict], plan: List[str]) -> Optional[List[Dict]]:
    from .graph import numbers_ok  # late import: graph imports this module
    body = (f"Sites: {', '.join(s['name'] for s in sites)}\nThe energy plan already covers: {'; '.join(plan) or 'nothing yet'}\n\n"
            + "\n\n".join(f"### File: {f}\n{t[:6000]}" for f, t in notes.items()))
    out = llm.json_call(AI_PROMPT, body)
    if not isinstance(out, dict) or not isinstance(out.get("cards"), list):
        return None
    names = {s["name"] for s in sites}
    cards = []
    for c in out["cards"][:5]:
        if not isinstance(c, dict) or c.get("category") not in CAT or c.get("file") not in notes:
            continue
        quote = str(c.get("quote") or "").strip()
        if len(quote) < 8 or _norm(quote) not in _norm(notes[c["file"]]):
            continue  # it must be able to show where it read this
        allowed = [float(x.replace(",", "")) for x in re.findall(r"\d[\d,]*(?:\.\d+)?", quote)]
        words = " ".join(str(c.get(k) or "") for k in ("title", "detail", "next_step", "message"))
        if not numbers_ok(words, allowed):
            continue  # a figure that isn't in its source
        cards.append(_card(c["category"], str(c.get("title") or c["category"])[:120], str(c.get("detail") or ""),
                           [s for s in (c.get("sites") or []) if s in names], {"file": c["file"], "raw": quote}, "note", "ai",
                           str(c.get("next_step") or ""), str(c.get("message") or ""), quote, str(c.get("owner") or "")))
    return cards


def uncover(files: Dict[str, str], sites: List[Dict], actions: List[Dict], feedback: List[Dict], acts: Optional[List[Dict]] = None):
    site_files, bill_files, notes, unknown_names = classify(files)
    from .wider import kinds  # ledgers, HR files and half-hourly data are read by wider.py, not left as leads
    own = kinds(files)
    unknown = {n: files[n] for n in unknown_names if n not in own}
    names, areas = [s["name"] for s in sites], {s["name"]: s.get("area") or 0 for s in sites}
    cards = _rows_cards(bill_files, unknown, names, areas)
    mode = "rules"
    if notes:
        ai = _note_cards_ai(notes, sites, sorted({f"{a['name']} at {a['site']}" for a in actions})) if llm.enabled() else None
        if ai is not None:
            cards += ai
            mode = "ai"
        else:
            cards += _note_cards_rules(notes, sites)
    # Rows that were counted (activity.py) turn their card from a lead into a figure: what was counted, and where.
    for c in cards:
        if c["origin"] != "data":
            continue
        mine = [a for a in acts or [] if a["source"]["file"] == c["source"]["file"] and a["cat"] in (c["category"], "Fleet", "Other fuels")
                and (a["cat"] == c["category"] or c["category"] in ("Fleet", "Other fuels"))]
        if mine:
            t = sum(a["kg"] for a in mine) / 1000
            scope = mine[0]["scope"]
            c["counted_t"] = round(t, 2)
            c["counted_ev"] = [a["ev"] for a in mine if a.get("ev")]
            c["title"] = f"{c['category']}: {t:,.1f} tCO2e counted in Scope {scope}, from {c['source']['file']}"
            c["detail"] = c["detail"].replace("It is kept here, not in the energy figures.", "").replace("It is kept here so it can be added to reporting.", "").strip() \
                + f" {len(mine)} row{'s' if len(mine) != 1 else ''} counted with DESNZ 2025 factors" + (f"; it is in the Scope {scope} total." if scope == 1 else "; reported as Scope 3, beside the Scope 1 and 2 total.")
            c["next_step"] = "Check the records cover the whole year and every site, then send any that are missing."
    # A mention in an email ("the vans at Leeds…") is answered once records for that category are counted.
    for c in cards:
        if c["origin"] == "note":
            files_ = sorted({a["source"]["file"] for a in acts or [] if a["cat"] == c["category"]})
            if files_:
                c["counted_by"] = files_
                c["detail"] += f" Records for this are counted from {', '.join(files_)}."
    status = {f["card"]: f for f in feedback if f.get("type") == "triage"}
    for c in cards:
        if c["id"] in status:
            c["status"] = status[c["id"]].get("status")
            c["by"] = status[c["id"]].get("by")
    return cards, mode
