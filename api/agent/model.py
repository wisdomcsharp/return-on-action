"""The company model: one picture of the business that every report, file and decision adds to.

A report is one look at the company for one period. The model joins them up: each site and how its
emissions moved, each supplier and what was bought from them, who owns which piece of work, who
decided what and why, which documents were used, and which methods and factor sets each figure
rests on. New reports start from it: site details already known fill what an upload leaves out,
and every recorded decision is applied again.
"""
from __future__ import annotations

from typing import Any, Dict, List


def _period_key(r: Dict[str, Any]) -> str:
    return r.get("period") or (r.get("created") or "")[:10]


def build(reports: List[Dict[str, Any]], memory: List[Dict[str, Any]]) -> Dict[str, Any]:
    """reports: slim summaries (see lib/model.ts); memory: the team's decision log."""
    reports = sorted(reports, key=lambda r: r.get("created") or "")
    sites: Dict[str, Dict[str, Any]] = {}
    suppliers: Dict[str, Dict[str, Any]] = {}
    docs: Dict[str, Dict[str, Any]] = {}
    methods: Dict[str, Dict[str, Any]] = {}
    roles: Dict[str, Dict[str, Any]] = {}
    people: Dict[str, Dict[str, Any]] = {}
    events: List[Dict[str, Any]] = []

    def person(name: str, what: str, at: str = "", role: str = ""):
        name = " ".join((name or "").split())
        if not name:
            return
        p = people.setdefault(name.lower(), {"name": name, "decisions": 0, "signoffs": 0, "answers": 0, "roles": [], "last": ""})
        p[what] += 1
        if role and role not in p["roles"]:
            p["roles"].append(role)
        p["last"] = max(p["last"], at or "")

    for r in reports:
        ref = {"id": r["id"], "name": r["name"], "period": _period_key(r)}
        events.append({"at": r.get("created") or "", "what": f"Report made: {r['name']}", "detail": f"{len(r.get('files') or [])} files, {r.get('period') or ''}".strip(", "), "report": r["id"]})
        for s in r.get("sites") or []:
            x = sites.setdefault(s["name"].lower(), {"name": s["name"], "type": s.get("type"), "area": s.get("area"), "heating": s.get("heating"),
                                                     "lighting": s.get("lighting"), "tenure": s.get("tenure"), "history": [], "from": r["name"]})
            for k in ("type", "area", "heating", "lighting", "tenure"):  # the latest report that states a detail wins
                if s.get(k):
                    if x.get(k) and x[k] != s[k] and k == "area":
                        events.append({"at": r.get("created") or "", "what": f"{s['name']}: floor area changed", "detail": f"{x[k]:,.0f} → {s[k]:,.0f} m²", "report": r["id"]})
                    x[k] = s[k]
                    x["from"] = r["name"]
            x["history"].append({**ref, "t": s.get("t")})
        for s in r.get("suppliers") or []:
            x = suppliers.setdefault(s["name"].lower(), {"name": s["name"], "industries": s.get("industries") or [], "history": [], "basis": s.get("basis")})
            x["history"].append({**ref, "spend": s.get("spend"), "t": s.get("t"), "basis": s.get("basis")})
            x["basis"] = s.get("basis")
        for f in r.get("files") or []:
            docs.setdefault(f, {"name": f, "reports": []})["reports"].append(ref)
        for m in r.get("methods") or []:
            methods.setdefault(m, {"name": m, "reports": []})["reports"].append(ref)
        for o in r.get("owners") or []:
            x = roles.setdefault(o["role"].lower(), {"role": o["role"], "items": []})
            if o["what"] not in [i["what"] for i in x["items"]]:
                x["items"].append({"what": o["what"], "report": r["id"]})
        for h in (r.get("signoff") or {}).get("history") or []:
            person(h.get("by"), "signoffs", h.get("at") or "", h.get("role") or "")
            events.append({"at": h.get("at") or "", "what": f"{h.get('label') or h.get('action')}: {r['name']}",
                           "detail": f"{h.get('by')} ({h.get('role')})" + (f": “{h['note']}”" if h.get("note") else ""), "report": r["id"]})

    kinds = {}
    for d in memory or []:
        kinds[d.get("type")] = kinds.get(d.get("type"), 0) + 1
        person(d.get("by"), "answers" if d.get("type") == "answer" else "decisions", d.get("at") or "")
        events.append({"at": d.get("at") or "", "what": d.get("label") or d.get("type"), "detail": (f"{d.get('by')}: " if d.get("by") else "") + (d.get("reason") or ""),
                       "report": None})

    for s in sites.values():
        # One figure per period (the latest report for it), oldest first; a trend needs two different periods.
        per: Dict[str, Dict[str, Any]] = {}
        for x in s["history"]:
            per[x["period"]] = x
        s["history"] = sorted(per.values(), key=lambda x: x["period"])
        h = [x for x in s["history"] if x.get("t") is not None]
        s["change"] = round((h[-1]["t"] - h[0]["t"]) / h[0]["t"], 3) if len(h) > 1 and h[0]["t"] else None
    for s in suppliers.values():
        s["spend"] = round(sum(x.get("spend") or 0 for x in s["history"]), 2)
    events.sort(key=lambda e: e["at"] or "", reverse=True)
    return {
        "reports": len(reports),
        "periods": sorted({_period_key(r) for r in reports if _period_key(r)}),
        "sites": sorted(sites.values(), key=lambda s: s["name"]),
        "suppliers": sorted(suppliers.values(), key=lambda s: -s["spend"]),
        "people": sorted(people.values(), key=lambda p: (-(p["decisions"] + p["signoffs"] + p["answers"]), p["name"])),
        "roles": sorted(roles.values(), key=lambda r: -len(r["items"])),
        "documents": sorted(docs.values(), key=lambda d: d["name"]),
        "methods": sorted(methods.values(), key=lambda m: m["name"]),
        "decisions": {"total": len(memory or []), "by_type": kinds},
        "timeline": events[:40],
        "known": [{k: s.get(k) for k in ("name", "type", "area", "heating", "lighting", "tenure", "from")} for s in sites.values()],
    }
