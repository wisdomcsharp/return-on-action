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
ACTIONS = {
    "led": {
        "name": "LED lighting retrofit",
        "applies": "Sites still on fluorescent lighting",
        "lighting_share": {"Office": 0.20, "Warehouse": 0.30},
        "saving": 0.55,
        "capex_per_m2": {"Office": 22.0, "Warehouse": 15.0},
        "life_years": 15,
        "source": "Assumption: lighting is 20% (office) / 30% (warehouse) of electricity; LED saves ~55% vs T5/T8",
    },
    "heat_pump": {
        "name": "Air-source heat pump",
        "applies": "Owned offices with a gas boiler",
        "boiler_efficiency": 0.85,
        "scop": 3.0,
        "capex_per_m2": 130.0,
        "life_years": 20,
        "source": "Assumption: boiler 85% efficient, heat pump seasonal COP 3.0, £130/m² installed",
    },
    "destrat": {
        "name": "Destratification fans + zoned heating controls",
        "applies": "Warehouses with warm-air heating",
        "gas_saving": 0.15,
        "capex_per_m2": 9.0,
        "life_years": 12,
        "source": "Assumption: 15% gas saving in high-ceiling warm-air buildings, £9/m²",
    },
    "controls": {
        "name": "Heating and BMS optimisation",
        "applies": "Leased sites, where the building fabric is the landlord's",
        "gas_saving": 0.10,
        "elec_saving": 0.04,
        "capex_per_m2": 6.0,
        "life_years": 8,
        "source": "Assumption: 10% gas / 4% electricity from schedules and set-points, £6/m²",
    },
    "solar": {
        "name": "Rooftop solar PV",
        "applies": "Owned sites with usable roof",
        "kwp_per_m2": 0.18,
        "yield_kwh_per_kwp": 850.0,
        "max_share_of_demand": 0.7,
        "capex_per_kwp": 950.0,
        "life_years": 25,
        "source": "Assumption: 0.18 kWp/m², 850 kWh/kWp/yr (UK), £950/kWp, capped at 70% of site demand",
    },
    "tariff": {
        "name": "Green electricity tariff",
        "applies": "All sites",
        "premium_per_kwh": 0.008,
        "life_years": 1,
        "source": "Assumption: +0.8p/kWh premium. Lowers reported (market-based) electricity emissions only; the energy used and the grid's emissions are unchanged",
    },
}
