"""Turn messy energy bills into clean, traceable monthly records."""
from __future__ import annotations

import csv
import difflib
import io
import re
from statistics import median
from typing import Dict, List, Optional, Tuple

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
               "August", "September", "October", "November", "December"]
ABBREVIATIONS = {"mcr": "manchester", "lds": "leeds", "w/h": "warehouse", "head office": "hq"}


# Column names vary between suppliers and spreadsheets; map the common ones onto ours.
COLUMNS = {
    "Site": ["site", "site name", "location", "building", "property", "premises"],
    "Period": ["period", "month", "billing period", "bill period", "date", "bill date"],
    "Fuel": ["fuel", "utility", "energy type", "supply", "meter type", "commodity"],
    "Usage": ["usage", "consumption", "kwh", "quantity", "units used", "amount used"],
    "Unit": ["unit", "units", "uom"],
    "Cost (£)": ["cost (£)", "cost", "cost £", "amount", "amount (£)", "total", "total (£)", "charge", "£"],
    "Notes": ["notes", "note", "comments", "comment"],
    "Type": ["type", "site type", "use"],
    "Floor area (m2)": ["floor area (m2)", "floor area", "area", "area (m2)", "gia", "gia (m2)", "floor area m2", "sqm"],
    "Heating": ["heating", "heating system", "heat source"],
    "Lighting": ["lighting", "lights"],
    "Tenure": ["tenure", "owned/leased", "ownership"],
    "Usable roof (m2)": ["usable roof (m2)", "usable roof", "roof area", "roof (m2)", "roof"],
    "Annual electricity (kWh)": ["annual electricity (kwh)", "annual electricity", "electricity kwh/yr", "electricity (kwh/yr)", "electricity kwh"],
    "Annual gas (kWh)": ["annual gas (kwh)", "annual gas", "gas kwh/yr", "gas (kwh/yr)", "gas kwh"],
}
_ALIAS = {alias: canon for canon, names in COLUMNS.items() for alias in names}


def read_csv(text: str) -> List[Dict[str, str]]:
    text = text.strip().lstrip("\ufeff").replace("\x00", "")
    first = text.split("\n", 1)[0]
    delim = max([",", ";", "\t", "|"], key=first.count)  # European exports use ; and some use tabs
    rows = list(csv.DictReader(io.StringIO(text), delimiter=delim if first.count(delim) else ","))
    out = []
    for r in rows:
        d = {}
        for k, v in r.items():
            if k is None:  # more cells than headers (an unquoted "1,234"): keep them in the row text, not as a column
                continue
            key = _ALIAS.get(" ".join(k.lower().split()), k.strip())
            if key not in d or not d[key]:
                d[key] = v if isinstance(v, str) else ""
        out.append(d)
    return out


def classify(files: Dict[str, str]):
    """Sort uploaded files by what is in them, not by name: sites list, bills, or free-text notes."""
    sites, bills, notes, unknown = [], {}, {}, []
    for name, text in files.items():
        # Sort by content: files read from PDFs, images or Excel keep their own name but hold CSV rows.
        first = text.lstrip("\ufeff").split("\n", 1)[0]
        rows = read_csv(text) if text.strip() and any(first.count(d) for d in (",", ";", "\t", "|")) else []
        head = set(rows[0].keys()) if rows else set()
        if not name.lower().endswith((".csv", ".tsv")) and "Site" not in head:
            notes[name] = text
            continue
        if "Site" in head and "Period" in head and head & {"Usage", "Cost (£)"}:
            bills[name] = text
        elif "Site" in head and head & {"Floor area (m2)", "Type", "Heating", "Lighting", "Tenure", "Annual electricity (kWh)", "Annual gas (kWh)"}:
            sites.append((name, text))
        else:
            unknown.append(name)
    return sites, bills, notes, unknown


def _expand(name: str) -> str:
    s = " ".join(name.lower().split())
    for short, full in ABBREVIATIONS.items():
        s = re.sub(rf"(?<![a-z]){re.escape(short)}(?![a-z])", full, s)
    return s


