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
from typing import Any  # noqa: E402

from fastapi import Body, FastAPI, HTTPException, Request  # noqa: E402
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse  # noqa: E402

from agent import llm  # noqa: E402
from agent.finance import simulate  # noqa: E402
from agent.graph import MissingInput, complete_assumptions, make_brief, run  # noqa: E402
import store  # noqa: E402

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
    # Machines push readings with their own secret key instead of the sign-in cookie (see feeds.py).
    if password and request.url.path not in open_paths and not request.url.path.startswith("/api/feeds/push/"):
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
        res = RedirectResponse("/", status_code=303)
        res.set_cookie(COOKIE, _token(password), max_age=60 * 60 * 24 * 30, httponly=True,
                       secure=request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https", samesite="lax")
        return res
    return RedirectResponse("/?wrong=1", status_code=303)


@app.get("/robots.txt", response_class=PlainTextResponse)
def robots():
    return "User-agent: *\nDisallow: /\n\n# This site does not permit crawling, indexing or use for AI training.\n"


# Team storage: reports and the decision log, shared by everyone with the same password.
def _team(request: Request) -> str:
    return store.team_for(request.cookies.get(COOKIE, "") if os.environ.get("DEMO_PASSWORD") else "")


@app.get("/api/store")
def store_load(request: Request):
    if not store.enabled():
        return {"enabled": False}
    try:
        return {"enabled": True, **store.load(_team(request))}
    except Exception as e:  # database unreachable: the browser keeps working on its own copy
        print(f"[store] load failed: {e}")
        return {"enabled": False, "error": "Team storage is unavailable; saving in this browser for now."}


@app.put("/api/store/reports/{id}")
def store_report(id: str, request: Request, report: dict = Body(...)):
    if not store.enabled():
        raise HTTPException(404, "Team storage is off")
    if str(report.get("id")) != id:
        raise HTTPException(400, "Report id does not match")
    store.save_report(_team(request), report)
    return {"ok": True}


@app.delete("/api/store/reports/{id}")
def store_delete(id: str, request: Request):
    if not store.enabled():
        raise HTTPException(404, "Team storage is off")
    store.delete_report(_team(request), id)
    return {"ok": True}


@app.put("/api/store/companies")
def store_companies(request: Request, companies: list = Body(...)):
    if not store.enabled():
        raise HTTPException(404, "Team storage is off")
    store.save_companies(_team(request), companies)
    return {"ok": True}


@app.put("/api/store/memory")
def store_memory(request: Request, memory: Any = Body(...)):
    if not store.enabled():
        raise HTTPException(404, "Team storage is off")
    store.save_memory(_team(request), memory)
    return {"ok": True}


@app.post("/api/extract")
def extract_file(body: dict = Body(...)):
    """Read a PDF, image or Excel file into bill or site rows (once, on upload)."""
    from agent.extract import extract
    if len(body.get("data", "")) > 6_000_000:
        raise HTTPException(413, "That file is too large to read here (over about 4 MB). Split it, or export it as CSV.")
    try:
        return extract(str(body.get("name", "file")), str(body.get("data", "")), str(body.get("type", "")))
    except Exception as e:
        print(f"[extract] {body.get('name')}: {e}")
        return {"files": {}, "mode": "none", "note": f"{body.get('name')} couldn't be opened. Is it a valid file?"}


@app.get("/api/health")
def health():
    return {"ok": True, "ai": llm.enabled(), "model": llm.model() if llm.enabled() else None}


@app.get("/api/sample")
def sample(random: int = 0):
    """The fixed sample (used by the tests and the first report), or a new made-up company each call."""
    if random:
        import secrets
        from agent.samples import generate
        return generate(secrets.randbelow(10**9))
    return {"files": sample_files()}


@app.get("/api/assumptions")
def assumptions():
    from agent.reference import ASSUMPTION_SOURCES, DEFAULT_ASSUMPTIONS
    return {"defaults": DEFAULT_ASSUMPTIONS, "sources": ASSUMPTION_SOURCES}


@app.post("/api/analyse")
def analyse(body: dict = Body(default={})):
    files = body.get("files") or sample_files()
    try:
        return run(files, body.get("feedback"), body.get("assumptions"), body.get("known"))
    except MissingInput as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:  # never a bare 500: say what happened, and log the detail
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=422, detail=f"Something in these files tripped up the agent ({type(e).__name__}). "
                                                    "Try removing the last file you added; if that fixes it, send us that file.")


@app.post("/api/ask")
def ask_endpoint(body: dict = Body(...)):
    """A question about one report, answered from its own data with references (see agent/ask.py)."""
    from agent.ask import ask
    try:
        return ask(body.get("question", ""), body.get("result") or {}, body.get("files") or [], body.get("decisions") or [])
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=422, detail=f"Couldn't answer that just now ({type(e).__name__}). Try rephrasing it.")


@app.post("/api/frameworks")
def frameworks_endpoint(body: dict = Body(...)):
    """Re-check the framework map after a typed answer, without re-running the whole agent or the AI."""
    from agent.frameworks import assess
    res = body.get("result") or {}
    state = {**res, "files": body.get("files") or {}, "feedback": body.get("feedback") or []}
    return assess(state, matches=(res.get("frameworks") or {}).get("matches") or [])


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


@app.post("/api/model")
def company_model(body: dict = Body(...)):
    """The company model: every report and decision joined into one picture (see agent/model.py)."""
    from agent.model import build
    return build(body.get("reports") or [], body.get("memory") or [])


# Live feeds (see feeds.py)
@app.post("/api/feeds/pull")
def feed_pull(body: dict = Body(...)):
    import feeds
    try:
        return feeds.pull(str(body.get("url") or ""))
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/api/feeds/sample-meter")
def feed_sample(site: str = "Head office", kwh: float = 200000):
    import feeds
    return feeds.sample_meter(site[:80], kwh)


@app.post("/api/feeds")
def feed_create(request: Request, body: dict = Body(...)):
    import feeds
    return feeds.create(_team(request), str(body.get("name") or "Feed"))


@app.get("/api/feeds/{fid}")
def feed_read(fid: str, request: Request):
    import feeds
    r = feeds.read(_team(request), fid)
    if not r:
        raise HTTPException(404, "That feed isn't in this workspace.")
    return r


@app.post("/api/feeds/push/{token}")
async def feed_push(token: str, request: Request):
    """Readings from a meter, building system or accounting tool: CSV in the body, the feed's secret key in the address."""
    import feeds
    body = (await request.body()).decode("utf-8-sig", errors="replace")
    try:
        return feeds.push(token, body)
    except KeyError as e:
        raise HTTPException(404, str(e).strip("'"))
    except ValueError as e:
        raise HTTPException(422, str(e))
