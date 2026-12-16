"""Live data: feeds that keep a report up to date without anyone uploading files.

Three kinds:
- link: a CSV the company already publishes (a Google Sheet, a SharePoint or supplier portal export), pulled
  again on "Sync". Only public https addresses are fetched, never anything on a private network.
- push: a meter, a building management system or an accounting tool posts readings to a private address
  with a secret key. Kept in Postgres when team storage is on, in memory otherwise (fine on a laptop).
- sample: a made-up half-hourly meter for the last four weeks, so the flow can be tried without hardware.
"""
from __future__ import annotations

import hashlib
import ipaddress
import secrets
import socket
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from urllib.parse import urlparse

import store

MAX_BYTES = 3_000_000
_MEMORY: Dict[str, Dict[str, Any]] = {}  # push feeds when there is no database
SCHEMA = """
CREATE TABLE IF NOT EXISTS roa_feeds (
    id         TEXT PRIMARY KEY,
    team       TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    data       TEXT NOT NULL DEFAULT '',
    rows       INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ
);
"""


def _hash(token: str) -> str:
    return hashlib.sha256(f"roa-feed:{token}".encode()).hexdigest()


# --- link feeds -------------------------------------------------------------------------------------

def _public(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            return False
    return True


def csv_url(url: str) -> str:
    """A Google Sheets link as people copy it → its CSV export; anything else unchanged."""
    u = urlparse(url.strip())
    if u.netloc == "docs.google.com" and "/spreadsheets/d/" in u.path and "/export" not in u.path:
        sheet = u.path.split("/spreadsheets/d/")[1].split("/")[0]
        gid = dict(p.split("=", 1) for p in (u.fragment or u.query).replace("#", "&").split("&") if "=" in p).get("gid", "0")
        return f"https://docs.google.com/spreadsheets/d/{sheet}/export?format=csv&gid={gid}"
    return url.strip()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def pull(url: str, hops: int = 3) -> Dict[str, Any]:
    url = csv_url(url)
    u = urlparse(url)
    if u.scheme != "https" or not u.hostname:
        raise ValueError("Use an https:// link to a CSV file.")
    if not _public(u.hostname):
        raise ValueError("That address isn't on the public internet, so it can't be reached from here.")
    opener = urllib.request.build_opener(_NoRedirect)
    req = urllib.request.Request(url, headers={"User-Agent": "ReturnOnAction/1.0 (data feed)", "Accept": "text/csv,text/plain,*/*"})
    try:
        with opener.open(req, timeout=12) as r:
            data = r.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as e:
        if e.code in (301, 302, 303, 307, 308) and hops and e.headers.get("Location"):
            return pull(urllib.parse.urljoin(url, e.headers["Location"]), hops - 1)  # each hop is checked again
        raise ValueError(f"The link answered with an error ({e.code}). Check it opens without signing in.")
    except (urllib.error.URLError, TimeoutError) as e:
        raise ValueError(f"Couldn't reach that link ({getattr(e, 'reason', e)}).")
    if len(data) > MAX_BYTES:
        raise ValueError("That file is over 3 MB. Link to a smaller export, such as one year.")
    text = data.decode("utf-8-sig", errors="replace")
    if text.lstrip().lower().startswith(("<!doctype", "<html")):
        raise ValueError("That link opens a web page, not a CSV file. Share it as 'anyone with the link' or use its CSV export link.")
    return {"text": text, "rows": max(0, text.count("\n") - 1), "at": datetime.now(timezone.utc).isoformat()}


# --- push feeds -------------------------------------------------------------------------------------

def _db():
    return store.enabled()


def create(team: str, name: str) -> Dict[str, Any]:
    token = secrets.token_urlsafe(24)
    fid = secrets.token_hex(6)
    row = {"id": fid, "team": team, "token_hash": _hash(token), "name": name[:80] or "Feed", "data": "", "rows": 0, "updated_at": None}
    if _db():
        with store._conn() as conn, conn.cursor() as cur:
            cur.execute(SCHEMA)
            cur.execute("INSERT INTO roa_feeds (id, team, token_hash, name) VALUES (%s, %s, %s, %s)", (fid, team, row["token_hash"], row["name"]))
    else:
        _MEMORY[fid] = row
    return {"id": fid, "token": token}


def push(token: str, text: str) -> Dict[str, Any]:
    """Append readings (CSV with a header; repeated headers are dropped) to the feed this key belongs to."""
    h = _hash(token)
    lines = [ln for ln in text.replace("\r\n", "\n").split("\n") if ln.strip()]
    if not lines:
        raise ValueError("No readings in the request.")
    if len(text) > MAX_BYTES:
        raise ValueError("Over 3 MB in one request: send smaller batches.")
    now = datetime.now(timezone.utc)
    if _db():
        with store._conn() as conn, conn.cursor() as cur:
            cur.execute(SCHEMA)
            cur.execute("SELECT id, data FROM roa_feeds WHERE token_hash = %s", (h,))
            row = cur.fetchone()
            if not row:
                raise KeyError("Unknown feed key.")
            data = _append(row[1], lines)
            cur.execute("UPDATE roa_feeds SET data = %s, rows = %s, updated_at = %s WHERE id = %s", (data, data.count("\n") - 1, now, row[0]))
            return {"ok": True, "rows": data.count("\n") - 1}
    row = next((r for r in _MEMORY.values() if r["token_hash"] == h), None)
    if not row:
        raise KeyError("Unknown feed key.")
    row["data"] = _append(row["data"], lines)
    row["rows"], row["updated_at"] = row["data"].count("\n") - 1, now
    return {"ok": True, "rows": row["rows"]}


def _append(data: str, lines) -> str:
    have = data.split("\n", 1)[0] if data else ""
    head, body = lines[0], lines[1:]
    if not have:
        out = head + "\n" + "\n".join(body)
    elif head.strip().lower() == have.strip().lower():
        out = data.rstrip("\n") + ("\n" + "\n".join(body) if body else "")
    else:  # no header in this batch: every line is a reading
        out = data.rstrip("\n") + "\n" + "\n".join(lines)
    # Keep the most recent 60,000 readings (over a year of half-hourly data).
    rows = out.rstrip("\n").split("\n")
    return "\n".join(rows[:1] + rows[1:][-60000:]) + "\n"


def read(team: str, fid: str) -> Optional[Dict[str, Any]]:
    if _db():
        with store._conn() as conn, conn.cursor() as cur:
            cur.execute(SCHEMA)
            cur.execute("SELECT name, data, rows, updated_at FROM roa_feeds WHERE id = %s AND team = %s", (fid, team))
            r = cur.fetchone()
            return {"name": r[0], "text": r[1], "rows": r[2], "at": r[3].isoformat() if r[3] else None} if r else None
    r = _MEMORY.get(fid)
    return {"name": r["name"], "text": r["data"], "rows": r["rows"], "at": r["updated_at"].isoformat() if r["updated_at"] else None} if r and r["team"] == team else None


# --- sample feed ------------------------------------------------------------------------------------

def sample_meter(site: str, annual_kwh: float) -> Dict[str, Any]:
    """The last four weeks of made-up half-hourly readings for one site, ending now: what a smart meter feed looks like."""
    import random
    rng = random.Random(f"{site}:{datetime.now(timezone.utc).date()}")
    avg = max(annual_kwh, 20000) / 8760
    end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0, tzinfo=None)
    start = end - timedelta(days=28)
    quiet = {d for d in range(29) if rng.random() < 0.2}
    rows = ["Timestamp,Site,kWh"]
    t = start
    while t < end:
        working = t.weekday() < 5 and 7 <= t.hour < 19
        kw = (avg * 1.75 if working else avg * (0.5 if (t - start).days in quiet else 0.62)) * rng.uniform(0.9, 1.1)
        rows.append(f"{t:%Y-%m-%d %H:%M},{site},{kw / 2:.2f}")
        t += timedelta(minutes=30)
    text = "\n".join(rows) + "\n"
    return {"text": text, "rows": len(rows) - 1, "at": datetime.now(timezone.utc).isoformat()}

