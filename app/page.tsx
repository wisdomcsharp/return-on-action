"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Source = { file: string; row?: number; raw?: string };
type Evidence = { id: string; label: string; value: number; unit: string; formula: string; inputs: string[]; sources: Source[]; confidence: number };
type Action = {
  id: string; type: string; name: string; site: string; capex: number; annual_saving: number; npv: number; tonnes: number;
  payback_years: number | null; cost_per_tonne: number | null; selected: boolean; pinned: "on" | "off" | null;
  why: string; risk: string; ev: string; assumption: string;
};
type Feedback = { type: "reject"; action: string; label: string; reason?: string } | { type: "set"; key: string; value: number; reason?: string };
type Result = {
  sites: any[]; issues: { level: string; text: string; source: Source }[]; baseline: any; actions: any[]; library: Record<string, any>;
  scenario: { actions: Action[]; portfolio: any }; brief: any; evidence: Record<string, Evidence>;
  trace: { node: string; summary: string; mode: string }[]; learned: string[]; assumptions: any; ai: boolean; model: string | null;
};
type View = "data" | "plan" | "report";

const MEMORY_KEY = "roa-memory";
const SITE_COLOURS = ["#1f7a55", "#2a5bd7", "#c47a12", "#8a4fbf"];
const ELEC = "#2a5bd7", GAS = "#e08a1e";
const MONTHS = "JFMAMJJASOND".split("");
const gbp = (n: number) => (n < 0 ? "−£" : "£") + Math.abs(Math.round(n)).toLocaleString("en-GB");
const gbpk = (n: number) => (Math.abs(n) >= 1000 ? `${n < 0 ? "−" : ""}£${Math.round(Math.abs(n) / 1000)}k` : gbp(n));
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
  const [view, setView] = useState<View>("plan");
  const [open, setOpen] = useState<{ ev?: string; source?: Source; title?: string } | null>(null);
  const [assume, setAssume] = useState<any>(null);
  const [pins, setPins] = useState<{ include: string[]; exclude: string[] }>({ include: [], exclude: [] });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try { setMemory(JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]")); } catch { setMemory([]); }
    fetch("/api/sample").then((r) => r.json()).then((d) => setFiles(d.files)).catch((e) => setError(String(e)));
  }, []);

  const analyse = useCallback(async (f: Record<string, string>, m: Feedback[], a?: any) => {
    setBusy(true); setError("");
    try {
      const r: Result = await post("/api/analyse", { files: f, feedback: m, assumptions: a ? pick(a) : {} });
      setResult(r); setAssume(r.assumptions); setPins({ include: [], exclude: [] });
    } catch (e: any) { setError(e.message || String(e)); }
    setBusy(false);
  }, []);

  useEffect(() => { if (files && memory) analyse(files, memory, assume); }, [files, memory]); // eslint-disable-line react-hooks/exhaustive-deps

  const remember = (next: Feedback[]) => { localStorage.setItem(MEMORY_KEY, JSON.stringify(next)); setMemory(next); };

  // Re-price the plan without another AI call: sliders and ticks feel instant.
  const replan = (nextAssume: any, nextPins = pins, delay = 150) => {
    setAssume(nextAssume); setPins(nextPins);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (!result) return;
      const r = await post("/api/simulate", { actions: result.actions, assumptions: pick(nextAssume), prices: result.baseline.prices, total_t: result.baseline.total_t, ...nextPins });
      setResult((prev) => (prev ? { ...prev, scenario: r.scenario, brief: r.brief } : prev));
    }, delay);
  };

  const toggle = (a: Action) => {
    const include = pins.include.filter((x) => x !== a.id), exclude = pins.exclude.filter((x) => x !== a.id);
    if (a.selected) exclude.push(a.id); else include.push(a.id);
    replan(assume, { include, exclude }, 0);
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
        <div>{error ? <p>Couldn’t reach the agent: {error}. Is it running? (<code>npm run dev</code>)</p> : <><div className="spin" />Reading the data and building the plan…</>}</div>
      </div>
    );
  }

  const ev = result.evidence;
  const p = result.scenario.portfolio;
  const siteColour = (name: string) => SITE_COLOURS[result.sites.findIndex((s) => s.name === name) % SITE_COLOURS.length];
  const after = result.baseline.total_t - p.tonnes;
  const fixes = result.issues.filter((i) => i.level !== "error").length;
  const overBudget = p.capex > p.budget;

  return (
    <>
      <header className="top">
        <div className="brand">Return <span>on</span> Action</div>
        {result.ai ? <span className="chip ai">AI · {result.model}</span> : <span className="chip rules" title="Set OPENAI_API_KEY to switch on the AI steps">Rules only</span>}
        <div className="grow" />
        {busy && <span className="chip rules">Working…</span>}
        <button className="btn primary" onClick={() => { setView("report"); setTimeout(() => window.print(), 50); }}>Download report</button>
      </header>

      <div className="wrap">
        {/* The answer first, in one line. */}
        <section className="hero">
          <div className="hero-line">
            <Stat big={gbpk(p.capex)} small="invest" />
            <span className="arrow">→</span>
            <Stat big={`${gbpk(p.annual_saving)}/yr`} small="saved" />
            <span className="arrow">→</span>
            <Stat big={`−${Math.round(p.share_of_baseline * 100)}%`} small="emissions" accent />
            <span className="arrow">→</span>
            <Stat big={gbpk(p.npv)} small={`net value, ${assume.horizon_years} yrs`} />
          </div>
          <BeforeAfter before={result.baseline.total_t} after={after} />
        </section>

        {/* Three steps. Each is already done; click to look inside. */}
        <nav className="stepper">
          <Step n={1} title="Your data" sub={`${Object.keys(files || {}).length} files · ${fixes} fixes`} active={view === "data"} onClick={() => setView("data")} />
          <Step n={2} title="Best plan" sub={`${p.ids.length} actions · ${gbpk(p.capex)}`} active={view === "plan"} onClick={() => setView("plan")} />
          <Step n={3} title="Board report" sub="Ready to send" active={view === "report"} onClick={() => setView("report")} />
        </nav>

        {view === "plan" && (
          <section className="card">
            <div className="budget">
              <div>
                <div className="label">Budget</div>
                <div className="budget-val">{gbp(assume.budget)}</div>
              </div>
              <input type="range" min={0} max={600000} step={10000} value={assume.budget} onChange={(e) => replan({ ...assume, budget: Number(e.target.value) })} />
              <div className={`spend ${overBudget ? "over" : ""}`}>{gbp(p.capex)} used{overBudget ? " · over budget" : ""}</div>
            </div>
            <div className="hint-row">Tick or untick any action. The plan updates instantly.</div>
            <div className="list">
              {[...result.scenario.actions].sort((a, b) => b.npv - a.npv || a.id.localeCompare(b.id)).map((a) => (
                <ActionRow key={a.id} a={a} colour={siteColour(a.site)} max={Math.max(...result.scenario.actions.map((x) => Math.abs(x.npv)))}
                  lib={result.library[a.type]} onToggle={() => toggle(a)} onEv={() => setOpen({ ev: a.ev })}
                  onReject={(reason) => remember([...(memory || []), { type: "reject", action: a.id, label: `${a.name} at ${a.site}`, reason }])}
                  onTune={(key, value, reason) => remember([...(memory || []).filter((m) => !(m.type === "set" && m.key === `${a.type}.${key}`)), { type: "set", key: `${a.type}.${key}`, value, reason }])} />
              ))}
            </div>
            <details className="more">
              <summary>More assumptions</summary>
              <div className="sliders">
                <Slider label="Electricity price" value={assume.elec_price} min={0.12} max={0.45} step={0.005} show={(v) => `${(v * 100).toFixed(1)}p/kWh`} onChange={(v) => replan({ ...assume, elec_price: v })} />
                <Slider label="Gas price" value={assume.gas_price} min={0.03} max={0.15} step={0.002} show={(v) => `${(v * 100).toFixed(1)}p/kWh`} onChange={(v) => replan({ ...assume, gas_price: v })} />
                <Slider label="Internal carbon price" value={assume.carbon_price} min={0} max={250} step={5} show={(v) => `£${v}/t`} onChange={(v) => replan({ ...assume, carbon_price: v })} />
                <Slider label="Horizon" value={assume.horizon_years} min={3} max={20} step={1} show={(v) => `${v} yrs`} onChange={(v) => replan({ ...assume, horizon_years: v })} />
              </div>
            </details>
            {memory && memory.length > 0 && (
              <div className="learned">
                <b>Remembered from you</b>
                {memory.map((m, i) => (
                  <span key={i} className="pill">{m.type === "reject" ? `Skip ${m.label}` : `${m.key.replace(".", " ").replace(/_/g, " ")} = ${m.value}`}
                    <button aria-label="Forget" onClick={() => remember(memory.filter((_, j) => j !== i))}>×</button></span>
                ))}
              </div>
            )}
          </section>
        )}

        {view === "data" && (
          <section className="card">
            <div className="two">
              <div>
                <h3 className="h">Energy by month</h3>
                <div className="legend"><i style={{ background: ELEC }} />Electricity <i style={{ background: GAS }} />Gas <i className="dot" />Estimated or filled</div>
                {result.sites.map((s) => <Monthly key={s.name} site={s.name} b={result.baseline.sites[s.name]} />)}
              </div>
              <div>
                <h3 className="h">Emissions by site <small>tCO2e a year · click a number</small></h3>
                {result.sites.map((s) => {
                  const b = result.baseline.sites[s.name], tot = b.electricity.t + b.gas.t;
                  const max = Math.max(...result.sites.map((x) => result.baseline.sites[x.name].electricity.t + result.baseline.sites[x.name].gas.t));
                  return (
                    <div className="sitebar" key={s.name}>
                      <div className="sb-head"><b>{s.name}</b><span><Ev ev={ev} id={`t:${s.name}:electricity`} open={setOpen} /> + <Ev ev={ev} id={`t:${s.name}:gas`} open={setOpen} /> = {num(tot)} t</span></div>
                      <div className="sb-track" style={{ width: `${(tot / max) * 100}%` }}>
                        <span style={{ flex: b.electricity.t, background: ELEC }} /><span style={{ flex: b.gas.t, background: GAS }} />
                      </div>
                    </div>
                  );
                })}
                <div className="total">Total <Ev ev={ev} id="t:total" open={setOpen} /> tCO2e</div>

                <h3 className="h" style={{ marginTop: 22 }}>What the agent fixed</h3>
                <ul className="fixes">
                  {result.issues.map((i, k) => (
                    <li key={k} onClick={() => setOpen({ source: i.source, title: i.text })}>
                      <span className={`ico ${i.level}`}>{({ fixed: "✓", estimated: "≈", filled: "+", error: "!" } as Record<string, string>)[i.level] || "•"}</span>{i.text}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="filesrow">
              {Object.keys(files || {}).map((f) => <span className="file" key={f}>{f}</span>)}
              <label className="file add">Use your own files<input type="file" accept=".csv,.txt" multiple hidden onChange={(e) => upload(e.target.files)} /></label>
              <span className="grow" />
              <span className="trace">{result.trace.map((t) => <span key={t.node} className={`chip ${t.mode}`} title={t.summary}>{t.node}</span>)}</span>
            </div>
          </section>
        )}

        {view === "report" && (
          <section className="card report">
            <div className="eyebrow">Business case · for decision</div>
            <h2>{result.brief.headline}</h2>
            <p className="summary">{result.brief.summary}</p>
            <BeforeAfter before={result.baseline.total_t} after={after} />
            <table>
              <thead><tr><th>Action</th><th>Site</th><th className="r">Cost</th><th className="r">Saves / yr</th><th className="r">Payback</th><th className="r">CO2e / yr</th></tr></thead>
              <tbody>
                {result.scenario.actions.filter((a) => a.selected).sort((a, b) => b.npv - a.npv).map((a) => (
                  <tr key={a.id}><td>{a.name}</td><td>{a.site}</td><td className="r">{gbp(a.capex)}</td><td className="r">{gbp(a.annual_saving)}</td><td className="r">{a.payback_years ?? "—"} yrs</td><td className="r">{num(a.tonnes)} t</td></tr>
                ))}
              </tbody>
            </table>
            {result.brief.risks?.length ? <><h4>Risks</h4><ul>{result.brief.risks.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></> : null}
            <div className="decision">Decision needed: {result.brief.decision}</div>
            <div className="row no-print" style={{ marginTop: 16 }}>
              <button className="btn primary" onClick={() => window.print()}>Download PDF</button>
              {result.ai && <button className="btn" disabled={busy} onClick={redraft}>Rewrite with AI</button>}
            </div>
          </section>
        )}

        <p className="foot">Sample data for a fictional company · Emission factors DESNZ 2025 · Click any underlined number to see its source</p>
      </div>

      {open && <Drawer open={open} ev={ev} onOpen={(id) => setOpen({ ev: id })} onClose={() => setOpen(null)} />}
    </>
  );
}

function pick(a: any) {
  const { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate } = a || {};
  return { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate };
}

function Stat({ big, small, accent }: { big: string; small: string; accent?: boolean }) {
  return <div className={`stat ${accent ? "accent" : ""}`}><b>{big}</b><span>{small}</span></div>;
}

function Step({ n, title, sub, active, onClick }: { n: number; title: string; sub: string; active: boolean; onClick: () => void }) {
  return (
    <button className={`step ${active ? "on" : ""}`} onClick={onClick}>
      <span className="tick">✓</span>
      <span><b>{n}. {title}</b><small>{sub}</small></span>
    </button>
  );
}

function BeforeAfter({ before, after }: { before: number; after: number }) {
  return (
    <div className="ba">
      <div className="ba-row"><span>Today</span><div className="ba-bar"><i style={{ width: "100%" }} className="now" /></div><b>{num(before)} t</b></div>
      <div className="ba-row"><span>With plan</span><div className="ba-bar"><i style={{ width: `${(after / before) * 100}%` }} className="then" /><i style={{ width: `${(1 - after / before) * 100}%` }} className="gap" /></div><b>{num(after)} t</b></div>
    </div>
  );
}

function Ev({ ev, id, open }: { ev: Record<string, Evidence>; id: string; open: (o: any) => void }) {
  const e = ev[id];
  return e ? <button className={`ev ${e.confidence < 0.8 ? "low" : ""}`} onClick={() => open({ ev: id })}>{fmt(e)}</button> : <>–</>;
}

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="slider">
      <label>{label}<b>{show(value)}</b></label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function Monthly({ site, b }: { site: string; b: any }) {
  const max = Math.max(...b.electricity.monthly, ...b.gas.monthly, 1);
  const W = 300, H = 74, bw = W / 12;
  return (
    <div className="monthly">
      <div className="m-head"><b>{site}</b></div>
      <svg viewBox={`0 0 ${W} ${H + 12}`} role="img" aria-label={`${site} monthly energy`}>
        {MONTHS.map((m, i) => {
          const e = (b.electricity.monthly[i] / max) * H, g = (b.gas.monthly[i] / max) * H;
          const low = b.electricity.low.includes(i + 1) || b.gas.low.includes(i + 1);
          return (
            <g key={i}>
              <rect x={i * bw + 3} y={H - e} width={bw / 2 - 3} height={e} fill={ELEC} rx={2} />
              <rect x={i * bw + bw / 2} y={H - g} width={bw / 2 - 3} height={g} fill={GAS} rx={2} />
              {low && <circle cx={i * bw + bw / 2} cy={Math.max(H - Math.max(e, g) - 6, 4)} r={3.2} fill="#a86400" />}
              <text x={i * bw + bw / 2} y={H + 11} textAnchor="middle" fontSize="8.5" fill="#8b958f">{m}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ActionRow({ a, colour, max, lib, onToggle, onEv, onReject, onTune }: {
  a: Action; colour: string; max: number; lib: any; onToggle: () => void; onEv: () => void; onReject: (r: string) => void; onTune: (k: string, v: number, r: string) => void;
}) {
  const [openRow, setOpenRow] = useState(false);
  const [mode, setMode] = useState<"" | "reject" | "tune">("");
  const [reason, setReason] = useState("");
  const params = useMemo(() => Object.entries(lib || {}).filter(([, v]) => typeof v === "number") as [string, number][], [lib]);
  const [vals, setVals] = useState<Record<string, number>>(() => Object.fromEntries(params));
  const w = Math.max(3, (Math.abs(a.npv) / (max || 1)) * 100);
  return (
    <div className={`arow ${a.selected ? "sel" : ""}`}>
      <div className="arow-main">
        <button className={`toggle ${a.selected ? "on" : ""}`} onClick={onToggle} aria-label={a.selected ? "Remove from plan" : "Add to plan"}>{a.selected ? "✓" : ""}</button>
        <button className="aname" onClick={() => setOpenRow(!openRow)}>
          <b>{a.name}</b>
          <small><i style={{ background: colour }} />{a.site}{a.pinned ? " · set by you" : a.selected ? "" : a.npv <= 0 ? " · costs more than it saves" : " · doesn’t fit the budget"}</small>
        </button>
        <div className="npv">
          <div className="npv-track"><i className={a.npv >= 0 ? "pos" : "neg"} style={{ width: `${w}%` }} /></div>
          <span>{gbpk(a.npv)} <small>net</small></span>
        </div>
        <div className="kv"><b>{gbpk(a.capex)}</b><small>cost</small></div>
        <div className="kv"><b>{a.payback_years ? `${a.payback_years}y` : "—"}</b><small>payback</small></div>
        <div className="kv"><b><button className="ev" onClick={onEv}>{num(a.tonnes)}</button>t</b><small>{a.type === "tariff" ? "on paper" : "CO2e/yr"}</small></div>
      </div>
      {openRow && (
        <div className="arow-more">
          <p>{a.why}</p>
          <p className="risk">⚠ {a.risk}</p>
          <p className="assume">{a.assumption}</p>
          {mode === "reject" && (
            <div className="tune">
              <label>Why isn’t this right for us?<input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. roof due for replacement" /></label>
              <div className="row"><button className="btn green" onClick={() => onReject(reason)}>Remember and re-plan</button><button className="btn" onClick={() => setMode("")}>Cancel</button></div>
            </div>
          )}
          {mode === "tune" && (
            <div className="tune">
              {params.map(([k]) => <label key={k}>{k.replace(/_/g, " ")}<input type="number" step="any" value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: Number(e.target.value) })} /></label>)}
              <label>Why (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. installer quote" /></label>
              <div className="row"><button className="btn green" onClick={() => params.forEach(([k, v]) => vals[k] !== v && onTune(k, vals[k], reason))}>Save and re-plan</button><button className="btn" onClick={() => setMode("")}>Cancel</button></div>
            </div>
          )}
          {!mode && <div className="row"><button className="btn" onClick={() => setMode("tune")}>Correct the numbers</button><button className="btn" onClick={() => setMode("reject")}>Not for us</button></div>}
        </div>
      )}
    </div>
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
      <aside className="drawer" role="dialog" aria-label="Where this comes from">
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
