"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Source = { file: string; row?: number; raw?: string };
type Evidence = { id: string; label: string; value: number; unit: string; formula: string; inputs: string[]; sources: Source[]; confidence: number };
type Action = {
  id: string; type: string; name: string; site: string; capex: number; annual_saving: number; npv: number; tonnes: number;
  payback_years: number | null; cost_per_tonne: number | null; selected: boolean; why: string; risk: string; ev: string; assumption: string;
};
type Feedback = { type: "reject"; action: string; label: string; reason?: string } | { type: "set"; key: string; value: number; reason?: string };
type Result = {
  sites: any[]; issues: { level: string; text: string; source: Source }[]; baseline: any; actions: any[]; library: Record<string, any>;
  scenario: { actions: Action[]; portfolio: any }; brief: any; evidence: Record<string, Evidence>;
  trace: { node: string; summary: string; mode: string }[]; learned: string[]; assumptions: any; ai: boolean; model: string | null;
};

const MEMORY_KEY = "roa-memory";
const STEPS = ["ingest", "footprint", "recommend", "simulate", "brief"];
const gbp = (n: number) => (n < 0 ? "−£" : "£") + Math.abs(Math.round(n)).toLocaleString("en-GB");
const num = (n: number, d = 0) => n.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmt = (e: Evidence) =>
  e.unit === "£/kWh" ? `£${e.value.toFixed(3)}` : e.unit === "kgCO2e/kWh" ? e.value.toFixed(5) : num(e.value, e.unit.startsWith("tCO2e") ? 1 : 0);

async function post(path: string, body: any) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