def canonical_site(raw: str, sites: List[str]) -> Tuple[Optional[str], float]:
    """Match a messy site label ('LDS warehouse', 'london hq ') to a known site."""
    s = _expand(raw)
    # A site written with its address ("Bristol Studio, 4 Harbour Row, Bristol") is still that site.
    for site in sorted(sites, key=len, reverse=True):
        if len(site) > 3 and re.match(rf"{re.escape(_expand(site))}\b", s):
            return site, 1.0
    best, score = None, 0.0
    for site in sites:
        r = difflib.SequenceMatcher(None, s, _expand(site)).ratio()
        if r > score:
            best, score = site, r
    return (best, score) if score >= 0.6 else (None, score)


def parse_period(raw: str) -> Optional[Tuple[int, int]]:
    """'Jan-25', '2025-02', '03/2025', 'April 2025' -> (year, month)."""
    s = raw.strip()
    m = re.fullmatch(r"([A-Za-z]{3})[A-Za-z]*[-\s](\d{2}|\d{4})", s)
    if m and m.group(1).lower() in MONTHS:
        y = int(m.group(2))
        return _ok(2000 + y if y < 100 else y, MONTHS.index(m.group(1).lower()) + 1)
    m = re.fullmatch(r"(\d{4})-(\d{1,2})", s)
    if m:
        return _ok(int(m.group(1)), int(m.group(2)))
    m = re.fullmatch(r"(\d{1,2})[/.-](\d{4})", s)
    if m:
        return _ok(int(m.group(2)), int(m.group(1)))
    m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})", s)   # UK day/month/year
    if m:
        y = int(m.group(3))
        return _ok(2000 + y if y < 100 else y, int(m.group(2)))
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?", s)          # ISO date
    if m:
        return _ok(int(m.group(1)), int(m.group(2)))
    return None


def _ok(y: int, m: int) -> Optional[Tuple[int, int]]:
    return (y, m) if 1 <= m <= 12 and 1990 <= y <= 2100 else None


def parse_fuel(raw: str) -> Optional[str]:
    s = raw.strip().lower()
    if re.search(r"gas oil|lpg|petroleum gas|propane|butane", s):
        return None  # other fuels, not mains gas: they are listed under "Also found", never counted as natural gas
    if s.startswith("elec"):
        return "electricity"
    if "gas" in s:
        return "gas"
    return None


def parse_money(raw: str) -> Optional[float]:
    s = (raw or "").replace("£", "").replace(",", "").strip()
    credit = bool(re.search(r"\bcr\b|credit", s, re.I)) or (s.startswith("(") and s.endswith(")"))
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    if not m:
        return None
    v = float(m.group())
    return -abs(v) if credit else v


# Gas meters often read in therms or cubic metres. 1 therm = 29.3071 kWh; 1 m³ ≈ 11.2 kWh
# (volume × 1.02264 correction × ~39.5 MJ/m³ calorific value ÷ 3.6), as on UK gas bills.
TO_KWH = {"kwh": 1.0, "mwh": 1000.0, "gwh": 1e6, "wh": 0.001, "therm": 29.3071, "therms": 29.3071, "m3": 11.2, "m³": 11.2}


def to_kwh(usage: str, unit: str) -> Optional[float]:
    u = (usage or "").replace(",", "").strip()
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?(?:e\d+)?)\s*([a-zA-Z³]*)", u)
    if not m:
        return None
    unit = (unit or m.group(2) or "kwh").strip().lower()
    return float(m.group(1)) * TO_KWH.get(unit, 1.0)


