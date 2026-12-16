"""Beyond electricity and gas: counted row by row with DESNZ 2025 factors where possible, an item to look into where not."""
import pytest

from agent.activity import activities
from agent.graph import run
from conftest import sample_files


def gas_t(res):
    return sum(v["gas"]["t"] for v in res["baseline"]["sites"].values())


def scope1_gaps(res):
    s1 = next(x for x in res["disclosure"]["sections"] if x["id"] == "scope1")
    return [g for g in s1.get("gaps") or [] if "Not counted yet" in g["text"]]


class TestAlsoFound:
    def test_water_bills_become_an_item(self, report):
        assert "Water" in {c["category"] for c in report["found"]}

    def test_the_leaking_site_is_spotted_from_water_per_m2(self, report):
        assert any("Leeds Warehouse uses" in c["detail"] for c in report["found"])

    def test_email_mentions_of_refrigerant_and_fleet_become_items(self, report):
        assert {"Refrigerants", "Fleet"} <= {c["category"] for c in report["found"]}

    def test_every_item_has_a_source_an_owner_and_a_next_step(self, report):
        assert report["found"] and all(c["source"].get("file") and c["owner"] and c["next_step"] for c in report["found"])

    def test_a_triage_decision_is_kept(self, report):
        cid = report["found"][0]["id"]
        tri = run(sample_files(), [{"type": "triage", "card": cid, "status": "dismiss", "by": "Sam"}])
        assert next(c for c in tri["found"] if c["id"] == cid)["status"] == "dismiss"

    def test_scope_1_only_mentioned_in_an_email_is_flagged_in_the_disclosure(self, report_without_records):
        assert scope1_gaps(report_without_records)

    def test_once_the_records_are_uploaded_the_flag_goes(self, report):
        assert not scope1_gaps(report)


class TestCounting:
    def test_water_is_not_counted_in_the_energy_figures(self, report):
        files = sample_files()
        files["energy_bills.csv"] = "\n".join(l for l in files["energy_bills.csv"].splitlines() if ",Water," not in l)
        assert abs(gas_t(report) - gas_t(run(files, []))) < 1e-6

    def test_fuel_card_diesel_is_counted_in_scope_1(self, report):
        litres = sum(float(l.split(",")[3]) for l in sample_files()["fuel_cards.csv"].strip().splitlines()[1:])
        assert report["baseline"]["other"]["cats"]["Fleet"]["t"] == pytest.approx(litres * 2.57082 / 1000, abs=0.01)

    def test_refrigerant_top_ups_are_counted(self, report):
        assert report["baseline"]["other"]["cats"]["Refrigerants"]["t"] == pytest.approx(4.2 * 1924 / 1000, abs=0.01)  # 4.2 kg R410A

    def test_the_scope_1_total_includes_them(self, report):
        cats = report["baseline"]["other"]["cats"]
        assert report["evidence"]["t:scope1"]["value"] == pytest.approx(gas_t(report) + cats["Fleet"]["t"] + cats["Refrigerants"]["t"], abs=0.1)

    def test_water_is_scope_3_reported_beside_the_total_not_in_it(self, report, report_without_records):
        cats = report["baseline"]["other"]["cats"]
        assert cats["Water"]["scope"] == 3
        assert report["baseline"]["total_t"] - report_without_records["baseline"]["total_t"] == pytest.approx(cats["Fleet"]["t"] + cats["Refrigerants"]["t"], abs=0.01)

    def test_vehicle_fuel_is_added_to_energy_use_for_secr(self, report, report_without_records):
        assert report["evidence"]["kwh:other"]["value"] > 0
        assert report["evidence"]["kwh:total"]["value"] > report_without_records["evidence"]["kwh:total"]["value"]

    def test_every_counted_row_shows_its_file_row_and_factor_source(self, report):
        o = next(e for k, e in report["evidence"].items() if k.startswith("o:"))
        assert o["sources"][0].get("row")
        assert "full set" in o["sources"][1]["file"] and "row" in o["sources"][1]["file"]

    def test_gas_oil_and_lpg_are_other_fuels_not_mains_gas(self, report):
        mixed = run({**sample_files(), "fuel.csv": "Site,Period,Fuel,Usage,Unit,Cost (£)\nLeeds Warehouse,Jan-25,Gas oil,3000,litres,2100\nLeeds Warehouse,Feb-25,LPG,900,litres,610",
                     "waste.csv": "Date,Location,Stream,Tonnes\n2025-01-31,Leeds,General waste,1.2"}, [])
        assert gas_t(mixed) == pytest.approx(gas_t(report))
        assert mixed["baseline"]["other"]["cats"]["Other fuels"]["t"] == pytest.approx(3000 * 2.75541 / 1000 + 900 * 1.55713 / 1000, abs=0.01)
        assert any(c["category"] == "Waste" and c["source"]["file"] == "waste.csv" for c in mixed["found"]), "a table without a unit is still an item"

    def test_travel_and_waste_each_get_their_own_factor(self):
        tv = {a["key"]: a for a in activities({
            "travel.csv": "Traveller,Mode,Distance,Class\nA,Flight to New York,5540 km,Economy long-haul\nB,Hotel in Leeds,2 nights,\nC,Own car mileage claim,80 miles,\nD,Train,300 km,",
            "waste.csv": "Month,Stream,Route,Weight (kg)\n2025-01,General waste,Landfill,1200\n2025-01,Mixed recycling,Recycled,800"}, [])}
        assert {"flight_long", "hotel_uk", "grey_car", "rail"} <= set(tv) and tv["grey_car"]["unit"] == "miles"
        assert tv["waste_landfill"]["kg"] == pytest.approx(1.2 * 520.5327, abs=0.01), "kg are turned into tonnes"
        assert tv["waste_recycled"]["qty"] == 0.8
