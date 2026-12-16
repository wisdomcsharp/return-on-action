"""Frameworks: what this report already answers for SECR, UK SRS, CSRD (ESRS E1), CDP and TCFD, and what is missing.

This is a map, not a compliance check. It covers the climate parts of each framework only, at the level of the main
requirements (not every data point). Each requirement says which framework asks for it and where, what in this
report answers it (with links to the evidence), and, if something is missing, who could supply it, with a drafted
request. References were checked against the sources in FRAMEWORKS (December 2026); CDP question numbers change
every year, so only the two that were checked are given.
"""
from __future__ import annotations

from typing import Any, Dict, List

FRAMEWORKS = [
    {"id": "secr", "name": "SECR", "full": "Streamlined Energy and Carbon Reporting",
     "status": "UK law since April 2019 for quoted companies and large unquoted companies and LLPs. Reported in the directors' report.",
     "source": "GOV.UK Environmental Reporting Guidelines (March 2019)",
     "url": "https://www.gov.uk/government/publications/environmental-reporting-guidelines-including-mandatory-greenhouse-gas-emissions-reporting-guidance"},
    {"id": "uksrs", "name": "UK SRS", "full": "UK Sustainability Reporting Standards S1 and S2 (based on IFRS S1 and S2)",
     "status": "Published February 2026. UK-listed companies report against them on a comply-or-explain basis for periods from 1 January 2027 "
               "(FCA PS26/19), with a one-year relief for Scope 3. Voluntary for everyone else.",
     "source": "GOV.UK UK Sustainability Reporting Standards; FCA PS26/19",
     "url": "https://www.gov.uk/guidance/uk-sustainability-reporting-standards"},
    {"id": "esrs", "name": "CSRD", "full": "EU Corporate Sustainability Reporting Directive, climate standard ESRS E1 (simplified 2026)",
     "status": "EU law. Since the 2026 Omnibus it applies to companies with more than 1,000 employees and more than €450m turnover; "
               "UK groups are mostly affected through large EU subsidiaries.",
     "source": "EFRAG, simplified ESRS E1", "url": "https://knowledgehub.efrag.org/eng/interactive/simplified-esrs/esrs-e1/2026-09-21-official-journal"},
    {"id": "cdp", "name": "CDP", "full": "CDP corporate questionnaire, climate questions",
     "status": "Voluntary, usually requested by customers or investors. Questions change a little each year.",
     "source": "CDP Full Corporate Questionnaire 2025",
     "url": "https://cdn.cdp.net/cdp-production/cms/guidance_docs/pdfs/000/005/689/original/Full_Corporate_Questionnaire_Modules_1-6.pdf"},
    {"id": "tcfd", "name": "TCFD", "full": "Task Force on Climate-related Financial Disclosures",
     "status": "The task force was wound down in 2023 and its four pillars carry on in IFRS S2 and UK SRS S2. Shown here as those pillars.",
     "source": "IFRS S2 (built on the TCFD structure)", "url": "https://www.ifrs.org/content/dam/ifrs/publications/html-standards-issb/english/2023/issued/issbs2.html"},
]

