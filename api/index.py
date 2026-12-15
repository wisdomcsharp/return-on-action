"""HTTP API for the Return on Action agent (FastAPI; runs locally with uvicorn and on Vercel as a Python function)."""
import os
import pathlib
import sys

sys.path.insert(0, os.path.dirname(__file__))

# Local runs: read OPENAI_API_KEY etc. from .env.local or .env (both git-ignored). On Vercel the
# project's environment variables are used instead. Values already set in the environment win.
for _name in (".env.local", ".env"):
    _path = pathlib.Path(__file__).resolve().parent.parent / _name
    if _path.exists():
        for _line in _path.read_text().splitlines():
            _k, _sep, _v = _line.partition("=")
            if _sep and _k.strip() and not _k.strip().startswith("#"):
                os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))

from fastapi import Body, FastAPI, HTTPException  # noqa: E402

from agent import llm  # noqa: E402
from agent.finance import simulate  # noqa: E402
from agent.graph import MissingInput, complete_assumptions, make_brief, run  # noqa: E402

SAMPLE = pathlib.Path(__file__).resolve().parent.parent / "data" / "sample"
app = FastAPI(title="Return on Action")


def sample_files():
    return {p.name: p.read_text() for p in sorted(SAMPLE.iterdir()) if p.suffix in (".csv", ".txt")}


@app.get("/api/health")
def health():
    return {"ok": True, "ai": llm.enabled(), "model": llm.model() if llm.enabled() else None}


@app.get("/api/sample")
def sample():
    return {"files": sample_files()}


@app.get("/api/assumptions")
def assumptions():
    from agent.reference import ASSUMPTION_SOURCES, DEFAULT_ASSUMPTIONS
    return {"defaults": DEFAULT_ASSUMPTIONS, "sources": ASSUMPTION_SOURCES}


@app.post("/api/analyse")
def analyse(body: dict = Body(default={})):
    files = body.get("files") or sample_files()
    try:
        return run(files, body.get("feedback"), body.get("assumptions"))
    except MissingInput as e:
        raise HTTPException(status_code=422, detail=str(e))


@app.post("/api/simulate")
def resimulate(body: dict = Body(...)):
    """Fast path for the sliders: re-price the same actions under new assumptions (no AI call)."""
    a = complete_assumptions(body.get("assumptions") or {}, body["prices"])
    scenario = simulate(body["actions"], a, body["total_t"], body.get("include") or [], body.get("exclude") or [])
    brief, mode = make_brief(scenario, body["total_t"], a, ai=False)
    return {"scenario": scenario, "brief": brief, "brief_mode": mode, "assumptions": a}


@app.post("/api/brief")
def redraft(body: dict = Body(...)):
    a = complete_assumptions(body.get("assumptions") or {}, body["prices"])
    brief, mode = make_brief(body["scenario"], body["total_t"], a, ai=True)
    return {"brief": brief, "brief_mode": mode}
