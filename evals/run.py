"""Evals: does the agent still get the messy-data cases right after a prompt, model or code change?

Run with `npm run eval` (or `python -m evals.run`). With OPENAI_API_KEY set, the AI steps are evaluated too.
Exit code is non-zero if any check fails, so this can gate CI.
"""
import os
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "api"))

from agent import llm  # noqa: E402
from agent.clean import canonical_site, extract_readings_offline, parse_period  # noqa: E402
from agent.finance import simulate  # noqa: E402
from agent.graph import MissingInput, numbers_ok, run  # noqa: E402

SITES = ["London HQ", "Manchester Office", "Leeds Warehouse"]
FILES = {p.name: p.read_text() for p in (ROOT / "data" / "sample").iterdir() if p.suffix in (".csv", ".txt")}
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"  {'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


print("Cleaning")
for raw, want in [("LDS warehouse", "Leeds Warehouse"), ("MCR Office", "Manchester Office"), ("london hq ", "London HQ"),
                  ("London Head Office", "London HQ"), ("Leeds W/H", "Leeds Warehouse"), ("Bristol depot", None)]:
    got, _ = canonical_site(raw, SITES)
    check(f"site '{raw}' → {want}", got == want, f"got {got}")
for raw, want in [("Jan-25", (2025, 1)), ("2025-02", (2025, 2)), ("03/2025", (2025, 3)), ("April 2025", (2025, 4)), ("Q2 2025", None)]:
    check(f"period '{raw}'", parse_period(raw) == want, f"got {parse_period(raw)}")

print("Extraction from free text (rules)")
rx = {r["month"]: r for r in extract_readings_offline(FILES["facilities_email.txt"], SITES, "email")}
check("finds February = 28,140 kWh", rx.get(2, {}).get("kwh") == 28140)
check("finds March = 23,900 kWh", rx.get(3, {}).get("kwh") == 23900)
check("hedged reading gets lower confidence", rx.get(3, {}).get("confidence", 1) < rx.get(2, {}).get("confidence", 0))

mode = "AI + rules" if llm.enabled() else "rules only"
print(f"Whole pipeline ({mode})")
r = run(FILES)
levels = [i["level"] for i in r["issues"]]
check("removes the duplicate row", levels.count("fixed") >= 1 and any("duplicate" in i["text"] for i in r["issues"]))
check("catches the 10× meter typo", any("too high" in i["text"] for i in r["issues"]))
check("estimates the bill with no reading", "estimated" in levels)
check("fills both missing months from the email", levels.count("filled") == 2, f"filled {levels.count('filled')}")
mg = r["baseline"]["sites"]["Manchester Office"]["gas"]
check("Manchester gas covers 12 months", mg["months"] == 12, f"{mg['months']} months")
leeds = [e for e in r["evidence"].values() if e["label"] == "Leeds Warehouse, August 2025 electricity"]
check("Leeds August corrected to a normal month (15–30 MWh)", bool(leeds) and 15000 < leeds[0]["value"] < 30000, leeds and leeds[0]["value"])
check("baseline is 280–330 tCO2e", 280 < r["baseline"]["total_t"] < 330, round(r["baseline"]["total_t"]))

print("Planning")
p = r["scenario"]["portfolio"]
check("plan stays within budget", p["capex"] <= p["budget"])
check("no money-losing action is picked", all(a["npv"] > 0 for a in r["scenario"]["actions"] if a["selected"]))
greedy, spent = 0, 0
for a in sorted([a for a in r["scenario"]["actions"] if a["npv"] > 0], key=lambda a: a["npv"] / max(a["capex"], 1), reverse=True):
    if spent + a["capex"] <= p["budget"]:
        greedy, spent = greedy + a["npv"], spent + a["capex"]
check("plan beats or equals a greedy pick", p["npv"] >= greedy, f"{p['npv']} vs {greedy}")
high = simulate(r["actions"], {**r["assumptions"], "carbon_price": 200}, r["baseline"]["total_t"])["portfolio"]
check("tariff tonnes never inflate the physical cut", high["tonnes"] <= p["tonnes"] + 60 and high["share_of_baseline"] < 0.5)

