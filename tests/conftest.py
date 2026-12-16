"""Shared set-up for the tests.

The tests run on rules only, so they're fast, free and give the same answer every time. To include the AI steps,
run `npm run test:ai` (it sets TEST_WITH_AI=1 and uses the key in .env.local).
"""
import os
import pathlib
import sys

import pytest


ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "api"))

if os.environ.get("TEST_WITH_AI") != "1":
    os.environ["OPENAI_API_KEY"] = ""

from agent.graph import run  # noqa: E402

SITES = ["London HQ", "Manchester Office", "Leeds Warehouse"]
SAMPLE = {p.name: p.read_text() for p in sorted((ROOT / "data" / "sample").iterdir()) if p.suffix in (".csv", ".txt")}
BILL_HEADER = "Site,Period,Fuel,Usage,Unit,Cost (£),Notes\n"


def sample_files(without=()):
    """A fresh copy of the sample company's files, optionally without some of them."""
    return {k: v for k, v in SAMPLE.items() if k not in without}


def by_id(items):
    return {x["id"]: x for x in items}


@pytest.fixture(scope="session")
def report():
    """The sample company, analysed once and shared by every test that only reads it."""
    return run(sample_files(), [])


@pytest.fixture(scope="session")
def report_without_records():
    """The sample company without its fuel cards and F-gas log: vans and air-con are only mentioned in an email."""
    return run(sample_files(without=("fuel_cards.csv", "fgas_log.csv")), [])
