"""Team storage in Postgres (Neon on Vercel). Off unless DATABASE_URL is set; the app then keeps
everything in the browser instead, as before.

A team is everyone who signs in with the same password, so they share reports and the decision log.
Tables are created on first use, so a new database needs no setup.
"""
from __future__ import annotations

import hashlib
import json
import os
from contextlib import contextmanager
from typing import Any, Dict, List, Optional

SCHEMA = """
CREATE TABLE IF NOT EXISTS roa_reports (
    team       TEXT NOT NULL,
    id         TEXT NOT NULL,
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team, id)
);
CREATE TABLE IF NOT EXISTS roa_companies (
    team       TEXT PRIMARY KEY,
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS roa_decisions (
    team       TEXT PRIMARY KEY,
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
"""

_ready = False


def enabled() -> bool:
    return bool(os.environ.get("DATABASE_URL"))


def team_for(cookie: str) -> str:
    """A stable, non-reversible team id from the sign-in cookie (or 'local' when there is no password)."""
    return hashlib.sha256(f"roa-team:{cookie}".encode()).hexdigest()[:24] if cookie else "local"


@contextmanager
def _conn():
    global _ready
    import psycopg2  # imported here so the app runs without it when storage is off

    # A short-lived connection per request through Neon's pooler suits serverless functions:
    # nothing is held open between requests, so the connection limit is never a concern.
    conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=10)
    try:
        if not _ready:
            with conn.cursor() as cur:
                cur.execute(SCHEMA)
            conn.commit()
            _ready = True
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def load(team: str) -> Dict[str, Any]:
    with _conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT data FROM roa_reports WHERE team = %s ORDER BY (data->>'created') DESC", (team,))
        reports = [r[0] for r in cur.fetchall()]
        cur.execute("SELECT data FROM roa_decisions WHERE team = %s", (team,))
        row = cur.fetchone()
        cur.execute("SELECT data FROM roa_companies WHERE team = %s", (team,))
        co = cur.fetchone()
    return {"reports": reports, "memory": row[0] if row else None, "companies": co[0] if co else None}


def save_companies(team: str, companies: List[Dict[str, Any]]) -> None:
    with _conn() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO roa_companies (team, data, updated_at) VALUES (%s, %s, now()) "
            "ON CONFLICT (team) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
            (team, json.dumps(companies)))


def save_report(team: str, report: Dict[str, Any]) -> None:
    with _conn() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO roa_reports (team, id, data, updated_at) VALUES (%s, %s, %s, now()) "
            "ON CONFLICT (team, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
            (team, str(report["id"]), json.dumps(report)))


def delete_report(team: str, id: str) -> None:
    with _conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM roa_reports WHERE team = %s AND id = %s", (team, id))


def save_memory(team: str, memory: Any) -> None:
    """The decision log, one list per company: {company id: [decisions]}."""
    with _conn() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO roa_decisions (team, data, updated_at) VALUES (%s, %s, now()) "
            "ON CONFLICT (team) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
            (team, json.dumps(memory)))


def status(team: Optional[str] = None) -> Dict[str, Any]:
    return {"enabled": enabled(), "team": team}
