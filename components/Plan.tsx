"use client";

/** The plan: budget and assumptions, and each action with the figures behind it. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { post } from "../lib/api";
import { BASIS, gbp, gbpk, num, showUnit, strength, strengthLabel, UNITS } from "../lib/format";
import type { Action, EvidenceNote, Meta } from "../lib/types";

export const SLIDERS: { key: string; label: string; min: number; max: number; step: number; show: (v: number) => string }[] = [
  { key: "elec_price", label: "Electricity price", min: 0.12, max: 0.45, step: 0.0001, show: (v) => `${(v * 100).toFixed(2)}p/kWh` },
  { key: "gas_price", label: "Gas price", min: 0.03, max: 0.15, step: 0.0001, show: (v) => `${(v * 100).toFixed(2)}p/kWh` },
  { key: "carbon_price", label: "Carbon price", min: 0, max: 250, step: 0.01, show: (v) => `£${v.toFixed(v % 1 ? 2 : 0)}/t` },
  { key: "discount_rate", label: "Discount rate", min: 0, max: 0.15, step: 0.005, show: (v) => `${(v * 100).toFixed(1)}%` },
  { key: "horizon_years", label: "Horizon", min: 3, max: 25, step: 1, show: (v) => `${v} yrs` },
];

export function Assumptions({ assume, meta, bills, used, onChange }: { assume: any; meta: Meta | null; bills: Record<string, number>; used: number; onChange: (a: any) => void }) {
  const d = meta?.defaults;
  const changed = d ? ["budget", ...SLIDERS.map((x) => x.key)].filter((k) => Math.abs((assume[k] ?? 0) - (d[k] ?? 0)) > 1e-9) : [];
  const billPrice: Record<string, number> = { elec_price: bills.electricity, gas_price: bills.gas };
  // Closed by default: a one-line summary is enough until someone wants to change a number.
  const [openA, setOpenA] = useState(false);
  return (
    <div className="assume-panel">
      <div className="ap-head">
        <div className="budget">
          <div><div className="label">Budget</div><div className="budget-val">{gbp(assume.budget)}</div></div>
          <input type="range" min={0} max={600000} step={10000} value={assume.budget} onChange={(e) => onChange({ ...assume, budget: Number(e.target.value) })} />
          <div className={`spend ${used > assume.budget ? "over" : ""}`}>{gbp(used)} used{used > assume.budget ? " · over budget" : ""}</div>
        </div>
      </div>
      <div className="ap-sub">
        <button className="ap-toggle" aria-expanded={openA} onClick={() => setOpenA(!openA)}>
          <span className={`chev ${openA ? "open" : ""}`}>›</span>
          <span className="label">Assumptions</span>
          {!openA && <span className="ap-summary">{SLIDERS.map((x) => <span key={x.key} className={d && Math.abs(assume[x.key] - d[x.key]) > 1e-9 ? "edited" : ""}>{x.label.replace(" price", "")} <b>{x.show(assume[x.key])}</b></span>)}</span>}
          {openA && <span className="ap-note">{changed.length ? `${changed.length} changed from the UK defaults` : "UK averages from official sources"}</span>}
        </button>
        <span className="grow" />
        {d && changed.length > 0 && <button className="btn small" onClick={() => onChange({ ...assume, ...d })}>↺ Reset{openA ? " to UK defaults" : ""}</button>}
        {!openA && <button className="link" onClick={() => setOpenA(true)}>Adjust</button>}
      </div>
      {openA && <div className="sliders">
        {SLIDERS.map((x) => {
          const src = meta?.sources[x.key], isDefault = d && Math.abs(assume[x.key] - d[x.key]) < 1e-9, bill = billPrice[x.key];
          return (
            <div className="slider" key={x.key}>
              <label>{x.label}<b className={isDefault ? "" : "edited"}>{x.show(assume[x.key])}</b></label>
              <input type="range" min={x.min} max={x.max} step={x.step} value={assume[x.key]} onChange={(e) => onChange({ ...assume, [x.key]: Number(e.target.value) })} />
              <small className="src-line">
                {isDefault ? (src?.url ? <a href={src.url} target="_blank" rel="noreferrer" title={src.label}>{src.source || src.label}</a> : src?.label)
                  : <>Changed · UK default {d ? x.show(d[x.key]) : "—"}</>}
                {bill ? <> · <button className="link" onClick={() => onChange({ ...assume, [x.key]: bill })}>use your bills ({x.show(bill)})</button></> : null}
              </small>
            </div>
          );
        })}
      </div>}
    </div>
  );
}

// "gpt-6-astra" → "GPT-6 Astra", "gpt-4.1-mini" → "GPT-4.1 mini": always the model that actually ran.

export function ActionBrief({ a, total, horizon }: { a: Action; total: number; horizon: number }) {
  const paper = a.type === "tariff";
  const share = total ? Math.round((a.tonnes / total) * 1000) / 10 : 0;
  const achieves: string[] = [
    paper ? `Lowers reported (market-based) emissions by ${num(a.tonnes)} t a year. The energy used, and real emissions, stay the same.`
          : `Cuts ${num(a.tonnes)} tCO2e a year: ${share}% of today’s ${num(total)} t.`,
    a.annual_saving >= 0 ? `Saves ${gbp(a.annual_saving)} a year on energy` + (a.payback_years ? `, paying back the ${gbp(a.capex)} in ${a.payback_years} years.` : ".")
                         : `Costs ${gbp(-a.annual_saving)} a year extra, with no up-front cost.`,
    `Over ${horizon} years it is worth ${gbp(Math.abs(a.npv))} ${a.npv >= 0 ? "more than it costs" : "less than it costs"}, in today’s money` + (paper ? ", counting the carbon price on the reported tonnes." : "."),
    ...(a.life_years ? [`Lasts about ${a.life_years} years.`] : []),
    ...(a.quoted ? ["The cost is your quote, not an estimate."] : []),
  ];
  return (
    <div className="brief-more">
      <div>
        <div className="evid-h">What to do</div>
        {a.next_steps?.length
          ? <ol className="steps">{a.next_steps.map((x, i) => <li key={i}><span>{x.step}</span><span className="owner">{x.owner}</span></li>)}</ol>
          : <p className="muted-p">No steps recorded for this action.</p>}
      </div>
      <div>
        <div className="evid-h">What it achieves</div>
        <ul className="achieves">{achieves.map((t, i) => <li key={i}>{t}</li>)}</ul>
        {a.why && <p className="why"><b>Why here:</b> {a.why}</p>}
        {a.risk && <p className="risk">⚠ {a.risk}</p>}
      </div>
    </div>
  );
}

export function ActionRow({ a, who, setWho, colour, max, onToggle, onEv, onReject, onTune }: {
  a: Action; who: string; setWho: (v: string) => void; colour: string; max: number; onToggle: () => void; onEv: () => void; onReject: (r: string) => void;
  onTune: (sets: { key: string; value: number; label: string; shown: string }[], quote: number | null | undefined, reason: string) => void;
}) {
  const [openRow, setOpenRow] = useState(false);
  const [mode, setMode] = useState<"" | "reject" | "tune">("");
  const [reason, setReason] = useState("");
  const ev = a.evidence || [];
  const shown = (e: EvidenceNote) => +(e.value * (UNITS[e.unit]?.scale || 1)).toFixed(4);
  const [vals, setVals] = useState<Record<string, string>>({});
  const costRow = ev.find((e) => e.param.startsWith("capex"));
  const [quote, setQuote] = useState("");
  const startTune = () => {
    setVals(Object.fromEntries(ev.map((e) => [e.param, String(shown(e))])));
    setQuote(costRow?.quote ? String(costRow.quote) : ""); setReason(""); setMode("tune");
  };
  const save = () => {
    const sets = ev.filter((e) => vals[e.param] !== "" && Number(vals[e.param]) !== shown(e) && !Number.isNaN(Number(vals[e.param])))
      .map((e) => {
        const value = Number(vals[e.param]) / (UNITS[e.unit]?.scale || 1);
        return { key: `${a.type}.${e.param}`, value, shown: showUnit(value, e.unit),
          label: `${a.name}: ${e.what.toLowerCase()}` + (e.param.includes(".") ? ` (${e.param.split(".")[1].toLowerCase()}s)` : "") };
      });
    const q = quote.trim() === "" ? (costRow?.quote ? null : undefined) : Number(quote.replace(/[£,\s]/g, ""));
    // null = the quote box was emptied, so drop the old quote; undefined = no quote either way.
    if (sets.length || q !== undefined) onTune(sets, q, reason);
    setMode("");
  };
  const w = Math.max(3, (Math.abs(a.npv) / (max || 1)) * 100);
  return (
    <div className={`arow ${a.selected ? "sel" : ""}`}>
      <div className="arow-main">
        <button className={`toggle ${a.selected ? "on" : ""}`} onClick={onToggle} aria-label={a.selected ? "Remove from plan" : "Add to plan"}>{a.selected ? "✓" : ""}</button>
        <button className="aname" onClick={() => setOpenRow(!openRow)}>
          <b>{a.name}{ev.length ? <span className={`strength ${strength(ev)}`} title="How well the key figures are backed">{strengthLabel(ev)}</span> : null}</b>
          <small><i style={{ background: colour }} />{a.site}{a.pinned ? " · set by you" : a.selected ? "" : a.npv <= 0 ? " · costs more than it saves" : " · doesn’t fit the budget"}</small>
        </button>
        <div className="npv">
          <div className="npv-track"><i className={a.npv >= 0 ? "pos" : "neg"} style={{ width: `${w}%` }} /></div>
          <span>{gbpk(a.npv)} <small>net</small></span>
        </div>
        <div className="kv"><b>{gbpk(a.capex)}</b><small>{costRow?.quote ? "quoted" : "cost"}</small></div>
        <div className="kv"><b>{a.payback_years ? `${a.payback_years}y` : "—"}</b><small>payback</small></div>
        <div className="kv"><b><button className="ev" onClick={onEv}>{num(a.tonnes)}</button>t</b><small>{a.type === "tariff" ? "on paper" : "CO2e/yr"}</small></div>
      </div>
      {openRow && (
        <div className="arow-more">
          <p>{a.why}</p>
          <p className="risk">⚠ {a.risk}</p>
          {a.next_steps?.length ? (
            <div className="next">
              <div className="evid-h">To make it happen</div>
              <ol>{a.next_steps.map((x, i) => <li key={i}><span>{x.step}</span><span className="owner">{x.owner}</span></li>)}</ol>
            </div>
          ) : null}
          {ev.length > 0 && (
            <div className="evid">
              <div className="evid-h">{mode === "tune" ? "Change any figure. It is remembered for every report." : "Where these numbers come from"}</div>
              {ev.map((e) => (
                <div key={e.param} className="evid-row">
                  <span className={`basis ${e.basis}`}>{BASIS[e.basis]}</span>
                  <span className="evid-what">
                    {mode === "tune" ? (
                      <label className="evid-edit">{e.what}
                        <span className="unit-input">{UNITS[e.unit]?.pre && <i>{UNITS[e.unit].pre}</i>}
                          <input inputMode="decimal" value={vals[e.param] ?? ""} onChange={(x) => setVals({ ...vals, [e.param]: x.target.value })} />
                          <i>{(UNITS[e.unit]?.post || "").trim()}</i></span>
                      </label>
                    ) : <b>{e.what}: {showUnit(e.value, e.unit)}{e.quote ? <> · <span className="quoted">your quote {gbp(e.quote)} for this site</span></> : null}</b>}
                    <small>{e.note}{e.source ? <> · {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.source}</a> : e.source}</> : null}</small>
                    {mode === "tune" && e === costRow && (
                      <label className="evid-edit quote-edit">Or this site’s quote (total)
                        <span className="unit-input"><i>£</i><input inputMode="decimal" placeholder={`e.g. ${num(a.capex)}`} value={quote} onChange={(x) => setQuote(x.target.value)} /></span>
                      </label>
                    )}
                  </span>
                </div>
              ))}
              {mode === "tune" && (
                <div className="tune">
                  <label className="who">Your name <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="so the team knows who decided" /></label>
                  <label>Why (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. installer quote from Acme, May 2026" /></label>
                  <div className="row"><button className="btn primary" onClick={save}>Save and re-plan</button><button className="btn" onClick={() => setMode("")}>Cancel</button></div>
                </div>
              )}
            </div>
          )}
          {mode === "reject" && (
            <div className="tune">
              <label className="who">Your name <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="so the team knows who decided" /></label>
              <label>Why isn’t this right for us?<input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. roof due for replacement" /></label>
              <div className="row"><button className="btn primary" onClick={() => onReject(reason)}>Remember and re-plan</button><button className="btn" onClick={() => setMode("")}>Cancel</button></div>
            </div>
          )}
          {!mode && <div className="row"><button className="btn" onClick={startTune}>Correct the numbers</button><button className="btn" onClick={() => setMode("reject")}>Not for us</button></div>}
        </div>
      )}
    </div>
  );
}
