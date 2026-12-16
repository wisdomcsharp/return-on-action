"""Everything beyond electricity and gas that can be counted: other fuels, vehicles, refrigerants, water, waste, travel.

Rows come from any table in the upload (bill exports with a non-energy fuel, fuel-card exports, refrigerant logs,
waste registers, travel exports, and tables the AI read out of PDFs or photos). Each row is matched to one factor
from the UK government's 2025 conversion factors (full set), and every factor below names the sheet and row it was
read from, so it can be checked. A row that can't be matched to a factor and a unit is left as a lead, not guessed.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from .clean import canonical_site, classify, parse_fuel, parse_money, read_csv

SRC = "DESNZ GHG conversion factors 2025, full set"

# key: label, category, scope, factors per unit (kgCO2e), and where each was read.
F: Dict[str, Dict[str, Any]] = {
    # Fuels (sheet "Fuels"). kWh are gross CV, used to report energy for SECR.
    "diesel": {"label": "Diesel (average biofuel blend)", "cat": "Other fuels", "scope": 1, "per": {"litres": 2.57082, "kwh": 0.24411}, "src": "Fuels, rows 72 and 74"},
    "petrol": {"label": "Petrol (average biofuel blend)", "cat": "Fleet", "scope": 1, "per": {"litres": 2.06916, "kwh": 0.21956}, "src": "Fuels, rows 96 and 98"},
    "gas_oil": {"label": "Gas oil (red diesel)", "cat": "Other fuels", "scope": 1, "per": {"litres": 2.75541, "kwh": 0.2565}, "src": "Fuels, rows 84 and 86"},
    "burning_oil": {"label": "Burning oil (heating oil, kerosene)", "cat": "Other fuels", "scope": 1, "per": {"litres": 2.54016, "kwh": 0.24677}, "src": "Fuels, rows 68 and 70"},
    "lpg": {"label": "LPG", "cat": "Other fuels", "scope": 1, "per": {"litres": 1.55713, "kwh": 0.2145}, "src": "Fuels, rows 36 and 38"},
    "propane": {"label": "Propane", "cat": "Other fuels", "scope": 1, "per": {"litres": 1.54358, "kwh": 0.2141}, "src": "Fuels, rows 52 and 54"},
    # Company vehicles by distance, fuel not known (sheets "Delivery vehicles" and "Business travel- land", Unknown fuel column).
    "van": {"label": "Van up to 3.5 t, fuel not known", "cat": "Fleet", "scope": 1, "per": {"km": 0.2543, "miles": 0.40926}, "src": "Delivery vehicles, rows 32 and 33"},
    "car": {"label": "Average car, fuel not known", "cat": "Fleet", "scope": 1, "per": {"km": 0.16725, "miles": 0.26915}, "src": "Business travel- land, rows 53 and 54"},
    # Refrigerants (sheet "Refrigerant & other"), per kg leaked or topped up.
    "r410a": {"label": "R410A", "cat": "Refrigerants", "scope": 1, "per": {"kg": 1924}, "src": "Refrigerant & other, row 76"},
    "r32": {"label": "R32 (HFC-32)", "cat": "Refrigerants", "scope": 1, "per": {"kg": 677}, "src": "Refrigerant & other, row 24"},
    "r134a": {"label": "R134a (HFC-134a)", "cat": "Refrigerants", "scope": 1, "per": {"kg": 1300}, "src": "Refrigerant & other, row 28"},
    "r404a": {"label": "R404A", "cat": "Refrigerants", "scope": 1, "per": {"kg": 3943}, "src": "Refrigerant & other, row 64"},
    "r407c": {"label": "R407C", "cat": "Refrigerants", "scope": 1, "per": {"kg": 1624}, "src": "Refrigerant & other, row 69"},
    "r22": {"label": "R22 (HCFC-22)", "cat": "Refrigerants", "scope": 1, "per": {"kg": 1760}, "src": "Refrigerant & other, row 157"},
    # Water: supply plus treatment, as DESNZ advises reporting both (sheets "Water supply" row 18, "Water treatment" row 17).
    "water": {"label": "Mains water, supply and treatment", "cat": "Water", "scope": 3, "per": {"m3": 0.1913 + 0.17088},
              "src": "Water supply, row 18 (0.1913) + Water treatment, row 17 (0.17088)", "note": "assumes the water supplied goes back to the drains"},
    # Waste (sheet "Waste disposal"), per tonne, by where it goes.
    "waste_landfill": {"label": "Commercial and industrial waste to landfill", "cat": "Waste", "scope": 3, "per": {"tonnes": 520.5327}, "src": "Waste disposal, row 52 (landfill)"},
    "waste_efw": {"label": "Commercial and industrial waste, incineration with energy recovery", "cat": "Waste", "scope": 3, "per": {"tonnes": 4.68568}, "src": "Waste disposal, row 52 (incineration with energy recovery)"},
    "waste_recycled": {"label": "Mixed recycling (closed loop)", "cat": "Waste", "scope": 3, "per": {"tonnes": 4.68568}, "src": "Waste disposal, rows 74 and 88 (closed-loop)"},
    "food_ad": {"label": "Food waste, anaerobic digestion or composting", "cat": "Waste", "scope": 3, "per": {"tonnes": 8.98311}, "src": "Waste disposal, row 49"},
    "food_landfill": {"label": "Food waste to landfill", "cat": "Waste", "scope": 3, "per": {"tonnes": 700.30886}, "src": "Waste disposal, row 49 (landfill)"},
    # Business travel, per passenger km, flights including radiative forcing (sheets "Business travel- air" and "- land").
    "flight_domestic": {"label": "Flight, domestic (UK), average passenger", "cat": "Travel", "scope": 3, "per": {"km": 0.22928}, "src": "Business travel- air, row 23 (with RF)"},
    "flight_short": {"label": "Flight, short-haul, average passenger", "cat": "Travel", "scope": 3, "per": {"km": 0.12786}, "src": "Business travel- air, row 24 (with RF)"},
    "flight_long": {"label": "Flight, long-haul, average passenger", "cat": "Travel", "scope": 3, "per": {"km": 0.15282}, "src": "Business travel- air, row 27 (with RF)"},
    "flight_intl": {"label": "Flight, international (non-UK), average passenger", "cat": "Travel", "scope": 3, "per": {"km": 0.14253}, "src": "Business travel- air, row 32 (with RF)"},
    "rail": {"label": "National rail", "cat": "Travel", "scope": 3, "per": {"km": 0.03546}, "src": "Business travel- land, row 87"},
    "rail_intl": {"label": "International rail", "cat": "Travel", "scope": 3, "per": {"km": 0.00446}, "src": "Business travel- land, row 88"},
    "taxi": {"label": "Regular taxi", "cat": "Travel", "scope": 3, "per": {"km": 0.14861}, "src": "Business travel- land, row 71"},
    "bus": {"label": "Average local bus", "cat": "Travel", "scope": 3, "per": {"km": 0.10385}, "src": "Business travel- land, row 81"},
    "underground": {"label": "London Underground", "cat": "Travel", "scope": 3, "per": {"km": 0.0278}, "src": "Business travel- land, row 90"},
    "grey_car": {"label": "Own car on business, fuel not known", "cat": "Travel", "scope": 3, "per": {"km": 0.16725, "miles": 0.26915}, "src": "Business travel- land, rows 53 and 54"},
    "hotel_uk": {"label": "Hotel stay, UK", "cat": "Travel", "scope": 3, "per": {"nights": 10.4}, "src": "Hotel stay, row 22"},
    "hotel_london": {"label": "Hotel stay, London", "cat": "Travel", "scope": 3, "per": {"nights": 11.5}, "src": "Hotel stay, row 23"},
}

UNITS = [  # (pattern, unit, multiplier into that unit)
    (r"\bmillion litres\b|\bml\b", "m3", 1000.0), (r"\blitres?\b|\bltrs?\b|\bl\b", "litres", 1.0), (r"\bm3\b|m³|cubic", "m3", 1.0),
    (r"\bmwh\b", "kwh", 1000.0), (r"\bkwh\b", "kwh", 1.0), (r"\btonnes?\b|\btons?\b|\bt\b", "tonnes", 1.0), (r"\bkgs?\b|kilograms?", "kg", 1.0),
    (r"passenger[ .]?km|\bkm\b|kilomet", "km", 1.0), (r"\bmiles?\b|\bmi\b", "miles", 1.0), (r"nights?|room", "nights", 1.0),
]
QTY_COLS = re.compile(r"usage|quantity|qty|amount|volume|litres|tonnes|weight|\bkg\b|distance|miles|\bkm\b|nights|room nights|top[- ]?up", re.I)
SITE_COLS = ("Site", "Location", "Depot", "Building", "Premises")


def _unit(text: str) -> Optional[Tuple[str, float]]:
    t = text.lower()
    for rx, unit, mult in UNITS:
        if re.search(rx, t):
            return unit, mult
    return None


def _key(text: str, unit: str) -> Optional[str]:
    t = text.lower()
    for k in ("r410a", "r32", "r134a", "r404a", "r407c", "r22"):
        if re.search(rf"\br-?{k[1:]}\b|hfc-?{k[1:]}\b", t):
            return k
    if re.search(r"refrigerant|f-?gas|re-?gas", t) and unit == "kg":
        return None  # a refrigerant top-up without the gas named can't be given a factor
    if unit in ("km", "miles"):
        if re.search(r"flight|flew|\bair\b|airline|plane", t):
            return ("flight_domestic" if re.search(r"domestic|within the uk|uk to uk", t) else
                    "flight_long" if re.search(r"long[- ]?haul", t) else
                    "flight_intl" if re.search(r"non-uk|international", t) and not re.search(r"short", t) else "flight_short")
        if re.search(r"eurostar|international rail", t):
            return "rail_intl"
        if re.search(r"\brail\b|train", t):
            return "rail"
        if re.search(r"underground|\btube\b", t):
            return "underground"
        if re.search(r"taxi|\bcab\b|uber", t):
            return "taxi"
        if re.search(r"\bbus\b", t):
            return "bus"
        if re.search(r"\bvans?\b", t):
            return "van"
        if re.search(r"mileage claim|grey fleet|own car|expenses|personal car", t):
            return "grey_car"
        if re.search(r"\bcars?\b|pool car|company car|fleet|vehicle", t):
            return "car"
        return None
    if unit == "nights" or re.search(r"hotel", t):
        return "hotel_london" if "london" in t else "hotel_uk" if re.search(r"\buk\b|hotel", t) else None
    if unit in ("tonnes", "kg") and re.search(r"waste|recycl|landfill|skip|refuse|food|general|residual|incinerat|energy from waste|efw", t):
        food = re.search(r"food", t)
        if re.search(r"recycl|dmr|mixed dry", t):
            return "waste_recycled"
        if re.search(r"incinerat|energy from waste|efw|energy recovery", t):
            return "waste_efw" if not food else "food_ad"
        if food:
            return "food_landfill" if re.search(r"landfill", t) else "food_ad"
        return "waste_landfill"
    if unit == "m3" or re.search(r"\bwater\b", t):
        return "water" if re.search(r"water|sewer", t) or unit == "m3" else None
    for k, rx in [("gas_oil", r"gas oil|red diesel"), ("burning_oil", r"heating oil|kerosene|burning oil|28 ?sec"), ("lpg", r"\blpg\b|liquefied petroleum"),
                  ("propane", r"propane"), ("diesel", r"diesel|derv"), ("petrol", r"petrol|unleaded|gasoline")]:
        if re.search(rx, t):
            return k
    return None


def _num(v) -> Optional[float]:
    m = re.search(r"-?\d+(?:\.\d+)?", str(v or "").replace(",", ""))
    return float(m.group()) if m else None


def _row(r: Dict[str, str], file: str, sites: List[str]) -> Optional[Dict[str, Any]]:
    """One row of a table → one counted activity, or None if it isn't something this module counts."""
    fuel = (r.get("Fuel") or "").strip()
    if fuel and parse_fuel(fuel):
        return None  # electricity and mains gas are counted by the energy footprint
    qcol = next((c for c in ("Usage", "Quantity", "Amount") if _num(r.get(c)) is not None), None) or \
        next((c for c in r if c and QTY_COLS.search(c) and _num(r.get(c)) is not None), None)
    if not qcol:
        return None
    qty = _num(r[qcol])
    # The unit: a Unit column, else words in the cell itself ("2 nights", "80 miles"), else the column name.
    unit = _unit(r.get("Unit") or "") or _unit(re.sub(r"[\d.,]", " ", str(r[qcol]))) or _unit(qcol)
    plain = lambda v: re.fullmatch(r"[\d\s,./:£%-]+", str(v))  # dates and bare numbers say nothing about what it is
    words = " ".join(str(v) for k, v in r.items() if k not in ("Cost (£)",) and v and not plain(v)) + f" {qcol} {file}"
    if not unit:
        unit = _unit(words)
    if not unit or qty is None or qty <= 0:
        return None
    u, mult = unit
    qty *= mult
    key = _key(words, u)
    if key and u == "kg" and "tonnes" in F[key]["per"]:
        u, qty = "tonnes", qty / 1000
    if not key or u not in F[key]["per"]:
        return None
    raw_site = next((r.get(c) for c in SITE_COLS if r.get(c)), "") or ""
    site = canonical_site(raw_site, sites)[0] if raw_site and sites else None
    f = F[key]
    kg = qty * f["per"][u]
    # Energy, for SECR: litres → kWh using the same two DESNZ rows (kg per litre ÷ kg per kWh).
    kwh = kg / f["per"]["kwh"] if u == "litres" and "kwh" in f["per"] else (qty if u == "kwh" else 0)
    cat = "Fleet" if key == "diesel" and re.search(r"van|vehicle|fleet|fuel card|car|truck|hgv", words.lower()) else f["cat"]
    return {"key": key, "label": f["label"], "cat": cat, "scope": f["scope"], "qty": round(qty, 3), "unit": u, "factor": f["per"][u],
            "factor_src": f"{SRC}: {f['src']}" + (f"; {f['note']}" if f.get("note") else ""), "kg": kg, "kwh": kwh,
            "site": site or (" ".join(raw_site.split()) or None), "cost": parse_money(r.get("Cost (£)", "")) or 0}


def activities(files: Dict[str, str], sites: List[str]) -> List[Dict[str, Any]]:
    from .wider import kinds  # ledgers, HR files and half-hourly data have their own reader
    _, bill_files, _, unknown = classify(files)
    own = kinds(files)
    tables = {n: t for n, t in (dict(bill_files) | {n: files[n] for n in unknown}).items() if n not in own}
    out = []
    for file, text in tables.items():
        for i, r in enumerate(read_csv(text), start=2):
            a = _row(r, file, sites)
            if a:
                a["source"] = {"file": file, "row": i, "raw": ",".join(str(v) for v in r.values())}
                out.append(a)
    return out