export default function Page() {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [memory, setMemory] = useState<Feedback[] | null>(null);
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [open, setOpen] = useState<{ ev?: string; source?: Source; title?: string } | null>(null);
  const [showFile, setShowFile] = useState<string | null>(null);
  const [assume, setAssume] = useState<any>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Memory lives in this browser, so the agent remembers what you told it between visits.
  useEffect(() => {
    try { setMemory(JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]")); } catch { setMemory([]); }
    fetch("/api/sample").then((r) => r.json()).then((d) => setFiles(d.files)).catch(() => setFiles({}));
  }, []);

  const analyse = useCallback(async (f: Record<string, string>, m: Feedback[], a?: any) => {
    setBusy(true); setError("");
    try {
      const r: Result = await post("/api/analyse", { files: f, feedback: m, assumptions: a ? pick(a) : {} });
      setResult(r); setAssume(r.assumptions);
    } catch (e: any) { setError(e.message || String(e)); }
    setBusy(false);
  }, []);

  useEffect(() => { if (files && memory) analyse(files, memory, assume); }, [files, memory]); // eslint-disable-line react-hooks/exhaustive-deps

  const remember = (next: Feedback[]) => { localStorage.setItem(MEMORY_KEY, JSON.stringify(next)); setMemory(next); };

  // Sliders re-price the same actions instantly, without another AI call.
  const changeAssumption = (key: string, value: number) => {
    const next = { ...assume, [key]: value };
    setAssume(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (!result) return;
      const r = await post("/api/simulate", { actions: result.actions, assumptions: pick(next), prices: result.baseline.prices, total_t: result.baseline.total_t });
      setResult({ ...result, scenario: r.scenario, brief: r.brief });
    }, 180);
  };

  const redraft = async () => {
    if (!result) return;
    setBusy(true);
    const r = await post("/api/brief", { scenario: result.scenario, assumptions: pick(assume), prices: result.baseline.prices, total_t: result.baseline.total_t });
    setResult({ ...result, brief: r.brief }); setBusy(false);
  };

  const upload = async (list: FileList | null) => {
    if (!list || !files) return;
    const next = { ...files };
    for (const f of Array.from(list)) next[f.name] = await f.text();
    setFiles(next);
  };

  if (!result) {
    return (
      <div className="loading">
        <div>{error ? <p>Couldn’t reach the agent: {error}. Is the API running? (<code>npm run dev</code>)</p> : <><div className="spin" />Running the agent on the sample data…</>}</div>
      </div>
    );
  }

  const ev = result.evidence;
  const Ev = ({ id, suffix = "" }: { id: string; suffix?: string }) =>
    ev[id] ? <button className={`ev ${ev[id].confidence < 0.8 ? "low" : ""}`} title="Show where this number comes from" onClick={() => setOpen({ ev: id })}>{fmt(ev[id])}{suffix}</button> : <>–</>;
  const p = result.scenario.portfolio;
  const actions = [...result.scenario.actions].sort((a, b) => Number(b.selected) - Number(a.selected) || b.npv - a.npv);
  const modeOf = (node: string) => result.trace.find((t) => t.node === node);

  return (
    <>
      <div className="top">
        <div className="brand">Return <span>on</span> Action</div>
        <div className="sub">Messy energy data → actions → a board-ready business case</div>
        <div className="grow" />
        {result.ai ? <span className="chip ai">AI on · {result.model}</span> : <span className="chip rules" title="Set OPENAI_API_KEY to switch on the AI steps">Rules only · no AI key set</span>}
      </div>

      <div className="shell">
        <aside className="rail">
          <div className="panel">
            <h3>Agent run {busy && "· working…"}</h3>
            <ol className="steps">
              {STEPS.map((s, i) => {
                const t = modeOf(s);
                return (
                  <li key={s}>
                    <span className={`n ${t ? "" : "wait"}`}>{i + 1}</span>
                    <div>
                      <b>{s}{t && <span className={`chip ${t.mode}`}>{t.mode === "ai" ? "AI" : "rules"}</span>}</b>
                      <p>{s === "simulate" && t ? planSummary(p) : t?.summary}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="panel memory">
            <h3>What it has learned</h3>
            {memory && memory.length ? (
              <ul>
                {memory.map((m, i) => (
                  <li key={i}>
                    <span>{m.type === "reject" ? `Skip ${m.label}` : `${m.key.replace(".", " · ").replace(/_/g, " ")} = ${m.value}`}{m.reason ? ` — ${m.reason}` : ""}</span>
                    <button className="link" onClick={() => remember(memory.filter((_, j) => j !== i))}>Forget</button>
                  </li>
                ))}
              </ul>
            ) : <p className="empty">Nothing yet. Reject an action or correct an assumption and it will remember next time.</p>}
          </div>
        </aside>

        <main>
          {/* 1. Data */}
          <section className="card">
            <div className="sec-h"><span className="num">01</span><h2>Messy data in</h2><span className="hint">{Object.keys(files || {}).length} files</span></div>
            <p className="lede">Bills exported from three suppliers, a sites register and an email from facilities. The agent reads all of it and fixes what it can, telling you what it changed and how sure it is.</p>
            <div className="files">
              {Object.keys(files || {}).map((f) => (
                <span className="file" key={f}>{f}<button className="link" onClick={() => setShowFile(showFile === f ? null : f)}>{showFile === f ? "Hide" : "View"}</button></span>
              ))}
              <label className="file" style={{ cursor: "pointer" }}>+ Replace with your own<input type="file" accept=".csv,.txt" multiple hidden onChange={(e) => upload(e.target.files)} /></label>
            </div>
            {showFile && files && <pre className="raw">{files[showFile]}</pre>}
            <ul className="issues">
              {result.issues.map((i, k) => (
                <li key={k}>
                  <span className={`chip ${i.level}`}>{i.level}</span>
                  <span>{i.text}</span>
                  <button className="link" onClick={() => setOpen({ source: i.source, title: i.text })}>Source</button>
                </li>
              ))}
            </ul>
          </section>

          {/* 2. Footprint */}
          <section className="card">
            <div className="sec-h"><span className="num">02</span><h2>Baseline footprint</h2><span className="hint">Click any number to see where it comes from</span></div>
            <table>
              <thead><tr><th>Site</th><th className="r">Electricity kWh</th><th className="r">Gas kWh</th><th className="r">Scope 2 t</th><th className="r">Scope 1 t</th></tr></thead>
              <tbody>
                {result.sites.map((s) => (
                  <tr key={s.name}>
                    <td><b>{s.name}</b><br /><small style={{ color: "var(--muted)" }}>{s.type} · {num(s.area)} m² · {s.tenure}</small></td>
                    <td className="r"><Ev id={`kwh:${s.name}:electricity`} /></td>
                    <td className="r"><Ev id={`kwh:${s.name}:gas`} /></td>
                    <td className="r"><Ev id={`t:${s.name}:electricity`} /></td>
                    <td className="r"><Ev id={`t:${s.name}:gas`} /></td>
                  </tr>
                ))}
                <tr className="total"><td>Total</td><td /><td /><td className="r" colSpan={2}><Ev id="t:total" suffix=" tCO2e" /></td></tr>
              </tbody>
            </table>
            <p className="empty" style={{ marginTop: 10 }}>Unit prices from the bills: electricity <Ev id="price:electricity" />/kWh, gas <Ev id="price:gas" />/kWh. Dotted amber = lower-confidence figure.</p>
          </section>

          {/* 3. Scenarios */}
          <section className="card">
            <div className="sec-h"><span className="num">03</span><h2>Return on action</h2><span className="hint">Drag to test the plan</span></div>
            <div className="kpis">
              <div className="kpi hero"><b>{gbp(p.npv)}</b><span>Net value over {assume.horizon_years} yrs</span></div>
              <div className="kpi"><b>{gbp(p.capex)}</b><span>Capital, of {gbp(p.budget)} budget</span></div>
              <div className="kpi"><b>{gbp(p.annual_saving)}</b><span>Saved every year</span></div>
              <div className="kpi"><b>{num(p.tonnes)} t <small style={{ fontSize: 14 }}>({Math.round(p.share_of_baseline * 100)}%)</small></b><span>Physical CO₂e cut a year{p.market_tonnes ? ` · +${num(p.market_tonnes)} t via tariffs` : ""}</span></div>
            </div>
            <div className="sliders">
              <Slider label="Budget" value={assume.budget} min={0} max={600000} step={10000} show={gbp} onChange={(v) => changeAssumption("budget", v)} />
              <Slider label="Electricity price" value={assume.elec_price} min={0.12} max={0.45} step={0.005} show={(v) => `${(v * 100).toFixed(1)}p/kWh`} onChange={(v) => changeAssumption("elec_price", v)} />
              <Slider label="Gas price" value={assume.gas_price} min={0.03} max={0.15} step={0.002} show={(v) => `${(v * 100).toFixed(1)}p/kWh`} onChange={(v) => changeAssumption("gas_price", v)} />
              <Slider label="Internal carbon price" value={assume.carbon_price} min={0} max={250} step={5} show={(v) => `£${v}/t`} onChange={(v) => changeAssumption("carbon_price", v)} />
              <Slider label="Horizon" value={assume.horizon_years} min={3} max={20} step={1} show={(v) => `${v} yrs`} onChange={(v) => changeAssumption("horizon_years", v)} />
            </div>
            <div className="actions">
              {actions.map((a) => <ActionCard key={a.id} a={a} lib={result.library[a.type]} onEv={() => setOpen({ ev: a.ev })}
                onReject={(reason) => remember([...(memory || []), { type: "reject", action: a.id, label: `${a.name} at ${a.site}`, reason }])}
                onTune={(key, value, reason) => remember([...(memory || []).filter((m) => !(m.type === "set" && m.key === `${a.type}.${key}`)), { type: "set", key: `${a.type}.${key}`, value, reason }])} />)}
            </div>
          </section>

          {/* 4. Brief */}
          <section className="card print">
            <div className="sec-h no-print"><span className="num">04</span><h2>Board brief</h2>
              <span className="hint row">
                {result.ai && <button className="btn" disabled={busy} onClick={redraft}>Redraft with AI</button>}
                <button className="btn primary" onClick={() => window.print()}>Print / PDF</button>
              </span>
            </div>
            <div className="brief">
              <div className="eyebrow">Business case · for decision</div>
              <h3>{result.brief.headline}</h3>
              <p>{result.brief.summary}</p>
              <ul>{(result.brief.points || []).map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
              {result.brief.risks?.length ? <><b>Risks</b><ul>{result.brief.risks.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></> : null}
              <div className="decision">Decision needed: {result.brief.decision}</div>
            </div>
          </section>
          <p className="foot">Sample data for a fictional company. Emission factors: DESNZ 2025. Action costs and savings are typical UK assumptions, shown on every card and editable.</p>
        </main>
      </div>

      {open && <Drawer open={open} ev={ev} onOpen={(id) => setOpen({ ev: id })} onClose={() => setOpen(null)} />}
    </>
  );
}

// The plan changes as the sliders move, so its summary is worked out here rather than taken from the first run.
function planSummary(p: any) {
  return `Best plan within ${gbp(p.budget)}: ${p.ids.length} actions, ${gbp(p.capex)} capex, ${gbp(p.annual_saving)}/yr saved, ` +
    `${num(p.tonnes)} tCO2e/yr physical cut (${Math.round(p.share_of_baseline * 100)}%)` + (p.market_tonnes ? ` plus ${num(p.market_tonnes)} t via green tariffs.` : ".");
}

function pick(a: any) {
  const { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate } = a || {};
  return { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate };
}

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="slider">
      <label>{label}<b>{show(value)}</b></label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function ActionCard({ a, lib, onEv, onReject, onTune }: { a: Action; lib: any; onEv: () => void; onReject: (reason: string) => void; onTune: (k: string, v: number, reason: string) => void }) {
  const [mode, setMode] = useState<"" | "reject" | "tune">("");
  const [reason, setReason] = useState("");
  const params = useMemo(() => Object.entries(lib || {}).filter(([, v]) => typeof v === "number") as [string, number][], [lib]);
  const [vals, setVals] = useState<Record<string, number>>(() => Object.fromEntries(params));
  return (
    <article className={`action ${a.selected ? "sel" : ""} ${a.npv <= 0 ? "neg" : ""}`}>
      <header>
        <div><h4>{a.name}</h4><div className="site">{a.site}</div></div>
        {a.selected ? <span className="chip fixed">In the plan</span> : a.npv <= 0 ? <span className="chip rules">Doesn’t pay back</span> : <span className="chip estimated">Over budget</span>}
      </header>
      <div className="figs">
        <div><b>{gbp(a.capex)}</b><span>Capital</span></div>
        <div><b>{gbp(a.annual_saving)}</b><span>Saved / yr</span></div>
        <div><b><button className="ev" onClick={onEv}>{num(a.tonnes, 1)}</button> t</b><span>{a.type === "tariff" ? "Market-based / yr" : "CO₂e cut / yr"}</span></div>
        <div><b>{a.payback_years ?? "—"}{a.payback_years ? " yrs" : ""}</b><span>Payback</span></div>
        <div><b>{gbp(a.npv)}</b><span>Net value</span></div>
        <div><b>{a.cost_per_tonne == null ? "—" : gbp(Math.abs(a.cost_per_tonne))}</b><span>{a.cost_per_tonne != null && a.cost_per_tonne < 0 ? "Saved per tonne cut" : "Cost per tonne cut"}</span></div>
      </div>
      <p className="why">{a.why}</p>
      <p className="risk">⚠ {a.risk}</p>
      {mode === "reject" && (
        <div className="tune">
          <label>Why isn’t this right for us?<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. roof due for replacement" /></label>
          <div className="row"><button className="btn green" onClick={() => onReject(reason)}>Remember and re-plan</button><button className="btn" onClick={() => setMode("")}>Cancel</button></div>
        </div>
      )}
      {mode === "tune" && (
        <div className="tune">
          {params.map(([k]) => (
            <label key={k}>{k.replace(/_/g, " ")}<input type="number" step="any" value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: Number(e.target.value) })} /></label>
          ))}
          <label>Why (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. installer quote" /></label>
          <div className="row">
            <button className="btn green" onClick={() => params.forEach(([k, v]) => vals[k] !== v && onTune(k, vals[k], reason))}>Save and re-plan</button>
            <button className="btn" onClick={() => setMode("")}>Cancel</button>
          </div>
        </div>
      )}
      {!mode && (
        <div className="row">
          <button className="btn" onClick={() => setMode("tune")}>Correct assumptions</button>
          <button className="btn" onClick={() => setMode("reject")}>Not for us</button>
        </div>
      )}
    </article>
  );
}

function Drawer({ open, ev, onOpen, onClose }: { open: { ev?: string; source?: Source; title?: string }; ev: Record<string, Evidence>; onOpen: (id: string) => void; onClose: () => void }) {
  const e = open.ev ? ev[open.ev] : null;
  useEffect(() => {
    const k = (x: KeyboardEvent) => x.key === "Escape" && onClose();
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Evidence">
        <div className="row" style={{ justifyContent: "space-between" }}><b>Where this comes from</b><button className="link" onClick={onClose}>Close ✕</button></div>
        {e ? (
          <>
            <div>{e.label}</div>
            <div className="val">{fmt(e)} <small>{e.unit}</small></div>
            <span className="conf" style={{ color: e.confidence < 0.8 ? "var(--amber)" : "var(--green)" }}>Confidence {Math.round(e.confidence * 100)}%</span>
            {e.formula && <><h4>How it was worked out</h4><div className="formula">{e.formula}</div></>}
            {e.inputs.length > 0 && <><h4>Built from</h4><div className="inputs">{e.inputs.map((id) => ev[id] && (
              <button key={id} onClick={() => onOpen(id)}><span>{ev[id].label}</span><b>{fmt(ev[id])} {ev[id].unit}</b></button>))}</div></>}
            {e.sources.length > 0 && <><h4>Source</h4>{e.sources.map((s, i) => <div key={i} className="src">{s.file}{s.row ? ` · row ${s.row}` : ""}{s.raw ? `\n${s.raw}` : ""}</div>)}</>}
          </>
        ) : open.source ? (
          <><div>{open.title}</div><h4>Source</h4><div className="src">{open.source.file}{open.source.row ? ` · line ${open.source.row}` : ""}{open.source.raw ? `\n${open.source.raw}` : ""}</div></>
        ) : null}
      </aside>
    </>
  );
}
