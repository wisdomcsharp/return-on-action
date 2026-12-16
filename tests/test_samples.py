"""Random sample companies: each one different, each one messy, each one handled."""
import pytest

from agent.graph import run
from agent.samples import generate

SEEDS = range(25)


@pytest.mark.parametrize("seed", SEEDS)
def test_each_sample_company_builds_a_plan_and_its_mess_is_caught(seed):
    r = run(generate(seed)["files"], [])
    txt = " ".join(i["text"] for i in r["issues"])
    for mess in ("duplicate", "no kWh on the bill", "too high"):
        assert mess in txt
    assert "unknown site" not in txt
    assert r["scenario"]["portfolio"]["ids"]


def test_every_sample_company_is_different():
    assert len({generate(s)["name"] for s in SEEDS}) == len(SEEDS)
