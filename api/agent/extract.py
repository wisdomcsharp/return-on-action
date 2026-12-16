"""Read files that aren't plain CSV or text: PDFs, photos or scans of bills, and Excel workbooks.

Each is turned into the same CSV rows a bill export or sites list would give, once, on upload, so a
rebuilt report never re-reads (or re-pays for) the file. PDFs with a text layer are read as text;
scanned PDFs and images are sent to the model as pictures. Anything that isn't energy data is said
so, never guessed at.
"""
from __future__ import annotations

import base64
import csv
import io
import re
from typing import Any, Dict, List, Optional

from . import llm

MAX_PAGES = 6

PROMPT = (
    "You read UK business energy documents: supplier bills, meter readings, usage exports, and lists of "
    "buildings. Reply as JSON: "
    '{"kind":"bills"|"sites"|"both"|"notes"|"none","reason":"one sentence on what the document is",'
    '"bills":[{"site":"the site’s short name, e.g. the building name, without the street address","period_end":"YYYY-MM","months":number of months the bill covers,'
    '"fuel":"electricity"|"gas","kwh":number or null,"cost_gbp":number or null,"page":number}],'
    '"sites":[{"site":"name","type":"Office"|"Warehouse"|"Other","floor_area_m2":number or null,"heating":"","lighting":"",'
    '"tenure":"Owned"|"Leased"|"","roof_m2":number or null,"page":number}],'
    '"activities":[{"site":"","period_end":"YYYY-MM","type":"what it is, e.g. diesel, heating oil, R410A top-up, general waste to landfill, mixed recycling, '
    'water, long-haul flight, rail, hotel","quantity":number,"unit":"litres"|"kWh"|"m3"|"tonnes"|"kg"|"km"|"miles"|"nights","cost_gbp":number or null,"page":number}],'
    '"notes":"other facts about energy use, copied word for word, else empty",'
    '"text":"for board minutes, risk registers, policies, strategies or plans about climate or sustainability: the relevant text, copied word for word (up to 6000 characters), else empty"}. '
    "Rules: only copy values that are printed or written; never estimate or fill in. Convert MWh to kWh. "
    "For a bill, kwh is the units consumed in the period (not a meter reading). cost_gbp is the charge for the energy itself "
    "(the unit or energy charges), leaving out standing charges, VAT and balances brought forward when the bill shows them "
    "separately; only if it doesn't, use the total for the period. "
    "activities are for things other than electricity and mains gas: vehicle fuel, heating oil, LPG, refrigerant top-ups, water, waste, "
    "business travel and hotel stays. Use kind notes for minutes, policies, risk registers and plans. "
    "If the document is about none of these (a photo, a menu, a contract), use kind none and say what it is."
)

HEAD_BILLS = ["Site", "Period", "Fuel", "Usage", "Unit", "Cost (£)", "Notes"]
HEAD_SITES = ["Site", "Type", "Floor area (m2)", "Heating", "Lighting", "Tenure", "Usable roof (m2)", "Notes"]


def _csv(head: List[str], rows: List[List[Any]]) -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(head)
    w.writerows(rows)
    return out.getvalue()