print("Board brief: no invented numbers")
allowed = set()
for a in r["scenario"]["actions"]:
    allowed |= {a["capex"], a["annual_saving"], round(a["tonnes"]), a["npv"], a["payback_years"]}
allowed |= {p["capex"], p["annual_saving"], round(p["tonnes"]), p["npv"], round(r["baseline"]["total_t"]), round(p["share_of_baseline"] * 100),
            r["assumptions"]["horizon_years"], len(p["ids"])}
text = " ".join([r["brief"]["headline"], r["brief"]["summary"], *r["brief"]["points"], r["brief"]["decision"]])
nums = {float(x.replace(",", "")) for x in re.findall(r"\d[\d,]*\.?\d*", text)}
stray = [n for n in nums if not any(abs(n - float(a)) <= max(1, 0.02 * abs(float(a))) for a in allowed if a is not None)]
check("every number in the brief comes from the data", not stray, f"unexplained: {stray}")

print("Every figure can be seen and changed")
missing = [(a["id"], e["what"]) for a in r["scenario"]["actions"] for e in a.get("evidence", []) if not isinstance(e.get("value"), (int, float))]
check("every figure behind an action has a live, editable value", not missing, missing)
check("every action shows where its numbers come from", all(a.get("evidence") for a in r["scenario"]["actions"]))
bad_notes = [e["note"] for a in r["scenario"]["actions"] for e in a["evidence"] if re.search(r"\breplace with\b|\bcheck the\b", e["note"], re.I)]
check("no note tells you to do something without a field to do it in", not bad_notes, bad_notes)
q = run(FILES, [{"type": "quote", "action": "led:Leeds Warehouse", "value": 60000}])
led = next(a for a in q["scenario"]["actions"] if a["id"] == "led:Leeds Warehouse")
check("a site quote replaces the estimated cost", led["capex"] == 60000 and any(e.get("quote") == 60000 for e in led["evidence"]))
t = run(FILES, [{"type": "set", "key": "led.lighting_share.Warehouse", "value": 0.4}])
led2 = next(a for a in t["scenario"]["actions"] if a["id"] == "led:Leeds Warehouse")
led_mcr = next(a for a in t["scenario"]["actions"] if a["id"] == "led:Manchester Office")
check("a figure set for warehouses changes warehouses only",
      led2["evidence"][1]["value"] == 0.4 and led2["evidence"][1]["basis"] == "yours" and led_mcr["evidence"][1]["value"] == 0.2)

print("AI text is checked, not trusted")
check("accepts numbers that are in the data", numbers_ok("Costs £15,600 and pays back in 2.3 years", [15600, 2.3]))
check("rejects a number that is not in the data", not numbers_ok("Saves £99,999 a year", [15600, 2.3]))
check("accepts a share written as a percentage", numbers_ok("cuts 15% of emissions", [0.15]))

print("Disclosure uses the same numbers")
d, E = r["disclosure"], r["evidence"]
check("Scope 1 + Scope 2 = total footprint", abs(E["t:scope1"]["value"] + E["t:scope2"]["value"] - r["baseline"]["total_t"]) < 0.2)
ids = [i for sec in d["sections"] for row in sec.get("rows", []) for i in row.get("ev", [])]
check("every disclosure figure links to evidence", ids and all(i in E for i in ids), [i for i in ids if i not in E])
check("market-based Scope 2 is not made up", not any(i.startswith(("t:mkt", "t:scope2m")) for i in E) and not next(n for n in d["needs"] if n["id"] == "market")["done"])
check("readings to confirm are on the checklist", not next(n for n in d["needs"] if n["id"] == "readings")["done"] and not d["ready"])

