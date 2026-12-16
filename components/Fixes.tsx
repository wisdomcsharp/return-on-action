"use client";

/** Before publishing: confirm readings, supplier figures, Scope 3 and a target, and the decisions log. */
import { useEffect, useState } from "react";
import { pick } from "../lib/api";
import { day, memLabel, MONTH_LONG, num } from "../lib/format";
import type { Feedback, Issue, Need, Result } from "../lib/types";
import { Step } from "./ui";

export function FixPanel({ id, result, memory, busy, who, setWho, onDecide, onGo, onClose }: {
  id: Need["id"]; result: Result; memory: Feedback[]; busy: boolean; who: string; setWho: (v: string) => void;
  onDecide: (f: Feedback[]) => void; onGo: (id: Need["id"]) => void; onClose: () => void;
}) {
  useEffect(() => {
    const k = (x: KeyboardEvent) => x.key === "Escape" && onClose();
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const needs = result.disclosure.needs;
  const idx = needs.findIndex((n) => n.id === id);
  const need = needs[idx];
  const next = needs.find((n, i) => i > idx && !n.done) || needs.find((n) => !n.done && n.id !== id);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer fix" role="dialog" aria-label={need.action}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="fix-step">Step {idx + 1} of {needs.length}</span>
          <button className="link" onClick={onClose}>Close ✕</button>
        </div>
        <div className="fix-dots">{needs.map((n) => <button key={n.id} className={`${n.done ? "done" : ""} ${n.id === id ? "on" : ""}`} onClick={() => onGo(n.id)} aria-label={n.action} />)}</div>
        <h3>{need.action}</h3>
        <label className="who fix-who">Recorded as <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="your name" /></label>
        {id === "readings" && <FixReadings issues={result.issues.filter((i) => i.ask)} busy={busy} onDecide={onDecide} />}
        {id === "market" && <FixMarket sites={result.sites.map((s) => s.name)} memory={memory} busy={busy} onDecide={onDecide} />}
        {id === "scope3" && <FixScope3 memory={memory} busy={busy} onDecide={onDecide} />}
        {id === "target" && <FixTarget period={result.disclosure.period} memory={memory} busy={busy} onDecide={onDecide} />}
        <div className={`fix-foot ${need.done ? "done" : ""}`}>
          {need.done ? <span>✓ Done: {need.title}</span> : <span>{need.title}</span>}
          {need.done && (next ? <button className="btn primary small" onClick={() => onGo(next.id)}>Next: {next.action} →</button>
            : <button className="btn primary small" onClick={onClose}>All done: ready to publish</button>)}
        </div>
      </aside>
    </>
  );
}

export function FixReadings({ issues, busy, onDecide }: { issues: Issue[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
  const [vals, setVals] = useState<Record<number, string>>({});
  const [asking, setAsking] = useState<number | null>(null);
  return (
    <div className="fix-body">
      <p className="muted-p">These readings were not taken straight from a bill. Check each one: confirm it, or type the right figure from the meter or the supplier’s bill.</p>
      {issues.map((i, k) => {
        const label = i.key ? `${i.key.site}, ${i.key.month ? MONTH_LONG[i.key.month - 1] : "whole year,"} ${i.key.fuel}` : i.text;
        const save = (kwh?: number) => i.key && onDecide([{ type: "reading", key: i.key, label, ...(kwh != null ? { kwh } : {}) } as Feedback]);
        return (
          <div key={k} className={`fix-item ${i.resolved ? "done" : ""}`}>
            <div className="fi-head"><b>{label}</b><span>{num(i.resolved?.kwh ?? i.kwh ?? 0)} kWh</span></div>
            <small>{i.text}</small>
            {i.resolved ? (
              <div className="fi-done">✓ {i.resolved.how === "corrected" ? "Corrected" : "Confirmed"} by {i.resolved.by}
                <button className="link" onClick={() => setVals({ ...vals, [k]: String(i.resolved?.kwh ?? i.kwh ?? "") })}>Change</button></div>
            ) : null}
            {!i.key && i.ask && <div className="fi-actions"><button className="link" onClick={() => setAsking(asking === k ? null : k)}>{asking === k ? "Hide message" : "Ask for the bills"}</button><small>Then add them under “Your data” and rebuild.</small></div>}
            {i.key && (!i.resolved || vals[k] !== undefined) && (
              <div className="fi-actions">
                {!i.resolved && <button className="btn small" disabled={busy} onClick={() => save()}>{i.key?.month === 0 ? "Keep the estimate" : "Looks right"}</button>}
                <span className="unit-input"><input inputMode="decimal" placeholder={i.key?.month === 0 ? "Actual kWh for the year" : "Correct figure"} value={vals[k] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} /><i>kWh</i></span>
                <button className="btn small" disabled={busy || !Number(vals[k])} onClick={() => { save(Number(vals[k])); const v = { ...vals }; delete v[k]; setVals(v); }}>Use this</button>
                {i.ask && <button className="link" onClick={() => setAsking(asking === k ? null : k)}>{asking === k ? "Hide message" : "Ask someone"}</button>}
              </div>
            )}
            {asking === k && i.ask && (
              <div className="ask-box"><div className="ask-to">To: <b>{i.ask.to}</b></div><p>{i.ask.text}</p>
                <button className="btn small" onClick={() => navigator.clipboard?.writeText(i.ask!.text)}>Copy message</button></div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function FixMarket({ sites, memory, busy, onDecide }: { sites: string[]; memory: Feedback[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
  const had = (site: string) => memory.find((m) => m.type === "market" && m.site === site) as Extract<Feedback, { type: "market" }> | undefined;
  const [rows, setRows] = useState<Record<string, { kind: "" | "rego" | "supplier"; g: string }>>(() =>
    Object.fromEntries(sites.map((s) => { const h = had(s); return [s, h ? { kind: h.kg_per_kwh === 0 ? "rego" : "supplier", g: h.kg_per_kwh ? String(Math.round(h.kg_per_kwh * 1000)) : "" } : { kind: "", g: "" }]; })));
  const ready = sites.filter((s) => rows[s].kind === "rego" || (rows[s].kind === "supplier" && Number(rows[s].g) > 0));
  return (
    <div className="fix-body">
      <p className="muted-p">Market-based Scope 2 uses the electricity you actually buy. For each site, pick what your contract says. UK suppliers publish
        their emissions figure in grams of CO2 per kWh as their <b>fuel mix disclosure</b>, on bills and on their website.</p>
      {sites.map((s) => (
        <div key={s} className="fix-item">
          <div className="fi-head"><b>{s}</b></div>
          <div className="seg">
            <button className={rows[s].kind === "rego" ? "on" : ""} onClick={() => setRows((rs) => ({ ...rs, [s]: { ...rs[s], kind: "rego" } }))}>100% renewable, with REGOs</button>
            <button className={rows[s].kind === "supplier" ? "on" : ""} onClick={() => setRows((rs) => ({ ...rs, [s]: { ...rs[s], kind: "supplier" } }))}>Supplier’s figure</button>
          </div>
          {rows[s].kind === "supplier" && (
            <span className="unit-input"><input inputMode="decimal" placeholder="e.g. from the bill" value={rows[s].g} onChange={(e) => setRows((rs) => ({ ...rs, [s]: { ...rs[s], g: e.target.value } }))} /><i>g CO2 per kWh</i></span>
          )}
        </div>
      ))}
      <button className="btn primary" disabled={busy || !ready.length} onClick={() => onDecide(ready.map((s) => rows[s].kind === "rego"
        ? { type: "market", site: s, kg_per_kwh: 0, label: "100% renewable, REGO-backed" }
        : { type: "market", site: s, kg_per_kwh: Number(rows[s].g) / 1000, label: `supplier figure ${rows[s].g} g/kWh` }) as Feedback[])}>
        Save {ready.length ? `${ready.length} site${ready.length === 1 ? "" : "s"}` : ""}
      </button>
    </div>
  );
}

export function FixScope3({ memory, busy, onDecide }: { memory: Feedback[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
  const had = memory.find((m) => m.type === "scope3");
  const [reason, setReason] = useState(had?.reason || "");
  return (
    <div className="fix-body">
      <p className="muted-p">Scope 3 covers emissions in your value chain: what you buy, business travel, waste, commuting and more. These files don’t
        include that data. A disclosure should say plainly whether it is included and why not.</p>
      <label className="fix-field">Why it is left out this time
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. supplier data being collected; to be added next year" />
      </label>
      <button className="btn primary" disabled={busy || !reason.trim()} onClick={() => onDecide([{ type: "scope3", reason: reason.trim() }])}>Leave it out and say so</button>
      <small className="muted-p">To include it later, add spend or travel data to a new report.</small>
    </div>
  );
}

export function FixTarget({ period, memory, busy, onDecide }: { period: string; memory: Feedback[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
  const had = memory.find((m) => m.type === "target") as Extract<Feedback, { type: "target" }> | undefined;
  const baseYear = Number(period.match(/(\d{4})\s*$/)?.[1]) || new Date().getFullYear() - 1;
  const [cut, setCut] = useState(had ? String(Math.round(had.cut * 100)) : "");
  const [by, setBy] = useState(had ? String(had.by_year) : "");
  const [reason, setReason] = useState(had?.reason || "");
  const ok = Number(cut) > 0 && Number(cut) <= 100 && Number(by) > baseYear;
  return (
    <div className="fix-body">
      <p className="muted-p">A target lets the report show progress. This report’s year is used as the base year, so the target is measured from its total.</p>
      <div className="fix-grid">
        <label className="fix-field">Base year<input value={baseYear} disabled /></label>
        <label className="fix-field">Cut emissions by<span className="unit-input"><input inputMode="decimal" placeholder="e.g. 40" value={cut} onChange={(e) => setCut(e.target.value)} /><i>%</i></span></label>
        <label className="fix-field">By the year<input inputMode="numeric" placeholder="e.g. 2030" value={by} onChange={(e) => setBy(e.target.value)} /></label>
      </div>
      <label className="fix-field">Where it comes from (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. agreed by the board, March 2026" /></label>
      <button className="btn primary" disabled={busy || !ok} onClick={() => onDecide([{ type: "target", base_year: baseYear, cut: Number(cut) / 100, by_year: Number(by), ...(reason.trim() ? { reason: reason.trim() } : {}) }])}>Set target</button>
    </div>
  );
}

export function Decisions({ memory, onForget, onClose }: { memory: Feedback[]; onForget: (i: number) => void; onClose: () => void }) {
  useEffect(() => {
    const k = (x: KeyboardEvent) => x.key === "Escape" && onClose();
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const rows = memory.map((m, i) => ({ m, i })).reverse();
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Decisions">
        <div className="row" style={{ justifyContent: "space-between" }}><b>Decisions recorded</b><button className="link" onClick={onClose}>Close ✕</button></div>
        <p className="muted-p">Every report uses these, so nobody has to remember them or start again. Forget one and the plan is worked out again.</p>
        <ol className="timeline">
          {rows.map(({ m, i }) => (
            <li key={i}>
              <div className="tl-meta">{m.at ? day(m.at) : "Earlier"} · {m.by || "Someone on the team"}</div>
              <div className="tl-what">{memLabel(m)}</div>
              {m.reason ? <div className="tl-why">“{m.reason}”</div> : <div className="tl-why none">No reason given</div>}
              <button className="link" onClick={() => onForget(i)}>Forget</button>
            </li>
          ))}
        </ol>
      </aside>
    </>
  );
}
