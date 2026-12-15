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

import hashlib  # noqa: E402
import hmac  # noqa: E402
import urllib.parse  # noqa: E402

from fastapi import Body, FastAPI, HTTPException, Request  # noqa: E402
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse  # noqa: E402

from agent import llm  # noqa: E402
from agent.finance import simulate  # noqa: E402
from agent.graph import MissingInput, complete_assumptions, make_brief, run  # noqa: E402

SAMPLE = pathlib.Path(__file__).resolve().parent.parent / "data" / "sample"
app = FastAPI(title="Return on Action")


def sample_files():
    return {p.name: p.read_text() for p in sorted(SAMPLE.iterdir()) if p.suffix in (".csv", ".txt")}


# Password gate (matches middleware.ts). Off unless DEMO_PASSWORD is set.
COOKIE = "roa_pass"


def _token(password: str) -> str:
    return hashlib.sha256(f"roa:{password}".encode()).hexdigest()


@app.middleware("http")
async def gate(request: Request, call_next):
    password = os.environ.get("DEMO_PASSWORD")
    open_paths = ("/api/login", "/api/health", "/robots.txt")
    if password and request.url.path not in open_paths:
        if not hmac.compare_digest(request.cookies.get(COOKIE, ""), _token(password)):
            return JSONResponse({"detail": "Not signed in"}, status_code=401)
    response = await call_next(request)
    response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
    return response


@app.post("/api/login")
async def login(request: Request):
    form = urllib.parse.parse_qs((await request.body()).decode())
    given = (form.get("password") or [""])[0]
    password = os.environ.get("DEMO_PASSWORD", "")
    if password and hmac.compare_digest(given, password):
        res = RedirectResponse("/Annwn", status_code=303)
        res.set_cookie(COOKIE, _token(password), max_age=60 * 60 * 24 * 30, httponly=True,
                       secure=request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https", samesite="lax")
        return res
    return RedirectResponse("/Annwn?wrong=1", status_code=303)


@app.get("/robots.txt", response_class=PlainTextResponse)
def robots():
    return "User-agent: *\nDisallow: /\n\n# This site does not permit crawling, indexing or use for AI training.\n"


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
