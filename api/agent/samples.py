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
    files["purchase_ledger.csv"] = ledger(rng, sites, year)
    files["hr_employees.csv"] = people(rng, sites, year)
    files["incident_log.csv"] = incidents(rng, sites, year)
    first = sites[0]
    files[f"smart_meter_{first['town'].lower()}.csv"] = meter(rng, first, year, TYPICAL[first["type"]]["electricity"] * first["area"] * first["use"])
    return {"name": f"Sample company #{seed % 10000:04d} · {len(sites)} UK sites", "files": files}


# Beyond the meters: what the company buys, who works there, safety, and a month of half-hourly electricity.
# Supplier and people names are made up.
SUPPLIERS = [  # (name, ledger category, description, typical net spend a year)
    ("Brightline IT Ltd", "IT services", "Managed IT support and licences", 64000),
    ("Copperleaf Catering", "Catering", "Staff canteen and meeting catering", 38000),
    ("Hartwell Cleaning Services", "Cleaning", "Office and warehouse cleaning", 41000),
    ("Pemberton Rowe LLP", "Legal fees", "Leases and contracts", 22000),
    ("Kestrel Recruitment", "Agency staff", "Warehouse temporary staff", 56000),
    ("Ashdown Print & Paper", "Stationery", "Paper, toner and office supplies", 9000),
    ("Foxglove Furniture", "Furniture", "Desks and chairs for the Manchester refit", 27000),
    ("Ridgeway Packaging", "Packaging", "Cartons, tape and pallet wrap", 48000),
    ("Lattice Telecom", "Telecoms", "Mobiles and broadband", 14000),
    ("Marlow Insurance Brokers", "Insurance", "Property and liability cover", 31000),
    ("Granite Building Maintenance", "Repairs and maintenance", "Planned maintenance, all sites", 35000),
    ("Swiftpost Couriers", "Postage and couriers", "Parcels and same-day couriers", 12000),
]
FIRST = ["Amara", "Ben", "Chloe", "Dev", "Ella", "Femi", "Grace", "Hassan", "Isla", "Jack", "Kemi", "Liam", "Maya", "Noah", "Olu", "Priya",
         "Quinn", "Ruth", "Sam", "Tara", "Umar", "Vera", "Will", "Yusuf", "Zara"]


def ledger(rng: random.Random, sites: List[Dict], year: int) -> str:
    rows = []
    for name, cat, desc, yearly in rng.sample(SUPPLIERS, rng.randint(8, len(SUPPLIERS))):
        n = rng.choice([4, 12, 12])
        for i in range(n):
            m = 1 + i * 12 // n
            net = yearly * rng.uniform(0.7, 1.3) / n
            rows.append([f"{year}-{m:02d}-{rng.randint(1, 28):02d}", name, cat, desc, f"{net:.2f}", f"{net * 0.2:.2f}"])
    # Lines that aren't purchased goods: energy and fuel are counted from usage, rent isn't a supplier purchase,
    # and one line with no category, for someone to sort out.
    for m in (3, 6, 9, 12):
        rows.append([f"{year}-{m:02d}-15", "Northern Power & Gas", "Utilities", "Electricity and gas, all sites", f"{rng.uniform(28000, 36000):.2f}", ""])
        rows.append([f"{year}-{m:02d}-01", f"{sites[0]['town']} Estates Ltd", "Rent", "Quarterly rent", f"{rng.uniform(60000, 70000):.2f}", ""])
    rows.append([f"{year}-05-20", "J Patel", "Sundry", "Misc. reimbursement", f"{rng.uniform(200, 900):.2f}", ""])
    rows.sort()
    return _csv(["Date", "Supplier", "Category", "Description", "Net (£)", "VAT (£)"], rows)


def people(rng: random.Random, sites: List[Dict], year: int) -> str:
    rows, n = [], 0
    for s in sites:
        for _ in range(max(6, int(s["area"] / (90 if s["type"] == "Office" else 400)))):
            n += 1
            start = f"{rng.randint(year - 9, year)}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}"
            if start > f"{year}-12-31":
                start = f"{year}-06-01"
            leave = f"{year}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}" if rng.random() < 0.12 and start < f"{year}-01-01" else ""
            temp = s["type"] != "Office" and rng.random() < 0.25
            rows.append([f"E{1000 + n}", f"{rng.choice(FIRST)} {chr(65 + rng.randrange(26))}.", rng.choice(_variants(s["name"])),
                         rng.choice(["Female", "Male", "Female", "Male", "Male", "Prefer not to say"] if s["type"] != "Office" else ["Female", "Male", "Female", "Male", "Non-binary"]),
                         "Temporary" if temp else "Permanent", rng.choice(["1.0", "1.0", "1.0", "0.8", "0.6"]), start, leave])
    return _csv(["Employee ID", "Name", "Site", "Gender", "Contract", "FTE", "Start date", "Leave date"], rows)


def incidents(rng: random.Random, sites: List[Dict], year: int) -> str:
    kinds = [("Near miss", 0), ("Near miss", 0), ("First aid", 0), ("Lost time injury", None)]
    rows = []
    for _ in range(rng.randint(4, 9)):
        s = rng.choice([x for x in sites if x["type"] != "Office"] or sites)
        k, d = rng.choice(kinds)
        rows.append([f"{year}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}", s["name"], k,
                     rng.choice(["Manual handling", "Slip on wet floor", "Forklift near pallet racking", "Cut from packaging", "Trip on cable"]),
                     str(d if d is not None else rng.randint(1, 12))])
    rows.sort()
    return _csv(["Date", "Site", "Incident type", "What happened", "Days lost"], rows)


def meter(rng: random.Random, site: Dict, year: int, annual_kwh: float) -> str:
    """Four weeks of half-hourly electricity for one site: busy weekdays, a night load that some nights falls much lower."""
    from datetime import datetime, timedelta
    avg_kw = annual_kwh / 8760
    day_kw, night_kw, quiet_kw = avg_kw * 1.75, avg_kw * 0.62, avg_kw * 0.5
    t, rows = datetime(year, 1, 6), []
    quiet = {d for d in range(28) if rng.random() < 0.2}
    for i in range(28 * 48):
        ts = t + timedelta(minutes=30 * i)
        day = (ts - t).days
        working = ts.weekday() < 5 and 7 <= ts.hour < 19
        kw = (day_kw if working else (quiet_kw if day in quiet else night_kw)) * rng.uniform(0.9, 1.1)
        rows.append([ts.strftime("%Y-%m-%d %H:%M"), site["name"], f"{kw / 2:.2f}"])
    return _csv(["Timestamp", "Site", "kWh"], rows)