# Each requirement: where each framework asks for it (None = not asked), the TCFD pillar, and who usually holds the answer.
REQUIREMENTS = [
    {"id": "energy", "title": "Energy use", "what": "Total energy used in the year, by source.",
     "asks": {"secr": "UK energy use: electricity, gas and transport fuel", "esrs": "E1-7 Energy consumption and mix", "cdp": "Energy consumption", "uksrs": None},
     "pillar": "Metrics and targets", "owner": "Facilities manager"},
    {"id": "scope1", "title": "Scope 1 emissions", "what": "Direct emissions: fuel burned on site and in company vehicles, and refrigerant leaks.",
     "asks": {"secr": "Emissions from gas and transport fuel", "uksrs": "S2 ¶29(a): absolute gross Scope 1", "esrs": "E1-8 Gross Scope 1", "cdp": "Scope 1 emissions"},
     "pillar": "Metrics and targets", "owner": "Facilities manager"},
    {"id": "scope2", "title": "Scope 2 emissions", "what": "Emissions from purchased electricity, location-based and, where asked, market-based.",
     "asks": {"secr": "Emissions from purchased electricity", "uksrs": "S2 ¶29(a): Scope 2, location-based, with contractual instruments", "esrs": "E1-8 Gross Scope 2, location- and market-based", "cdp": "Scope 2, location- and market-based"},
     "pillar": "Metrics and targets", "owner": "Energy manager"},
    {"id": "scope3", "title": "Scope 3 emissions", "what": "Emissions in the value chain: purchased goods, travel, waste, water and others.",
     "asks": {"secr": None, "uksrs": "S2 ¶29(a): Scope 3, with the categories included (one-year relief)", "esrs": "E1-8 Gross Scope 3, significant categories", "cdp": "Scope 3 emissions by category"},
     "pillar": "Metrics and targets", "owner": "Procurement lead"},
    {"id": "intensity", "title": "Intensity ratio", "what": "Emissions relative to a measure of the business, such as floor area or revenue.",
     "asks": {"secr": "At least one intensity ratio", "uksrs": None, "esrs": None, "cdp": "Emissions intensity"},
     "pillar": "Metrics and targets", "owner": "Finance lead"},
    {"id": "method", "title": "Method and emission factors", "what": "How the figures were worked out: boundary, standard and factors.",
     "asks": {"secr": "Methodology used", "uksrs": "S2 ¶29(a): measurement approach, inputs and assumptions", "esrs": "E1-8: how emissions are calculated", "cdp": "Emissions methodology"},
     "pillar": "Metrics and targets", "owner": "Sustainability lead"},
    {"id": "actions", "title": "Energy efficiency actions", "what": "Measures taken in the year, and those planned, with resources.",
     "asks": {"secr": "Energy efficiency action taken in the year", "uksrs": "S2 strategy: how the entity is responding", "esrs": "E1-5 Actions and resources", "cdp": "Emissions reduction initiatives"},
     "pillar": "Strategy", "owner": "Facilities manager"},
    {"id": "targets", "title": "Targets", "what": "Emissions targets, base year, and progress against them.",
     "asks": {"secr": None, "uksrs": "S2 metrics and targets: climate-related targets", "esrs": "E1-6 Targets", "cdp": "Emissions targets"},
     "pillar": "Metrics and targets", "owner": "Board"},
    {"id": "transition", "title": "Transition plan", "what": "How the business will reduce emissions over time: levers, timing and funding.",
     "asks": {"secr": None, "uksrs": "S2 strategy: transition plan", "esrs": "E1-1 Transition plan", "cdp": "5.2 Climate transition plan"},
     "pillar": "Strategy", "owner": "Board"},
    {"id": "capital", "title": "Capital for climate", "what": "Money committed to climate-related investment.",
     "asks": {"secr": None, "uksrs": "S2 ¶29(e): capital deployment", "esrs": "E1-1 planned funding", "cdp": None},
     "pillar": "Metrics and targets", "owner": "Finance lead"},
    {"id": "carbon_price", "title": "Internal carbon price", "what": "Whether and how a carbon price is used in decisions.",
     "asks": {"secr": None, "uksrs": "S2 ¶29(f): internal carbon price", "esrs": None, "cdp": "Internal carbon price"},
     "pillar": "Metrics and targets", "owner": "Finance lead"},
    {"id": "risks", "title": "Climate risks and opportunities", "what": "Physical and transition risks, opportunities, and their financial effects.",
     "asks": {"secr": None, "uksrs": "S2 strategy: risks, opportunities and financial effects; ¶29(b)–(d)", "esrs": "E1 impacts, risks and opportunities", "cdp": "Risks and opportunities"},
     "pillar": "Strategy", "owner": "Risk lead"},
    {"id": "scenario", "title": "Scenario analysis", "what": "How the strategy holds up under different climate futures.",
     "asks": {"secr": None, "uksrs": "S2 strategy: climate resilience, using scenario analysis", "esrs": None, "cdp": "5.1 Climate-related scenario analysis"},
     "pillar": "Strategy", "owner": "Risk lead"},
    {"id": "risk_process", "title": "Risk management process", "what": "How climate risks are identified, assessed and managed.",
     "asks": {"secr": None, "uksrs": "S2 risk management", "esrs": None, "cdp": "Risk identification and assessment"},
     "pillar": "Risk management", "owner": "Risk lead"},
    {"id": "governance", "title": "Governance", "what": "Board oversight and management's role, including any link to pay.",
     "asks": {"secr": None, "uksrs": "S2 governance; ¶29(g) remuneration", "esrs": None, "cdp": "Governance"},
     "pillar": "Governance", "owner": "Company secretary"},
]