print("Before publishing: every item can be done in the app")
asks = [i for i in r["issues"] if i.get("ask")]
fb = [{"type": "reading", "key": asks[0]["key"], "kwh": 30000, "by": "Sam"}] + [{"type": "reading", "key": i["key"]} for i in asks[1:]]
fb += [{"type": "market", "site": x["name"], "kg_per_kwh": 0.0 if k == 0 else 0.2} for k, x in enumerate(r["sites"])]
fb += [{"type": "scope3", "reason": "not material"}, {"type": "target", "base_year": 2025, "cut": 0.4, "by_year": 2030}]
r2 = run(FILES, fb); d2, E2 = r2["disclosure"], r2["evidence"]
check("confirming every reading ticks it off", next(n for n in d2["needs"] if n["id"] == "readings")["done"] and d2["measured_share"] == 1.0)
fixed = next(rec for rec in E2.values() if rec["id"].startswith("rec:") and asks[0]["key"]["site"] in rec["label"]
             and rec["label"].endswith(f"{asks[0]['key']['fuel']}") and rec["value"] == 30000)
check("a corrected reading flows into the footprint", bool(fixed) and abs(r2["baseline"]["total_t"] - r["baseline"]["total_t"]) > 0.1)
mk = E2.get("t:scope2m", {}).get("value")
exp = sum(r2["baseline"]["sites"][x["name"]]["electricity"]["kwh"] * (0.0 if k == 0 else 0.2) / 1000 for k, x in enumerate(r2["sites"]))
check("market-based Scope 2 uses the supplier figures given", mk is not None and abs(mk - exp) < 0.2, f"{mk} vs {exp:.1f}")
check("target is worked out from the base year", abs(E2["t:target"]["value"] - r2["baseline"]["total_t"] * 0.6) < 0.2)
check("with all four done, the report is ready to publish", d2["ready"] and all(n["done"] for n in d2["needs"]))

print("From recommendation to action")
check("every action has next steps with owners", all(a.get("next_steps") and all(x["owner"] for x in a["next_steps"]) for a in r["actions"]))
needs_ask = [i for i in r["issues"] if i["level"] in ("estimated", "filled") or "too high" in i["text"]]
check("every uncertain reading has a drafted request", needs_ask and all(i.get("ask", {}).get("text") for i in needs_ask))
check("requests go to the person who sent the figure", any(i["ask"]["to"] == "Facilities Manager" for i in needs_ask if i["level"] == "filled"))

print("Works with whatever data you have")
only_sites = run({"sites.csv": FILES["sites.csv"]}, [])
est = [i for i in only_sites["issues"] if i["level"] == "estimated"]
check("a sites list alone gives a full report, energy estimated from benchmarks", only_sites["baseline"]["total_t"] > 0 and len(est) == 6)
check("every estimate is flagged and can be replaced with the real annual figure", all(i.get("ask") and i["key"]["month"] == 0 for i in est))
fixed = run({"sites.csv": FILES["sites.csv"]}, [{"type": "reading", "key": {"site": "London HQ", "month": 0, "fuel": "electricity"}, "kwh": 300000}])
hq = fixed["baseline"]["sites"]["London HQ"]["electricity"]["kwh"]
check("a real annual figure replaces the estimate", abs(hq - 300000) < 1, f"{hq:,.0f}")
only_bills = run({"energy_bills.csv": FILES["energy_bills.csv"]}, [])
check("bills alone: sites are taken from the bills, spellings merged", sorted(s["name"] for s in only_bills["sites"]) == sorted(["London HQ", "Manchester Office", "Leeds Warehouse"]),
      str([s["name"] for s in only_bills["sites"]]))
check("bills alone: actions that need a floor area are not invented", all(a["capex"] > 0 or a["type"] == "tariff" for a in only_bills["scenario"]["actions"]))
check("bills alone: says what to add", any(i["level"] == "missing" for i in only_bills["issues"]))
try:
    run({"note.txt": "hello"}, []); said = False
except MissingInput as e:
    said = "sites" in str(e) and "bill" in str(e)
check("nothing usable: explains what to add instead of failing", said)

