"use client";

/** Beyond the meters: suppliers (Scope 3 purchased goods) and the workforce (CSRD ESRS S1), in the Your data tab. */
import { useState } from "react";
import { gbp, gbpk, num } from "../lib/format";
import type { Evidence, Wider } from "../lib/types";
import { Ev } from "./ui";

export function Suppliers({ w, ev, open, onFigure, busy }: {
  w: Wider; ev: Record<string, Evidence>; open: (o: any) => void; busy: boolean;
  onFigure: (supplier: string, t: number | null) => void;
}) {
  const sp = w.spend;
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [entering, setEntering] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [copied, setCopied] = useState(false);
  if (!sp.suppliers.length) return null;
  const list = all ? sp.suppliers : sp.suppliers.filter((s) => s.top);
  const own = sp.suppliers.filter((s) => s.basis === "supplier").length;
  return (
    <div className="wider">
      <h3 className="h">Suppliers <small>Scope 3 · purchased goods and services · <Ev ev={ev} id="t:other:Purchased goods and services" open={open} /> t from {gbpk(sp.spend)} of spend</small></h3>
      <p className="wider-note">
        {own ? `${own} supplier${own === 1 ? "" : "s"} gave their own figure; the rest` : "Each supplier"} is estimated from spend with{" "}
        <a href={sp.source.url} target="_blank" rel="noreferrer">Defra’s spend-based multipliers</a> (kgCO2e per £, by industry). {sp.source.caveat}
      </p>
      <div className="sup-table" role="table">
        <div className="sup-row head" role="row"><span>Supplier</span><span>Industry</span><span className="r">Spend</span><span className="r">tCO2e</span><span>Basis</span><span /></div>
        {list.map((s) => (
          <div key={s.name} role="row">
            <div className="sup-row">
              <span><b>{s.name}</b>{s.top && <small className="sup-top">top 80% of spend</small>}</span>
              <span className="muted">{s.industries.join(", ")}</span>
              <span className="r">{gbp(s.spend)}</span>
              <span className="r"><b>{num(s.t, 1)}</b></span>
              <span><span className={`tag basis ${s.basis === "supplier" ? "own" : "est"}`}>{s.basis === "supplier" ? `Their figure${s.by ? ` · ${s.by}` : ""}` : "Spend estimate"}</span></span>
              <span className="sup-act">
                {s.ask && <button className="btn small" onClick={() => { setAsking(asking === s.name ? null : s.name); setCopied(false); }}>{asking === s.name ? "Close" : "Ask"}</button>}
                <button className="btn small" disabled={busy} onClick={() => { setEntering(entering === s.name ? null : s.name); setValue(s.basis === "supplier" ? String(s.t) : ""); }}>
                  {entering === s.name ? "Close" : s.basis === "supplier" ? "Edit figure" : "Enter their figure"}</button>
              </span>
            </div>
            {asking === s.name && s.ask && (
              <div className="ask-box"><div className="ask-to">To: <b>{s.ask.to}</b></div><p>{s.ask.text}</p>
                <button className="btn small" onClick={() => { navigator.clipboard?.writeText(s.ask!.text); setCopied(true); }}>{copied ? "Copied ✓" : "Copy message"}</button></div>
            )}
            {entering === s.name && (
              <form className="answer-box" onSubmit={(e) => { e.preventDefault(); const t = parseFloat(value); if (t >= 0) { onFigure(s.name, t); setEntering(null); } }}>
                <label>Their emissions for what you bought from them <span className="unit-in"><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={num(s.t, 1)} /> tCO2e</span></label>
                <div className="row">
                  <button className="btn small primary" disabled={!value.trim()}>Use their figure</button>
                  {s.basis === "supplier" && <button type="button" className="btn small" onClick={() => { onFigure(s.name, null); setEntering(null); }}>Back to the spend estimate</button>}
                  <small>Recorded with your name and the date. It replaces the spend estimate, the GHG Protocol’s preferred order.</small>
                </div>
              </form>
            )}
          </div>
        ))}
      </div>
      <div className="sup-foot">
        {sp.suppliers.length > list.length || all ? <button className="link" onClick={() => setAll(!all)}>{all ? "Show the top suppliers only" : `Show all ${sp.suppliers.length} suppliers`}</button> : null}
        {sp.left_out.length > 0 && <span className="muted">Left out of Scope 3: {[...new Set(sp.left_out.map((x) => `${x.supplier} (${x.why})`))].join("; ")}.</span>}
        {sp.unmatched.length > 0 && <span className="muted">No category to match: {sp.unmatched.map((x) => `${x.supplier}, ${gbp(x.amount)}`).join("; ")}. Add a category in the ledger to count it.</span>}
      </div>
    </div>
  );
}

export function Workforce({ w, ev, open }: { w: Wider; ev: Record<string, Evidence>; open: (o: any) => void }) {
  const p = w.workforce;
  if (!p) return null;
  const pct = (n: number) => `${Math.round((n / (p.headcount || 1)) * 100)}%`;
  return (
    <div className="wider">
      <h3 className="h">People and safety <small>CSRD ESRS S1 · 31 December {p.year}</small></h3>
      <div className="kpis wf">
        <div className="kpi"><small>Employees</small><b><Ev ev={ev} id="people:headcount" open={open} /></b><small><Ev ev={ev} id="people:fte" open={open} /> FTE</small></div>
        <div className="kpi"><small>Gender</small><b>{pct(p.gender.female || 0)} women</b><small>{Object.entries(p.gender).map(([k, v]) => `${v} ${k}`).join(" · ")}</small></div>
        <div className="kpi"><small>Turnover</small><b>{p.turnover != null ? `${Math.round(p.turnover * 100)}%` : "—"}</b><small>{p.leavers} leaver{p.leavers === 1 ? "" : "s"} in {p.year}</small></div>
        <div className="kpi"><small>Lost-time injuries</small><b>{p.lost_time}</b><small>{num(p.days_lost)} days lost · {p.near_misses} near misses</small></div>
        {ev["int:fte"] && <div className="kpi"><small>Emissions per employee</small><b><Ev ev={ev} id="int:fte" open={open} /></b><small>tCO2e per FTE</small></div>}
      </div>
      <p className="wider-note">{p.method} Temporary contracts: {p.contract.temporary || 0}. From {p.files.join(" and ")}.</p>
    </div>
  );
}