def _ask(owner: str, what: str) -> Dict[str, str]:
    return {"to": owner, "text": f"Hi, for our climate reporting I need: {what} Could you tell me what we have, or who holds it? Thanks."}


def assess(state: Dict[str, Any]) -> Dict[str, Any]:
    d = state.get("disclosure") or {}
    need = {n["id"]: n for n in d.get("needs", [])}
    ev = state.get("evidence") or {}
    found = [c for c in state.get("found") or [] if c.get("status") != "dismiss"]
    s1_open = [c for c in found if c["scope"] == "Scope 1"]
    s3_open = [c for c in found if c["scope"] == "Scope 3"]
    fleet = [c for c in found if c["category"] == "Fleet"]
    p = (state.get("scenario") or {}).get("portfolio") or {}
    price = (state.get("assumptions") or {}).get("carbon_price")
    acts = [a for a in (state.get("scenario") or {}).get("actions", []) if a.get("selected")]
    has = lambda k: k in ev

    out = {}
    def put(rid, status, detail, refs=(), fix=None, ask=None):
        out[rid] = {"status": status, "detail": detail, "refs": [r for r in refs if r], "fix": fix, "ask": ask}

    # Measured from the bills
    put("energy", "partial" if fleet else "covered" if has("kwh:total") else "missing",
        ("Electricity and gas are measured from the bills. Transport fuel is also asked for by SECR: "
         f"{fleet[0]['title']}." if fleet else "Electricity and gas, measured from the bills, by site and month.") if has("kwh:total") else "No energy use was found.",
        ["ev:kwh:total"] + [f"found:{c['id']}" for c in fleet], ask=_ask("Fleet manager", "fuel used by company vehicles in the year, in litres.") if fleet else None)
    put("scope1", "partial" if s1_open else "covered",
        "Gas burned on site is counted." + (f" Not counted yet: {'; '.join(c['title'] for c in s1_open)}." if s1_open else
                                           " No other fuels, vehicles or refrigerants were found in the files; confirm there are none."),
        ["ev:t:scope1"] + [f"found:{c['id']}" for c in s1_open],
        ask=_ask("Facilities manager", "records of any heating oil, LPG, vehicle fuel or refrigerant top-ups in the year.") if s1_open else None)
    mkt = need.get("market", {})
    put("scope2", "covered" if mkt.get("done") else "partial",
        "Location-based Scope 2 is worked out from the bills." + ("" if mkt.get("done") else " Market-based (needed by CSRD and CDP) needs each supplier's emissions figure."),
        ["ev:t:scope2", "ev:t:scope2m" if has("t:scope2m") else ""], fix=None if mkt.get("done") else "market")
    s3 = need.get("scope3", {})
    put("scope3", "partial" if s3_open else ("covered" if s3.get("done") else "missing"),
        (f"Not measured. Leads from your files: {'; '.join(c['title'] for c in s3_open)}." if s3_open else
         "Recorded as left out of the disclosure, by decision." if s3.get("done") else
         "Not measured: no purchasing, travel, waste or water data in the files. UK SRS allows a one-year relief; CSRD and CDP ask for significant categories."),
        [f"found:{c['id']}" for c in s3_open], fix=None if s3.get("done") else "scope3",
        ask=_ask("Procurement lead", "a spend export by supplier for the year, plus travel and waste records, so we can estimate Scope 3."))
    put("intensity", "covered" if any(k.startswith("int:") for k in ev) else "missing",
        "Emissions per m² of floor area, by site." if any(k.startswith("int:") for k in ev) else "Needs floor areas in the sites list.",
        [next((f"ev:{k}" for k in ev if k.startswith("int:")), "")])
    put("method", "covered", "DESNZ 2025 factors, operational boundary, with every estimate listed in the disclosure draft.",
        ["ev:factor:electricity", "ev:factor:gas"])
    put("actions", "partial" if acts else "missing",
        (f"The plan sets out {len(acts)} costed actions. SECR asks for measures taken in the year, so confirm which, if any, were done." if acts
         else "No actions could be sized from the data."),
        [f"action:{a['id']}" for a in acts[:4]], ask=_ask("Facilities manager", "any energy efficiency work completed in the year (what, where, and when)."))
    tgt = need.get("target", {})
    put("targets", "covered" if tgt.get("done") else "missing",
        "A base year and target are set, and progress is shown." if tgt.get("done") else "No target set yet. It can be set in the disclosure checklist.",
        ["ev:t:target" if has("t:target") else ""], fix=None if tgt.get("done") else "target")
    put("transition", "partial" if acts else "missing",
        (f"The plan is a costed start: {len(acts)} actions, £{p.get('capex', 0):,} for a {p.get('share_of_baseline', 0):.0%} real cut. "
         "A transition plan also needs a timeline, board approval and how it will be funded." if acts else "Nothing to build a plan from yet."),
        [f"action:{a['id']}" for a in acts[:4]], ask=_ask("Board", "approval of the plan's actions, a timeline, and how they will be funded."))
    put("capital", "partial" if p.get("capex") else "missing",
        f"The plan proposes £{p.get('capex', 0):,} of investment; this becomes a disclosure once it is approved and budgeted." if p.get("capex") else "No investment proposed yet.",
        [f"action:{a['id']}" for a in acts[:3]], ask=_ask("Finance lead", "the capital approved for climate-related projects this year."))
    put("carbon_price", "partial" if price else "missing",
        (f"The plan values each tonne at £{price:,.2f} when choosing actions. If the business adopts this as policy, it can be reported as an internal carbon price."
         if price else "No carbon price is used."), [], ask=_ask("Finance lead", "whether we use an internal carbon price in investment decisions, and at what level."))
    for rid, what in [("risks", "the climate-related risks and opportunities on our risk register, and any estimate of their financial effect."),
                      ("scenario", "any climate scenario analysis done (for example a 1.5°C and a higher-warming scenario) and its conclusions."),
                      ("risk_process", "how climate risks are identified and assessed in our risk process, and who reviews them."),
                      ("governance", "how the board oversees climate matters, who in management is responsible, and any link to pay.")]:
        req = next(r for r in REQUIREMENTS if r["id"] == rid)
        put(rid, "missing", "Not in the data: this comes from the business, not from bills. Ask the owner, or note it as a gap.", [], ask=_ask(req["owner"], what))

    reqs = [{**r, **out[r["id"]]} for r in REQUIREMENTS]
    summary = {}
    for f in FRAMEWORKS:
        key = "uksrs" if f["id"] == "tcfd" else f["id"]  # TCFD carries on through UK SRS / IFRS S2
        asked = [r for r in reqs if r["asks"].get(key)]
        summary[f["id"]] = {"asked": len(asked), **{s: sum(r["status"] == s for r in asked) for s in ("covered", "partial", "missing")}}
    return {"frameworks": FRAMEWORKS, "requirements": reqs, "summary": summary}