print("Mixing files from different sources")
mix = run({"sites.csv": "Site,Floor area (m2),Type\nBristol Studio,900,Office\n",
           "export.csv": "Site,Period,Fuel,Usage\nBristol Studio,2025-01,Electricity,6100\nBristol Studio,2025-02,Electricity,6200\n",
           "bill.pdf": "Site,Period,Fuel,Usage,Unit,Cost (£),Notes\n\"Bristol Studio, 4 Harbour Row\",2025-02,electricity,6150,kWh,,1/3 of a 3-month bill\n"
                       "Leeds Depot,2025-04,electricity,22940,kWh,5987,page 1\n"}, [])
feb = mix["baseline"]["sites"]["Bristol Studio"]["electricity"]
check("a site written with its address is matched", not any("unknown site" in i["text"] for i in mix["issues"]))
check("the same month in two files is counted once, and said", feb["months"] == 2 and round(feb["kwh"]) == (6100 + 6200) * 6 and any("in two files" in i["text"] for i in mix["issues"]))
check("a billed site missing from the sites list is added, not dropped", "Leeds Depot" in [x["name"] for x in mix["sites"]])
check("a short year is flagged as rough", any("only 1 month" in i["text"] for i in mix["issues"]))

print("Awkward files never break it")
H = "Site,Period,Fuel,Usage,Unit,Cost (£),Notes\n"
AWKWARD = {
    "empty": {"a.csv": ""}, "header only": {"a.csv": H}, "binary": {"a.csv": "\x00\x01\xff junk"},
    "bad numbers": {"a.csv": H + "HQ,2024-01,gas,abc,kWh,,\nHQ,2024-13,gas,5,kWh,,\nHQ,Q1 2025,gas,5,kWh,,\n"},
    "credits and zeros": {"a.csv": H + "HQ,2024-01,electricity,-500,kWh,-120,\nHQ,2024-02,electricity,0,kWh,0,\nHQ,2024-03,electricity,1000,kWh,£1,234.56 CR,\n"},
    "impossible sizes": {"s.csv": "Site,Floor area (m2)\nHQ,-50\nDepot,1e9\n"},
    "duplicate headers": {"a.csv": "Site,Site,Period,Usage\nHQ,HQ,2024-01,100\n"},
    "a sentence": {"n.txt": "hello"}, "nothing": {},
}
crashed = []
for label, files in AWKWARD.items():
    try:
        run(files, [])
    except MissingInput:
        pass
    except Exception as e:
        crashed.append(f"{label}: {type(e).__name__}")
check(f"{len(AWKWARD)} awkward uploads give a report or a plain message, never a crash", not crashed, "; ".join(crashed))
semi = run({"a.csv": "Site;Period;Fuel;Usage\nHQ;2024-01;electricity;1000\n"}, [])
check("semicolon-separated exports are read", round(semi["baseline"]["sites"]["HQ"]["electricity"]["kwh"]) == 12000)
water = run({"a.csv": H + "HQ,2024-01,Water,120,m3,300,\nHQ,2024-01,electricity,1000,kWh,250,\n"}, [])
check("water bills are left out, not counted as gas", water["baseline"]["sites"]["HQ"]["gas"]["kwh"] == 0 and any("Water" in i["text"] for i in water["issues"]))
units = run({"a.csv": H + "HQ,2024-01,gas,100,therms,,\n"}, [])
check("therms are converted to kWh", round(units["baseline"]["sites"]["HQ"]["gas"]["kwh"] / 12) == 2931)
huge = run({"a.csv": H + "HQ,2024-01,electricity,1e12,kWh,,\nHQ,2024-02,electricity,1000,kWh,,\n"}, [])
check("an impossible reading is left out and said", huge["baseline"]["total_t"] < 10 and any("can't be right" in i["text"] for i in huge["issues"]))
cost_only = run({"bill.webp": H + "Head Office,2024-02,electricity,,,23.51,page 1\n"}, [])
check("a bill with only a cost still gives a report, flagged as rough", cost_only["baseline"]["total_t"] > 0 and any("UK average price" in i["text"] for i in cost_only["issues"]))
from agent import extract as X  # noqa: E402
odd = [X.extract("bad.pdf", "JVBERi0=", "application/pdf"), X.extract("x.docx", "UEsDBA==", ""), X.extract("bad.xlsx", "bm90", "")]
check("damaged or unsupported files get a message, not an error", all(o["mode"] == "none" and o["note"] for o in odd))
check("odd answers from the model are tidied, not trusted blindly",
      "1234.0" in next(iter(X._to_files("x.png", {"bills": [{"site": "HQ", "period_end": "Feb 2024", "months": "three", "fuel": "Electric", "kwh": "1,234"}]}).values()))
      and X._to_files("x.png", {"bills": "nope", "sites": None}) == {})