def clean_bills(texts, sites: List[str], file: str = "energy_bills.csv", fallback_prices: Optional[Dict[str, float]] = None):
    """texts: one CSV, or {file name: CSV} for several bill exports merged together.
    Returns (records, issues). Every record keeps its source row and what was done to it."""
    records, issues = [], []
    seen = {}
    if isinstance(texts, str):
        texts = {file: texts}
    rows = [(f, i, row) for f, t in texts.items() for i, row in enumerate(read_csv(t), start=2)]  # row 1 is the header
    for file, i, row in rows:
        raw = ", ".join(v for v in row.values() if v)
        src = {"file": file, "row": i, "raw": raw}
        steps = []
        site, score = canonical_site(row.get("Site", ""), sites)
        if not site:
            issues.append({"level": "error", "text": f"Row {i}: unknown site '{row.get('Site')}', skipped", "source": src})
            continue
        if row.get("Site", "").strip() != site:
            steps.append(f"Site '{row['Site'].strip()}' → {site}")
        period = parse_period(row.get("Period", ""))
        if not period:
            issues.append({"level": "error", "text": f"Row {i}: unreadable period '{row.get('Period')}', skipped", "source": src})
            continue
        steps.append(f"Period '{row.get('Period')}' → {MONTH_NAMES[period[1]-1]} {period[0]}")
        fuel = parse_fuel(row.get("Fuel", ""))
        unit = row.get("Unit", "")
        stated = row.get("Fuel", "").strip()
        if not fuel and stated:
            what = "water isn't energy" if "water" in stated.lower() else f"“{stated}” isn't covered yet (electricity and gas only)"
            if not any(x.get("fuelnote") == (file, stated.lower()) for x in issues):
                issues.append({"level": "error", "fuelnote": (file, stated.lower()), "source": src,
                               "text": f"{file}: rows for {stated} left out of the energy figures; {what}. They're listed under Also found"})
            continue
        if not fuel:
            hint = f"{unit} {file}".lower()
            fuel = "gas" if re.search(r"gas|therm|m3|m³", hint) else "electricity"
            guessed = bool(re.search(r"elec|gas|therm|m3|m³", hint))
            steps.append(f"Fuel not stated; {'taken from the ' + ('unit' if re.search(r'therm|m3|m³', unit.lower()) else 'file name') if guessed else 'assumed'}: {fuel}")
            if not guessed and not any(x.get("fuelnote") == file for x in issues):
                issues.append({"level": "missing", "fuelnote": file, "source": src,
                               "text": f"{file}: no fuel column, so its readings are treated as electricity. Add a Fuel column (electricity or gas) if any are gas."})
        kwh = to_kwh(row.get("Usage", ""), unit)
        if kwh is not None and unit.strip().lower() not in ("", "kwh"):
            steps.append(f"{row['Usage']} {unit.strip()} → {kwh:,.0f} kWh")
        cost = parse_money(row.get("Cost (£)", ""))
        if (kwh is not None and kwh < 0) or (cost is not None and cost < 0):
            issues.append({"level": "error", "text": f"Row {i}: a credit or negative reading for {site}, left out", "source": src})
            continue
        if kwh is not None and kwh > 20_000_000:
            issues.append({"level": "error", "text": f"Row {i}: {kwh:,.0f} kWh in one month for {site} can't be right, left out. Check the unit or the figure.", "source": src})
            continue
        if kwh is None and cost is None:
            issues.append({"level": "error", "text": f"Row {i}: no usage or cost for {site}, skipped", "source": src})
            continue
        key = (site, period, fuel, kwh, cost)
        if key in seen:
            f0, i0 = seen[key]
            where = f"row {i0}" if f0 == file else f"{f0} row {i0}"
            issues.append({"level": "fixed", "text": f"{'' if len(texts) == 1 else file + ' '}Row {i}: duplicate of {where} ({site}, {MONTH_NAMES[period[1]-1]}), removed", "source": src})
            continue
        seen[key] = (file, i)
        records.append({"site": site, "year": period[0], "month": period[1], "fuel": fuel,
                        "kwh": kwh, "cost": cost, "confidence": 1.0, "source": src,
                        "steps": steps, "note": row.get("Notes", "").strip()})

    # Unit prices per fuel tell us when a reading is missing or implausible.
    for fuel in ("electricity", "gas"):
        prices = [r["cost"] / r["kwh"] for r in records if r["fuel"] == fuel and r["kwh"] and r["cost"]]
        typical = bool(prices)
        if not prices:
            # No bill gives both kWh and cost, so the bills can't tell us a price: use the UK average.
            if not (fallback_prices or {}).get(fuel) or not any(r["fuel"] == fuel and r["kwh"] is None for r in records):
                continue
            prices = [fallback_prices[fuel]]
        p = median(prices)
        for r in records:
            if r["fuel"] != fuel or r["cost"] is None:
                continue
            label = f"{r['site']}, {MONTH_NAMES[r['month']-1]} {fuel}"
            if r["kwh"] is None:
                r["kwh"] = r["cost"] / p
                r["confidence"] = 0.6
                r["steps"].append(f"No kWh on the bill: £{r['cost']:,.2f} ÷ £{p:.3f}/kWh "
                                  + ("(the price on your other bills)" if typical else "(UK average business price; no bill gave its own)")
                                  + f" = {r['kwh']:,.0f} kWh")
                issues.append({"level": "estimated", "text": f"{label}: no kWh on the bill, usage worked out from the £{r['cost']:,.2f} cost"
                                                             + ("" if typical else " at the UK average price, so treat it as rough"), "source": r["source"],
                               "key": {"site": r["site"], "month": r["month"], "fuel": fuel}, "kwh": round(r["kwh"]),
                               "ask": {"to": "Energy supplier or bill payer",
                                       "text": f"Hi, the {MONTH_NAMES[r['month']-1]} {fuel} bill for {r['site']} was estimated, with no meter reading. "
                                               f"Could you send the actual reading, or a photo of the meter? We have used about {r['kwh']:,.0f} kWh worked out from the cost for now. Thanks."}})
            elif r["kwh"] and r["cost"] and not (p / 4 < r["cost"] / r["kwh"] < p * 4):
                bad = r["kwh"]
                r["kwh"] = r["cost"] / p
                r["confidence"] = 0.5
                r["steps"].append(f"Reading {bad:,.0f} kWh implies £{r['cost']/bad:.3f}/kWh vs typical £{p:.3f}; corrected to {r['kwh']:,.0f} kWh")
                issues.append({"level": "fixed", "text": f"{label}: reading looks ~{bad / r['kwh']:.0f}× too high (likely a typo), corrected from the bill amount", "source": r["source"],
                               "key": {"site": r["site"], "month": r["month"], "fuel": fuel}, "kwh": round(r["kwh"]),
                               "ask": {"to": "Facilities, " + r["site"],
                                       "text": f"Hi, the {MONTH_NAMES[r['month']-1]} {fuel} reading for {r['site']} shows {bad:,.0f} kWh, about {bad / r['kwh']:.0f} times what the bill amount suggests. "
                                               f"Could you check the meter or the bill? We have used {r['kwh']:,.0f} kWh for now. Thanks."}})
    return records, issues


