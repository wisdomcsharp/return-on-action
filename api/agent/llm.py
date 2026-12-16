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


def json_call(system: str, user: str, images: Optional[list] = None) -> Optional[Any]:
    """Ask for a JSON object. Returns None (never raises) so callers can fall back to rules."""
    global _client
    if not enabled():
        return None
    try:
        if _client is None:
            from openai import OpenAI
            _client = OpenAI()
        args = dict(model=model(), response_format={"type": "json_object"},
                    messages=[{"role": "system", "content": system},
                              {"role": "user", "content": user if not images else
                               [{"type": "text", "text": user}] + [{"type": "image_url", "image_url": {"url": u, "detail": "high"}} for u in images]}])
        try:
            # temperature 0 keeps answers repeatable; newer reasoning models (e.g. gpt-6-astra) reject it.
            r = _client.chat.completions.create(temperature=0, **args)
        except Exception as e:
            if "temperature" not in str(e).lower():
                raise
            r = _client.chat.completions.create(**args)
        return json.loads(r.choices[0].message.content or "{}")
    except Exception as e:  # network, quota, bad JSON: fall back to rules
        print(f"[llm] falling back to rules: {e}")
        return None