print("Random sample companies")
from agent.samples import generate  # noqa: E402
ok_all, names = True, set()
for seed in range(25):
    g = generate(seed); names.add(g["name"])
    r = run(g["files"], [])
    txt = " ".join(i["text"] for i in r["issues"])
    ok_all &= all(w in txt for w in ("duplicate", "no kWh on the bill", "too high")) and "unknown site" not in txt and bool(r["scenario"]["portfolio"]["ids"])
check("25 made-up companies: each builds a plan, and its duplicate, estimated bill and typo are all caught", ok_all)
check("every sample company is different", len(names) == 25)

sample_files = lambda: dict(FILES)
print("Also found: data beyond electricity and gas")
rf = run(sample_files(), [])
fd = rf["found"]
cats = {c["category"] for c in fd}
check("water bills become an item, not a silent skip", "Water" in cats)
check("the leaking site is spotted by joining water bills to floor areas", any("Leeds Warehouse uses" in c["detail"] for c in fd))
check("email mentions of refrigerant and fleet become items", {"Refrigerants", "Fleet"} <= cats, str(cats))
check("every item has a source, an owner and a next step", fd and all(c["source"].get("file") and c["owner"] and c["next_step"] for c in fd))
check("water isn't counted in the energy figures", abs(rf["baseline"]["total_t"] - run({k: v for k, v in sample_files().items() if k != "energy_bills.csv"} | {"energy_bills.csv": "\n".join(l for l in sample_files()["energy_bills.csv"].splitlines() if ",Water," not in l)}, [])["baseline"]["total_t"]) < 1e-6)
bare = run({k: v for k, v in sample_files().items() if k not in ("fuel_cards.csv", "fgas_log.csv")}, [])
s1 = next(x for x in bare["disclosure"]["sections"] if x["id"] == "scope1")
check("Scope 1 mentioned in an email but with no records is flagged in the disclosure", any("Not counted yet" in g["text"] for g in s1.get("gaps") or []))
s1b = next(x for x in rf["disclosure"]["sections"] if x["id"] == "scope1")
check("once the records are uploaded, the flag goes", not any("Not counted yet" in g["text"] for g in s1b.get("gaps") or []))
mixed = run({**sample_files(), "fuel.csv": "Site,Period,Fuel,Usage,Unit,Cost (£)\nLeeds Warehouse,Jan-25,Gas oil,3000,litres,2100\nLeeds Warehouse,Feb-25,LPG,900,litres,610",
             "waste.csv": "Date,Location,Stream,Tonnes\n2025-01-31,Leeds,General waste,1.2"}, [])
gas_t = lambda res: sum(v["gas"]["t"] for v in res["baseline"]["sites"].values())
oc = mixed["baseline"]["other"]["cats"]
check("gas oil and LPG are never counted as mains gas, but as other fuels", abs(gas_t(mixed) - gas_t(rf)) < 1e-6 and "Other fuels" in oc,
      str({k: round(v["t"], 2) for k, v in oc.items()}))
