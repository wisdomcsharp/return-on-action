"""Reading messy files: site names, dates, free text, files from different sources, and files that are plain broken."""
import pytest

from agent import extract as X
from agent.clean import canonical_site, extract_readings_offline, parse_period
from agent.graph import MissingInput, run
from conftest import BILL_HEADER as H, SAMPLE, SITES


@pytest.mark.parametrize("raw, want", [("LDS warehouse", "Leeds Warehouse"), ("MCR Office", "Manchester Office"), ("london hq ", "London HQ"),
                                       ("London Head Office", "London HQ"), ("Leeds W/H", "Leeds Warehouse"), ("Bristol depot", None)])
def test_site_names_are_matched(raw, want):
    assert canonical_site(raw, SITES)[0] == want


@pytest.mark.parametrize("raw, want", [("Jan-25", (2025, 1)), ("2025-02", (2025, 2)), ("03/2025", (2025, 3)), ("April 2025", (2025, 4)), ("Q2 2025", None)])
def test_periods_are_read(raw, want):
    assert parse_period(raw) == want


def test_readings_are_found_in_an_email():
    rx = {r["month"]: r for r in extract_readings_offline(SAMPLE["facilities_email.txt"], SITES, "email")}
    assert rx[2]["kwh"] == 28140
    assert rx[3]["kwh"] == 23900
    assert rx[3]["confidence"] < rx[2]["confidence"], "a hedged reading gets lower confidence"


class TestMixingSources:
    @pytest.fixture(scope="class")
    def mix(self):
        return run({"sites.csv": "Site,Floor area (m2),Type\nBristol Studio,900,Office\n",
                    "export.csv": "Site,Period,Fuel,Usage\nBristol Studio,2025-01,Electricity,6100\nBristol Studio,2025-02,Electricity,6200\n",
                    "bill.pdf": H + "\"Bristol Studio, 4 Harbour Row\",2025-02,electricity,6150,kWh,,1/3 of a 3-month bill\n"
                                    "Leeds Depot,2025-04,electricity,22940,kWh,5987,page 1\n"}, [])

    def test_a_site_written_with_its_address_is_matched(self, mix):
        assert not any("unknown site" in i["text"] for i in mix["issues"])

    def test_the_same_month_in_two_files_is_counted_once_and_said(self, mix):
        feb = mix["baseline"]["sites"]["Bristol Studio"]["electricity"]
        assert feb["months"] == 2 and round(feb["kwh"]) == (6100 + 6200) * 6
        assert any("in two files" in i["text"] for i in mix["issues"])

    def test_a_billed_site_missing_from_the_sites_list_is_added(self, mix):
        assert "Leeds Depot" in [x["name"] for x in mix["sites"]]

    def test_a_short_year_is_flagged_as_rough(self, mix):
        assert any("only 1 month" in i["text"] for i in mix["issues"])


AWKWARD = {
    "empty": {"a.csv": ""}, "header only": {"a.csv": H}, "binary": {"a.csv": "\x00\x01\xff junk"},
    "bad numbers": {"a.csv": H + "HQ,2024-01,gas,abc,kWh,,\nHQ,2024-13,gas,5,kWh,,\nHQ,Q1 2025,gas,5,kWh,,\n"},
    "credits and zeros": {"a.csv": H + "HQ,2024-01,electricity,-500,kWh,-120,\nHQ,2024-02,electricity,0,kWh,0,\nHQ,2024-03,electricity,1000,kWh,£1,234.56 CR,\n"},
    "impossible sizes": {"s.csv": "Site,Floor area (m2)\nHQ,-50\nDepot,1e9\n"},
    "duplicate headers": {"a.csv": "Site,Site,Period,Usage\nHQ,HQ,2024-01,100\n"},
    "a sentence": {"n.txt": "hello"}, "nothing": {},
}


@pytest.mark.parametrize("files", AWKWARD.values(), ids=AWKWARD.keys())
def test_awkward_uploads_never_crash(files):
    try:
        run(files, [])
    except MissingInput:
        pass  # a plain message saying what to add is fine


def test_semicolon_separated_exports_are_read():
    semi = run({"a.csv": "Site;Period;Fuel;Usage\nHQ;2024-01;electricity;1000\n"}, [])
    assert round(semi["baseline"]["sites"]["HQ"]["electricity"]["kwh"]) == 12000


def test_water_bills_are_not_counted_as_gas():
    water = run({"a.csv": H + "HQ,2024-01,Water,120,m3,300,\nHQ,2024-01,electricity,1000,kWh,250,\n"}, [])
    assert water["baseline"]["sites"]["HQ"]["gas"]["kwh"] == 0
    assert any("Water" in i["text"] for i in water["issues"])


def test_therms_are_converted_to_kwh():
    units = run({"a.csv": H + "HQ,2024-01,gas,100,therms,,\n"}, [])
    assert round(units["baseline"]["sites"]["HQ"]["gas"]["kwh"] / 12) == 2931


def test_an_impossible_reading_is_left_out_and_said():
    huge = run({"a.csv": H + "HQ,2024-01,electricity,1e12,kWh,,\nHQ,2024-02,electricity,1000,kWh,,\n"}, [])
    assert huge["baseline"]["total_t"] < 10
    assert any("can't be right" in i["text"] for i in huge["issues"])


def test_a_bill_with_only_a_cost_is_flagged_as_rough():
    cost_only = run({"bill.webp": H + "Head Office,2024-02,electricity,,,23.51,page 1\n"}, [])
    assert cost_only["baseline"]["total_t"] > 0
    assert any("UK average price" in i["text"] for i in cost_only["issues"])


def test_damaged_or_unsupported_files_get_a_message():
    odd = [X.extract("bad.pdf", "JVBERi0=", "application/pdf"), X.extract("x.docx", "UEsDBA==", ""), X.extract("bad.xlsx", "bm90", "")]
    assert all(o["mode"] == "none" and o["note"] for o in odd)


def test_odd_answers_from_the_model_are_tidied():
    got = X._to_files("x.png", {"bills": [{"site": "HQ", "period_end": "Feb 2024", "months": "three", "fuel": "Electric", "kwh": "1,234"}]})
    assert "1234.0" in next(iter(got.values()))
    assert X._to_files("x.png", {"bills": "nope", "sites": None}) == {}