def _f(v) -> Optional[float]:
    """A number from whatever the model wrote: 1234, "1,234", "£50", "1,000 m2". None if there isn't one."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    m = re.search(r"\d+(?:\.\d+)?", str(v or "").replace(",", ""))
    return float(m.group()) if m else None


def _bill_rows(bills: List[Dict[str, Any]]) -> List[List[Any]]:
    """One row per month. A quarterly bill is split evenly over its months, and says so."""
    from .clean import parse_period
    rows = []
    for b in bills:
        if not isinstance(b, dict) or not str(b.get("site") or "").strip():
            continue
        p = parse_period(str(b.get("period_end") or "")) or parse_period(str(b.get("period_end") or "")[:7])
        if not p:
            continue
        y, m = p
        n = int(max(1, min(12, _f(b.get("months")) or 1)))
        kwh, cost = _f(b.get("kwh")), _f(b.get("cost_gbp"))
        page = f"page {b.get('page')}" if b.get("page") else ""
        for k in range(n):
            mm, yy = m - k, y
            while mm < 1:
                mm, yy = mm + 12, yy - 1
            note = "; ".join(x for x in [page, f"1/{n} of a {n}-month bill" if n > 1 else ""] if x)
            rows.append([b.get("site", ""), f"{yy}-{mm:02d}", b.get("fuel", ""),
                         "" if kwh is None else round(float(kwh) / n, 1), "kWh" if kwh is not None else "",
                         "" if cost is None else round(float(cost) / n, 2), note])
    return rows


def _to_files(name: str, out: Dict[str, Any]) -> Dict[str, str]:
    files = {}
    as_list = lambda v: [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []
    bills = _bill_rows(as_list(out.get("bills")))
    sites = [[s.get("site", ""), s.get("type", "") or "", _f(s.get("floor_area_m2")) or "", s.get("heating", "") or "", s.get("lighting", "") or "",
              s.get("tenure", "") or "", _f(s.get("roof_m2")) or "", f"page {s['page']}" if s.get("page") else ""]
             for s in as_list(out.get("sites")) if str(s.get("site") or "").strip()]
    if bills:
        files[name] = _csv(HEAD_BILLS, bills)
    if sites:
        files[name if not bills else f"{name} · sites"] = _csv(HEAD_SITES, sites)
    acts = [[a.get("site", "") or "", str(a.get("period_end") or ""), str(a.get("type") or ""), _f(a.get("quantity")) or "", str(a.get("unit") or ""),
             _f(a.get("cost_gbp")) or "", f"page {a['page']}" if a.get("page") else ""]
            for a in as_list(out.get("activities")) if _f(a.get("quantity")) and str(a.get("type") or "").strip()]
    if acts:
        files[name if not files else f"{name} · other"] = _csv(["Site", "Period", "Fuel", "Usage", "Unit", "Cost (£)", "Notes"], acts)
    text = "\n\n".join(str(out.get(k)) for k in ("text", "notes") if isinstance(out.get(k), str) and out[k].strip())
    if text and not files:
        files[name] = text
    return files


def _pdf(data: bytes):
    """Text of each page, and page images for when there is no text layer (a scan)."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(data)
    n = len(pdf)
    texts = []
    for i in range(min(n, MAX_PAGES)):
        tp = pdf[i].get_textpage()
        texts.append(tp.get_text_range())
        tp.close()

    def images():
        out = []
        for i in range(min(n, MAX_PAGES)):
            img = pdf[i].render(scale=1.6).to_pil().convert("RGB")
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=80)
            out.append("data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode())
        return out
    return n, texts, images


def _xlsx(data: bytes) -> Dict[str, str]:
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    out = {}
    for ws in wb.worksheets:
        rows = [["" if v is None else v for v in r] for r in ws.iter_rows(values_only=True)]
        rows = [r for r in rows if any(str(v).strip() for v in r)]
        if rows:
            out[ws.title] = _csv([str(v) for v in rows[0]], rows[1:])
    return out


def extract(name: str, data_b64: str, mime: str = "") -> Dict[str, Any]:
    """Returns {"files": {name: text}, "note": what happened, "mode": "ai" | "rules" | "none"}. Never raises."""
    try:
        return _extract(name, data_b64, mime)
    except Exception as e:
        print(f"[extract] {name}: {type(e).__name__}: {e}")
        return {"files": {}, "mode": "none", "note": f"{name} couldn't be opened; it may be damaged or password-protected. Try saving it again, or export it as CSV."}


def _extract(name: str, data_b64: str, mime: str = "") -> Dict[str, Any]:
    from .clean import classify

    data = base64.b64decode(data_b64.split(",", 1)[-1])
    lower, ai = name.lower(), llm.enabled()
    kind = "pdf" if lower.endswith(".pdf") or mime == "application/pdf" else \
        "xlsx" if lower.endswith((".xlsx", ".xlsm")) else \
        "image" if mime.startswith("image/") or lower.endswith((".png", ".jpg", ".jpeg", ".webp", ".gif")) else "other"

    if kind == "xlsx":
        sheets = _xlsx(data)
        files = {name if len(sheets) == 1 else f"{name} · {s}": t for s, t in sheets.items()}
        sites, bills, _, unknown = classify({f"{k}.csv": v for k, v in files.items()})
        if not unknown:
            return {"files": files, "mode": "rules", "note": f"Read {len(files)} sheet{'s' if len(files) != 1 else ''} from {name}."}
        if not ai:
            return {"files": files, "mode": "rules", "note": f"Read {name}, but its columns weren't recognised. Rename them to Site, Period, Fuel, Usage, Cost (bills) or Site, Floor area (sites)."}
        out = llm.json_call(PROMPT, "Spreadsheet, as CSV per sheet:\n\n" + "\n\n".join(f"# Sheet {s}\n{t[:20000]}" for s, t in sheets.items()))
    elif kind == "pdf":
        n, texts, images = _pdf(data)
        text = "\n\n".join(f"--- Page {i + 1} ---\n{t}" for i, t in enumerate(texts))
        more = f" (first {MAX_PAGES} of {n} pages)" if n > MAX_PAGES else ""
        scanned = len("".join(texts).strip()) < 80
        if not ai:
            if scanned:
                return {"files": {}, "mode": "none", "note": f"{name} is a scan; reading it needs the AI, which is off."}
            return {"files": {name: text}, "mode": "rules", "note": f"Read the text of {name}{more} as notes; the AI is off, so tables in it aren't read."}
        out = llm.json_call(PROMPT, f"Document {name}{more}, as page images:", images=images()) if scanned else \
            llm.json_call(PROMPT, f"Document {name}{more}, text of each page:\n\n{text[:40000]}")
    elif kind == "image":
        if not ai:
            return {"files": {}, "mode": "none", "note": f"Reading {name} needs the AI, which is off."}
        url = data_b64 if data_b64.startswith("data:") else f"data:{mime or 'image/jpeg'};base64,{data_b64}"
        out = llm.json_call(PROMPT, f"Image {name}:", images=[url])
    else:
        return {"files": {}, "mode": "none", "note": f"{name}: this kind of file can't be read. Use CSV, Excel, PDF, an image, or text."}

    if not isinstance(out, dict):
        return {"files": {}, "mode": "none", "note": f"The AI couldn't read {name} just now. Try again, or upload it as CSV."}
    files = _to_files(name, out)
    if not files:
        return {"files": {}, "mode": "ai", "note": f"Nothing to use in {name}: {out.get('reason') or 'no energy figures or sites found'}."}
    nb, ns = len(out.get("bills") or []), len(out.get("sites") or [])
    na = len([a for a in (out.get("activities") or []) if isinstance(a, dict)])
    found = ", ".join(x for x in [f"{nb} bill{'s' if nb != 1 else ''}" if nb else "", f"{ns} site{'s' if ns != 1 else ''}" if ns else "",
                                  f"{na} other item{'s' if na != 1 else ''} (fuel, water, waste, travel…)" if na else ""] if x) or "text, kept as notes"
    return {"files": files, "mode": "ai", "note": f"Read {name} with {llm.model()}: {found}."}