exp_of = 3000 * 2.75541 / 1000 + 900 * 1.55713 / 1000
check("…using the DESNZ 2025 factors (gas oil 2.75541, LPG 1.55713 kg per litre)", abs(oc["Other fuels"]["t"] - exp_of) < 0.01, f'{oc["Other fuels"]["t"]:.3f} vs {exp_of:.3f}')
check("an unrecognised waste table still becomes an item", any(c["category"] == "Waste" and c["source"]["file"] == "waste.csv" for c in mixed["found"]))
cid = fd[0]["id"]
tri = run(sample_files(), [{"type": "triage", "card": cid, "status": "dismiss", "by": "Sam"}])
check("a triage decision is kept, with who made it", next(c for c in tri["found"] if c["id"] == cid)["status"] == "dismiss")

print("Counting everything beyond electricity and gas")
cats = rf["baseline"]["other"]["cats"]
litres = sum(float(l.split(",")[3]) for l in sample_files()["fuel_cards.csv"].strip().splitlines()[1:])
check("fuel-card diesel is counted in Scope 1 (litres × 2.57082)", abs(cats["Fleet"]["t"] - litres * 2.57082 / 1000) < 0.01, f'{cats["Fleet"]["t"]:.3f}')
check("refrigerant top-ups are counted (4.2 kg R410A × 1,924)", abs(cats["Refrigerants"]["t"] - 4.2 * 1924 / 1000) < 0.01, f'{cats["Refrigerants"]["t"]:.3f}')
check("Scope 1 total includes them", abs(rf["evidence"]["t:scope1"]["value"] - round(gas_t(rf) + cats["Fleet"]["t"] + cats["Refrigerants"]["t"], 1)) <= 0.1)
check("water is Scope 3, reported beside the total, not in it", cats["Water"]["scope"] == 3 and abs(rf["baseline"]["total_t"] - bare["baseline"]["total_t"] - cats["Fleet"]["t"] - cats["Refrigerants"]["t"]) < 0.01)
check("vehicle fuel is added to energy use for SECR", rf["evidence"]["kwh:other"]["value"] > 0 and rf["evidence"]["kwh:total"]["value"] > bare["evidence"]["kwh:total"]["value"])
o0 = next(e for k, e in rf["evidence"].items() if k.startswith("o:"))
check("every counted row shows its file and row, and the DESNZ sheet and row of its factor", o0["sources"][0].get("row") and "full set" in o0["sources"][1]["file"] and "row" in o0["sources"][1]["file"])
from agent.activity import activities  # noqa: E402
tv = {a["key"]: a for a in activities({"travel.csv": "Traveller,Mode,Distance,Class\nA,Flight to New York,5540 km,Economy long-haul\nB,Hotel in Leeds,2 nights,\nC,Own car mileage claim,80 miles,\nD,Train,300 km,",
                                       "waste.csv": "Month,Stream,Route,Weight (kg)\n2025-01,General waste,Landfill,1200\n2025-01,Mixed recycling,Recycled,800"}, [])}
check("travel exports: flights, hotels, mileage and rail each get their own factor", {"flight_long", "hotel_uk", "grey_car", "rail"} <= set(tv) and tv["grey_car"]["unit"] == "miles", str(set(tv)))
check("waste registers: landfill and recycling are told apart, kg turned into tonnes", abs(tv["waste_landfill"]["kg"] - 1.2 * 520.5327) < 0.01 and tv["waste_recycled"]["qty"] == 0.8)

print("Ask: answers only from the report")
from agent.ask import ask, context, refs_in, _clean  # noqa: E402
files = list(sample_files())
a1 = ask("Which site emits the most?", rf, files)
check("answers cite the report", a1["answer"] and all(x["refs"] for x in a1["answer"]))
a2 = ask("What's the CEO's favourite colour?", rf, files)
check("says so when the data can't answer", bool(not a2["answer"] and a2["gaps"]))
ctx = context(rf, files)
fake = {"answer": [{"text": "Leeds emits 4,321,987 tCO2e.", "refs": ["ev:t:total"]}, {"text": "The plan is sensible.", "refs": ["ev:made-up"]},
                   {"text": f"The total is {rf['baseline']['total_t']:,.0f} tCO2e.", "refs": ["ev:t:total"]}], "gaps": ""}
