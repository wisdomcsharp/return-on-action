"""Made-up sample companies for demos: a different estate, bills and email every time.

Each one is fictional but realistic: 2 to 5 UK sites, a year of monthly bills sized from typical
energy use per m² with a seasonal gas profile, and the same kinds of mess real exports have
(site names spelled several ways, mixed date formats, MWh, a duplicate row, an estimated bill, a
typo, and two months only mentioned in an email), so the agent has real cleaning to do.
"""
from __future__ import annotations

import csv
import io
import random
from typing import Dict, List

from .clean import MONTH_NAMES

TOWNS = ["London", "Manchester", "Leeds", "Bristol", "Birmingham", "Glasgow", "Cardiff", "Nottingham",
         "Sheffield", "Newcastle", "Reading", "Southampton", "Edinburgh", "Leicester", "Coventry", "Norwich"]
# Typical use per m² a year (CIBSE TM46): the same figures the agent uses when a site has no bills.
TYPICAL = {"Office": {"electricity": 95, "gas": 120}, "Warehouse": {"electricity": 35, "gas": 160}}
# Share of a year's gas used in each month (heating follows the weather); electricity is nearly flat.
GAS_PROFILE = [1.65, 1.45, 1.25, 0.9, 0.6, 0.4, 0.35, 0.35, 0.55, 0.95, 1.3, 1.55]
ELEC_PROFILE = [1.08, 1.05, 1.02, 0.98, 0.95, 0.93, 0.93, 0.94, 0.97, 1.0, 1.05, 1.1]
SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _csv(head: List[str], rows: List[List]) -> str:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(head)
    w.writerows(rows)
    return out.getvalue()


def _sites(rng: random.Random) -> List[Dict]:
    n = rng.choice([2, 3, 3, 4, 4, 5])
    towns = rng.sample(TOWNS, n)
    sites = []
    for i, town in enumerate(towns):
        kind = "Office" if i == 0 else rng.choice(["Office", "Office", "Warehouse"])
        name = f"{town} HQ" if i == 0 else f"{town} {kind if kind == 'Office' else rng.choice(['Warehouse', 'Depot'])}"
        owned = rng.random() < 0.55
        area = rng.randrange(800, 3600, 50) if kind == "Office" else rng.randrange(2500, 9000, 100)
        heat_pump = kind == "Office" and rng.random() < 0.15
        heating = "Air-source heat pump (2021)" if heat_pump else (
            f"Gas boiler ({rng.randint(2004, 2019)})" if kind == "Office" else rng.choice(["Gas warm-air heaters", f"Gas boiler ({rng.randint(2005, 2016)})"]))
        lighting = rng.choice([f"LED ({rng.randint(2019, 2024)})", "T8 fluorescent", "T8 fluorescent"] if kind == "Office"
                              else ["T5 fluorescent high-bay", "T5 fluorescent high-bay", f"LED high-bay ({rng.randint(2019, 2024)})"])
        roof = int(area * rng.uniform(0.2, 0.45) / 10) * 10 if owned and rng.random() < 0.8 else 0
        sites.append({"name": name, "town": town, "type": kind, "area": area, "heating": heating, "lighting": lighting,
                      "tenure": "Owned" if owned else f"Leased - {rng.randint(2, 12)} yrs left", "roof": roof,
                      "notes": "" if owned or rng.random() < 0.5 else "Landlord controls the roof",
                      "gas": not heat_pump, "use": rng.uniform(0.75, 1.25)})
    return sites


def _variants(name: str) -> List[str]:
    """Ways the same site turns up across supplier exports."""
    town, rest = name.split(" ", 1)
    out = [name, name, name, name.upper(), name.lower() + " "]
    if rest == "HQ":
        out.append(f"{town} Head Office")
    if rest == "Warehouse":
        out.append(f"{town} W/H")
    return out


