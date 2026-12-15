"""Reference data: emission factors and the engineering assumptions behind each action.

Every value here is shown to the user as evidence, so each one carries its source.
Assumptions are deliberately simple and editable; they are typical UK figures, not a survey.
"""

FACTORS = {
    "electricity": {
        "kg_per_kwh": 0.17700,
        "scope": "Scope 2 (location-based)",
        "source": "DESNZ GHG conversion factors 2025 — UK electricity, generation",
    },
    "gas": {
        "kg_per_kwh": 0.18296,
        "scope": "Scope 1",
        "source": "DESNZ GHG conversion factors 2025 — natural gas, kWh (gross CV)",
    },
}

# UK averages from official sources, so a report starts from defensible numbers. The UI shows each source
# and a company's own bill prices can replace the averages in one click.
DEFAULT_ASSUMPTIONS = {
    "elec_price": 0.2451,      # £/kWh
    "gas_price": 0.0528,       # £/kWh
    "carbon_price": 49.41,     # £/tCO2e
    "discount_rate": 0.03,     # real, for NPV
    "horizon_years": 10,
    "budget": 250000.0,        # £ capex available
}

ASSUMPTION_SOURCES = {
    "elec_price": {"label": "Average UK business electricity price, Q2 2026, incl. Climate Change Levy",
                   "source": "DESNZ Quarterly Energy Prices, Sept 2026 (tables 3.4.1–3.4.2)",
                   "url": "https://www.gov.uk/government/statistics/quarterly-energy-prices-september-2026"},
    "gas_price": {"label": "Average UK business gas price, Q2 2026, incl. Climate Change Levy",
                  "source": "DESNZ Quarterly Energy Prices, Sept 2026 (tables 3.4.1–3.4.2)",
                  "url": "https://www.gov.uk/government/statistics/quarterly-energy-prices-september-2026"},
    "carbon_price": {"label": "UK Emissions Trading Scheme carbon price for 2026, used as a shadow price",
                     "source": "UK ETS carbon price determination 2026 (GOV.UK)",
                     "url": "https://www.gov.uk/government/publications/determinations-of-the-uk-ets-carbon-price/uk-ets-carbon-price-for-use-in-civil-penalties-2026"},
    "discount_rate": {"label": "HM Treasury Green Book discount rate (public-sector standard; many firms use 6–10%)",
                      "source": "HM Treasury Green Book, discounting guidance 2026",
                      "url": "https://www.gov.uk/government/publications/green-book-supplementary-guidance-discounting"},
    "horizon_years": {"label": "Appraisal period; each action is counted for its own working life up to this", "source": "", "url": ""},
    "budget": {"label": "Capital you have to spend this round", "source": "", "url": ""},
}

# Action library. Each action says where it applies and how it changes energy use.
# Every figure carries its evidence, labelled by strength:
#   official  = UK government statistics or a government-funded field trial
#   industry  = a recognised industry body's guide or published case studies
#   estimate  = our working figure where no official source exists; replace with a quote
CT_LIGHTING = "https://www.carbontrust.com/sites/default/files/documents/resource/public/Lighting-guide.pdf"
DESNZ_SOLAR = "https://www.gov.uk/government/statistics/solar-pv-cost-data"
DESNZ_LOAD = "https://www.gov.uk/government/statistics/quarterly-and-annual-load-factors"
ESC_EOH = "https://es.catapult.org.uk/news/heat-pumps-shown-to-be-three-times-more-efficient-than-gas-boilers/"


def ev(what, value, basis, note, source="", url=""):
    return {"what": what, "value": value, "basis": basis, "note": note, "source": source, "url": url}