c = _clean(fake, ctx, [])
check("a sentence with a number not in the report is removed", c["dropped"] == 2 and len(c["answer"]) == 1, str(c))

print("Frameworks: what the report answers, and what's missing")
fwk = rf["frameworks"]
req = {x["id"]: x for x in fwk["requirements"]}
check("all five frameworks are mapped, each with an official source", {f["id"] for f in fwk["frameworks"]} == {"secr", "uksrs", "esrs", "cdp", "tcfd"} and all(f["url"].startswith("https://") for f in fwk["frameworks"]))
check("measured items are covered, with evidence", req["method"]["status"] == "covered" and req["intensity"]["status"] == "covered" and bool(req["intensity"]["refs"]))
breq = {x["id"]: x for x in bare["frameworks"]["requirements"]}
check("fleet and refrigerant only mentioned in an email keep Scope 1 'partly'", breq["scope1"]["status"] == "partial" and any(x.startswith("found:") for x in breq["scope1"]["refs"]))
check("with their records uploaded, Scope 1 is covered", req["scope1"]["status"] == "covered")
check("governance comes from the board minutes, quoted, never from bills", req["governance"]["basis"] == "document" and "file:board_minutes.txt" in req["governance"]["refs"] and "“" in req["governance"]["detail"])
nominutes = {x["id"]: x for x in run({k: v for k, v in sample_files().items() if k != "board_minutes.txt"}, [])["frameworks"]["requirements"]}
check("without the minutes, governance and scenario analysis are missing", nominutes["governance"]["status"] == "missing" and nominutes["scenario"]["status"] == "missing")
ans = run(sample_files(), [{"type": "answer", "req": "scenario", "text": "We ran a 1.5°C and a 3°C scenario in October.", "by": "Sam", "at": "2026-12-16T10:00:00Z"}])
areq = {x["id"]: x for x in ans["frameworks"]["requirements"]}
check("a typed answer covers a requirement, marked as stated, with who and when", areq["scenario"]["status"] == "covered" and areq["scenario"]["basis"] == "stated" and "Sam" in areq["scenario"]["detail"])
from agent.frameworks import assess  # noqa: E402
quick = assess({**rf, "files": sample_files(), "feedback": [{"type": "answer", "req": "carbon_price", "text": "£50/t in all capex cases", "by": "Jo"}]}, matches=rf["frameworks"]["matches"])
check("answers update the map without re-running the agent", next(x for x in quick["requirements"] if x["id"] == "carbon_price")["basis"] == "stated")
check("every gap has a drafted request to an owner, or a fix in the app", all((x["ask"] and x["ask"]["to"]) or x["fix"] for x in fwk["requirements"] if x["status"] != "covered"))
check("SECR doesn't ask for Scope 3; UK SRS does", not req["scope3"]["asks"]["secr"] and req["scope3"]["asks"]["uksrs"])
done = run(sample_files(), [{"type": "target", "base_year": 2025, "cut": 0.42, "by_year": 2030}, {"type": "scope3"}])
dreq = {x["id"]: x for x in done["frameworks"]["requirements"]}
check("setting a target in the checklist covers the targets requirement", dreq["targets"]["status"] == "covered")
check("summary counts add up", all(v["covered"] + v["partial"] + v["missing"] == v["asked"] for v in fwk["summary"].values()))

print("Team storage")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "api"))
import store  # noqa: E402
check("the same password always maps to the same team", store.team_for("abc") == store.team_for("abc"))
check("different passwords never share a team", store.team_for("abc") != store.team_for("abd") and store.team_for("") == "local")

print(f"\n{sum(results)}/{len(results)} passed · {mode}" + (f" · {llm.model()}" if llm.enabled() else ""))
sys.exit(0 if all(results) else 1)