def generate(seed: int) -> Dict:
    rng = random.Random(seed)
    sites = _sites(rng)
    price = {"electricity": rng.uniform(0.235, 0.29), "gas": rng.uniform(0.062, 0.078)}
    year = 2025

    readings = []  # (site, month, fuel, kwh)
    for s in sites:
        for fuel in ("electricity", "gas"):
            if fuel == "gas" and not s["gas"]:
                continue
            annual = TYPICAL[s["type"]][fuel] * s["area"] * s["use"] * (1.35 if fuel == "electricity" and not s["gas"] else 1)
            prof = GAS_PROFILE if fuel == "gas" else ELEC_PROFILE
            for m in range(12):
                readings.append((s, m + 1, fuel, annual / 12 * prof[m] * rng.uniform(0.93, 1.07)))

    # Two winter gas months for one site never reached the bills; facilities mention them in an email.
    gas_sites = [s for s in sites if s["gas"]]
    emailed = []
    if gas_sites:
        es = rng.choice(gas_sites)
        start = rng.choice([1, 2, 10])
        months = [start, start + 1]
        emailed = [(es, m, k) for (s, m, f, k) in readings if s is es and f == "gas" and m in months]
        readings = [r for r in readings if not (r[0] is es and r[2] == "gas" and r[1] in months)]

    fmt_period = [lambda m: f"{SHORT[m-1]}-{year % 100}", lambda m: f"{year}-{m:02d}", lambda m: f"{m:02d}/{year}",
                  lambda m: f"{MONTH_NAMES[m-1]} {year}"]
    fuel_words = {"electricity": ["Electricity", "elec", "Electric", "electricity"], "gas": ["Gas", "gas", "Natural gas"]}
    rows = []
    for s, m, fuel, kwh in readings:
        cost = kwh * price[fuel] * rng.uniform(0.985, 1.015)
        mwh = s["type"] == "Warehouse" and fuel == "electricity" and rng.random() < 0.7
        usage, unit = (f"{kwh / 1000:.2f}", rng.choice(["MWh", "mwh"])) if mwh else (str(round(kwh)), rng.choice(["kWh", "kwh"]))
        money = rng.choice([f"£{cost:,.2f}", f"{cost:.2f}"])
        rows.append([rng.choice(_variants(s["name"])), rng.choice(fmt_period)(m), rng.choice(fuel_words[fuel]), usage, unit, money, ""])

    # The mess real exports have: a duplicate upload, an estimated bill with no reading, and a typo.
    rng.shuffle(rows)
    est, typo, orig = rows[0], rows[1], rows[2]  # three different rows (the list is already shuffled)
    est[3], est[4], est[6] = "", "", "Estimated bill - no meter read"
    typo[3], typo[6] = (str(round(float(typo[3]) * 10, 2)) if "." in typo[3] else str(int(typo[3]) * 10)), "Meter read entered by site"
    dup = list(orig); dup[6] = "duplicate upload?"
    rows.append(dup)
    rng.shuffle(rows)

    # Beyond energy: quarterly water bills (one site sometimes leaking), and now and then heating oil at a warehouse.
    # These aren't counted in the figures; they show up under "Also found" with their source and an owner.
    if rng.random() < 0.85:
        leak = rng.choice(sites) if rng.random() < 0.5 else None
        for s in sites:
            if rng.random() < 0.75 or s is leak:
                for q in (3, 6, 9, 12):
                    m3 = s["area"] * rng.uniform(0.09, 0.15) * (rng.uniform(3, 4.5) if s is leak else 1)
                    rows.append([rng.choice(_variants(s["name"])), f"{SHORT[q-1]}-{year % 100}", "Water", f"{m3:.0f}", "m3", f"{m3 * rng.uniform(2.0, 2.6):.2f}", ""])
    sheds = [s for s in sites if s["type"] == "Warehouse"]
    if sheds and rng.random() < 0.35:
        s = rng.choice(sheds)
        for m in (1, 11):
            litres = rng.randrange(2000, 5000, 100)
            rows.append([s["name"], f"{SHORT[m-1]}-{year % 100}", "Heating oil", str(litres), "litres", f"{litres * rng.uniform(0.6, 0.75):.2f}", "Delivery"])
    rng.shuffle(rows)
    towns = [s["town"] for s in sites]
    by_town = {s["town"]: s for s in sites}
    picks = rng.sample(["aircon", "vans", "waste", "supplier", "travel"], 2)
    where = {k: rng.choice(towns) for k in ("aircon", "vans", "waste")}
    lines = {
        "aircon": f"The air-con at {where['aircon']} needed re-gassing again this summer, second time this year.",
        "vans": f"The vans at {where['vans']} are due for renewal next spring - the fleet manager wants to know if EVs are worth it.",
        "waste": f"Our waste contractor at {where['waste']} has sent this year's tonnage by stream.",
        "supplier": "The packaging supplier has asked whether we have a plastics policy, for their next tender.",
        "travel": "Travel went up this year, mostly flights to see the Dublin client.",
    }
    extras = [lines[k] for k in picks]
    # The records behind those lines, most of the time: they're counted with DESNZ factors, not just listed.
    records: Dict[str, str] = {}
    if "vans" in picks and rng.random() < 0.8:
        vsite = by_town[where["vans"]]["name"]
        fills = [f"{year}-{m:02d}-{rng.randint(3, 26):02d},{vsite} van {v},Diesel,{rng.uniform(70, 130):.1f}" for m in range(1, 13) for v in (1, 2)]
        records["fuel_cards.csv"] = "Date,Vehicle,Fuel,Litres\n" + "\n".join(fills) + "\n"
    if "aircon" in picks and rng.random() < 0.8:
        asite = by_town[where["aircon"]]["name"]
        gas = rng.choice(["R410A", "R32", "R407C"])
        records["fgas_log.csv"] = (f"Date,Site,Equipment,Refrigerant,kg topped up\n{year}-06-{rng.randint(2, 28):02d},{asite},Split AC,{gas},{rng.uniform(1, 4):.1f}\n"
                                   f"{year}-08-{rng.randint(2, 28):02d},{asite},Split AC,{gas},{rng.uniform(1, 3):.1f}\n")
    if "waste" in picks and rng.random() < 0.8:
        wsite = by_town[where["waste"]]["name"]
        records["waste_register.csv"] = ("Month,Location,Stream,Route,Weight (kg)\n" + "\n".join(
            f"{year}-{m:02d},{wsite},{st},{route},{rng.randint(lo, hi)}" for m in range(1, 13)
            for st, route, lo, hi in (("General waste", "Landfill", 600, 1400), ("Mixed recycling", "Recycled", 300, 900))) + "\n")
    if "travel" in picks and rng.random() < 0.8:
        records["travel.csv"] = "Date,Mode,From,To,Distance (km),Class\n" + "\n".join(
            f"{year}-{m:02d}-1{m % 9},Flight,London,Dublin,{464},Economy short-haul" for m in rng.sample(range(1, 13), 6)) + \
            f"\n{year}-03-04,Train,London,{towns[0] if towns[0] != 'London' else 'Leeds'},{rng.randint(180, 320)},Standard\n"

    files = {
        "sites.csv": _csv(["Site", "Type", "Floor area (m2)", "Heating", "Lighting", "Tenure", "Usable roof (m2)", "Notes"],
                          [[s["name"], s["type"], s["area"], s["heating"], s["lighting"], s["tenure"], s["roof"], s["notes"]] for s in sites]),
        "energy_bills.csv": _csv(["Site", "Period", "Fuel", "Usage", "Unit", "Cost (£)", "Notes"], rows),
    }
    if emailed:
        es = emailed[0][0]
        (m1, k1), (m2, k2) = [(m, k) for _, m, k in sorted(emailed, key=lambda x: x[1])]
        extra = ("the boiler was serviced last month and the engineer reckons it has a few years left in it."
                 if "boiler" in es["heating"].lower() else
                 "the warm-air heaters are running flat out most of the winter." if "warm-air" in es["heating"].lower() else
                 "the heating controls still need looking at.")
        files["facilities_email.txt"] = (
            f"From: Facilities Manager\nTo: Sustainability Lead\nSubject: RE: missing gas data for {es['town']}\n\n"
            f"Hi,\n\nThe {es['town']} gas bills for {MONTH_NAMES[m1-1]} and {MONTH_NAMES[m2-1]} never reached the shared drive - "
            f"the supplier changed portals. From the meter photos: {MONTH_NAMES[m1-1]} was {k1:,.0f} kWh and "
            f"{MONTH_NAMES[m2-1]} came in at about {k2:,.0f} kWh (that one's rough, the photo was blurry).\n\n"
            f"Also, at {es['town']} {extra}\n\n" + "\n".join(extras) + "\n\nThanks,\nFacilities\n")
    else:
        files["facilities_email.txt"] = "From: Facilities Manager\nTo: Sustainability Lead\nSubject: Odds and ends\n\nHi,\n\n" + "\n".join(extras) + "\n\nThanks,\nFacilities\n"
    files.update(records)
    return {"name": f"Sample company #{seed % 10000:04d} · {len(sites)} UK sites", "files": files}
