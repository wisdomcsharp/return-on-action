"""Optional LLM calls. With no OPENAI_API_KEY the agent still runs, using rules, and says so."""
from __future__ import annotations

import json
import os
from typing import Any, Optional

_client = None


def enabled() -> bool:
    return bool(os.environ.get("OPENAI_API_KEY"))


def model() -> str:
    return os.environ.get("OPENAI_MODEL", "gpt-4.1-mini")


def json_call(system: str, user: str) -> Optional[Any]:
    """Ask for a JSON object. Returns None (never raises) so callers can fall back to rules."""
    global _client
    if not enabled():
        return None
    try:
        if _client is None:
            from openai import OpenAI
            _client = OpenAI()
        r = _client.chat.completions.create(
            model=model(),
            temperature=0,
            response_format={"type": "json_object"},
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        )
        return json.loads(r.choices[0].message.content or "{}")
    except Exception as e:  # network, quota, bad JSON: fall back to rules
        print(f"[llm] falling back to rules: {e}")
        return None