ACTIONS = {
    "led": {
        "name": "LED lighting retrofit",
        "applies": "Sites still on fluorescent lighting",
        "lighting_share": {"Office": 0.20, "Warehouse": 0.30},
        "saving": 0.55,
        "capex_per_m2": {"Office": 22.0, "Warehouse": 15.0},
        "life_years": 15,
        "source": "Lighting 20% (office) / 30% (warehouse) of electricity; LED saves 55% vs T5/T8 tubes",
        "evidence": [
            ev("LED saving vs fluorescent", "55%", "industry",
               "Carbon Trust: LED saves up to 80% vs older lamps; its case studies saved 62–63%. 55% is used because T5/T8 tubes are already fairly efficient.",
               "Carbon Trust Lighting Guide", CT_LIGHTING),
            ev("Lighting's share of electricity", "20% office · 30% warehouse", "industry",
               "Carbon Trust: from under 5% (heavy industry) to 50%+ (retail). Sub-metering would replace this.",
               "Carbon Trust Lighting Guide", CT_LIGHTING),
            ev("Installed cost", "£22/m² office · £15/m² warehouse", "estimate",
               "No official UK cost per m². Replace with an installer quote."),
            ev("Life", "15 years", "estimate", "Typical LED fitting life at office operating hours."),
        ],
    },
    "heat_pump": {
        "name": "Air-source heat pump",
        "applies": "Owned offices with a gas boiler",
        "boiler_efficiency": 0.85,
        "scop": 2.8,
        "capex_per_m2": 130.0,
        "life_years": 20,
        "source": "Heat pump seasonal efficiency 2.8 (UK field trial median); boiler 85%; £130/m² installed",
        "evidence": [
            ev("Heat pump seasonal efficiency", "2.8", "official",
               "Median for air-source heat pumps across 742 monitored UK systems (Electrification of Heat trial, government funded; homes, not offices).",
               "Energy Systems Catapult for DESNZ", ESC_EOH),
            ev("Existing boiler efficiency", "85%", "estimate", "Typical for a gas boiler of 2009–2016 vintage. Check the plant's service records."),
            ev("Installed cost", "£130/m²", "estimate",
               "No official UK cost for commercial heat pumps; installers quote roughly £900–1,500 per kW. Replace with a quote."),
            ev("Life", "20 years", "estimate", "Typical manufacturer design life."),
        ],
    },
    "destrat": {
        "name": "Destratification fans + zoned heating controls",
        "applies": "Warehouses with warm-air heating",
        "gas_saving": 0.15,
        "capex_per_m2": 9.0,
        "life_years": 12,
        "source": "15% gas saving in high-ceiling warm-air buildings, £9/m²",
        "evidence": [
            ev("Gas saving", "15%", "estimate",
               "Published claims are around 20% for high warm-air buildings and one measured warehouse trial found 19%; 15% is used to stay conservative."),
            ev("Installed cost", "£9/m²", "estimate", "No official figure. Replace with a quote."),
            ev("Life", "12 years", "estimate", "Typical fan and controls life."),
        ],
    },
    "controls": {
        "name": "Heating and BMS optimisation",
        "applies": "Leased sites, where the building fabric is the landlord's",
        "gas_saving": 0.10,
        "elec_saving": 0.04,
        "capex_per_m2": 6.0,
        "life_years": 8,
        "source": "10% gas / 4% electricity from schedules and set-points, £6/m²",
        "evidence": [
            ev("Gas and electricity saving", "10% gas · 4% electricity", "estimate",
               "From fixing heating schedules and set-points. No official UK figure; a BMS audit would confirm."),
            ev("Cost", "£6/m²", "estimate", "Commissioning and controls work. Replace with a quote."),
            ev("Life", "8 years", "estimate", "Settings drift; plan a re-commission."),
        ],
    },
    "solar": {
        "name": "Rooftop solar PV",
        "applies": "Owned sites with usable roof",
        "kwp_per_m2": 0.18,
        "yield_kwh_per_kwp": 806.0,
        "max_share_of_demand": 0.7,
        "capex_per_kwp": 1259.0,
        "life_years": 25,
        "source": "£1,259 per kW installed and 806 kWh per kW a year (UK official figures); 0.18 kW per m² of roof; capped at 70% of site demand",
        "evidence": [
            ev("Installed cost", "£1,259 per kW", "official",
               "Mean cost of 4,368 non-domestic 10–50 kW installs, Apr 2025–Mar 2026. Bigger systems usually cost less per kW, so this is cautious.",
               "DESNZ Solar PV cost data 2025/26", DESNZ_SOLAR),
            ev("Output", "806 kWh per kW a year", "official",
               "UK median solar load factor of 9.2% in 2024/25 (a dull year): 9.2% × 8,760 hours.",
               "DESNZ Feed-in Tariff load factor analysis 2024/25", DESNZ_LOAD),
            ev("Panels per m² of roof", "0.18 kW", "estimate", "Modern ~430 W panels with spacing and access routes."),
            ev("Share of demand covered", "up to 70%", "estimate", "Keeps most output used on site rather than exported."),
            ev("Life", "25 years", "industry", "Typical panel performance warranty."),
        ],
    },
    "tariff": {
        "name": "Green electricity tariff",
        "applies": "All sites",
        "premium_per_kwh": 0.008,
        "life_years": 1,
        "source": "+0.8p/kWh premium. Lowers reported (market-based) electricity emissions only; the energy used and the grid's emissions are unchanged",
        "evidence": [
            ev("Price premium", "+0.8p per kWh", "estimate", "Varies by supplier and contract. Replace with your supplier's quote."),
        ],
    },
}