def unit_prices(records) -> Dict[str, float]:
    out = {}
    for fuel in ("electricity", "gas"):
        prices = [r["cost"] / r["kwh"] for r in records if r["fuel"] == fuel and r["kwh"] and r["cost"] and r["confidence"] == 1.0]
        out[fuel] = round(median(prices), 4) if prices else 0.0
    return out


def extract_readings_offline(text: str, sites: List[str], file: str):
    """Rules-based fallback for pulling meter readings out of prose, used when no AI key is set."""
    out = []
    # Whose readings: the site named in the same line, else in the subject, else the first one the text mentions.
    named = lambda t: next((s for s in sites if s.split()[0].lower() in t.lower()), None)
    subject = next((l for l in text.splitlines() if l.lower().startswith("subject:")), "")
    default = named(subject) or (named(text) if "gas" in text.lower() else None)
    pattern = (r"(January|February|March|April|May|June|July|August|September|October|November|December"
               r"|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b[^.\d]{0,40}?([\d,]{3,})\s*kWh")
    for i, line in enumerate(text.splitlines(), start=1):
        matches = list(re.finditer(pattern, line))
        for j, m in enumerate(matches):
            month = MONTHS.index(m.group(1)[:3].lower()) + 1
            kwh = float(m.group(2).replace(",", ""))
            # Hedging words only count for the clause about this reading, up to the next one.
            clause = line[m.start(): matches[j + 1].start() if j + 1 < len(matches) else len(line)]
            rough = bool(re.search(r"about|rough|approx|blurry|estimate", clause, re.I))
            out.append({"site": named(line) or default, "month": month, "fuel": "gas", "kwh": kwh,
                        "confidence": 0.6 if rough else 0.85,
                        "quote": re.sub(r"\s+and\s*$", "", clause).strip(" ,"),
                        "source": {"file": file, "row": i, "raw": line.strip()}})
    return out
