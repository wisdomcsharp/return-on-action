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

DEFAULT_ASSUMPTIONS = {
    "elec_price": None,        # £/kWh — None means "derive from the bills"
    "gas_price": None,         # £/kWh — None means "derive from the bills"
    "carbon_price": 0.0,       # £/tCO2e internal carbon price
    "discount_rate": 0.08,     # for NPV
    "horizon_years": 10,
    "budget": 250000.0,        # £ capex available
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
        "name": "Renewable (REGO-backed) electricity tariff",
        "applies": "All sites",
        "premium_per_kwh": 0.008,
        "life_years": 1,
        "source": "Assumption: +0.8p/kWh premium. Cuts market-based Scope 2 only — not location-based emissions or cost",
    },
}
