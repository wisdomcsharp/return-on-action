"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Source = { file: string; row?: number; raw?: string };
type Evidence = { id: string; label: string; value: number; unit: string; formula: string; inputs: string[]; sources: Source[]; confidence: number };
type Action = {
  id: string; type: string; name: string; site: string; capex: number; annual_saving: number; npv: number; tonnes: number;
  payback_years: number | null; cost_per_tonne: number | null; selected: boolean; pinned: "on" | "off" | null;
  why: string; risk: string; ev: string; assumption: string; evidence?: EvidenceNote[];
  next_steps?: { step: string; owner: string }[];
};
type EvidenceNote = {
  what: string; param: string; unit: string; value: number; basis: "official" | "industry" | "estimate" | "yours";
  note: string; source: string; url: string; quote?: number | null;
};
const BASIS: Record<string, string> = { official: "Official UK data", industry: "Industry guide", estimate: "Estimate", yours: "Your figure" };
type Feedback =
  | ({ type: "reject"; action: string; label: string } & Stamp)
  | ({ type: "set"; key: string; value: number; label?: string; shown?: string } & Stamp)
  | ({ type: "quote"; action: string; value: number; label?: string } & Stamp);
// Who made a decision, when, and why: the knowledge that usually leaves with people.
type Stamp = { reason?: string; by?: string; at?: string };
const memLabel = (m: Feedback) =>
  m.type === "reject" ? `Skip ${m.label}` : m.type === "quote" ? `Quote: ${m.label} = ${gbp(m.value)}` : `${m.label || m.key} = ${m.shown ?? m.value}`;

// How each kind of figure is shown and typed: percentages as %, pence as p, everything else as is.
const UNITS: Record<string, { scale: number; pre?: string; post: string; dp: number }> = {
  pct: { scale: 100, post: "%", dp: 1 },
  gbp_m2: { scale: 1, pre: "£", post: " per m²", dp: 2 },
  gbp_kw: { scale: 1, pre: "£", post: " per kW", dp: 0 },
  kwh_kw: { scale: 1, post: " kWh per kW a year", dp: 0 },
  kw_m2: { scale: 1, post: " kW per m²", dp: 3 },
  years: { scale: 1, post: " years", dp: 0 },
  ratio: { scale: 1, post: "", dp: 2 },
  p_kwh: { scale: 100, post: "p per kWh", dp: 2 },
};
const showUnit = (v: number, unit: string) => {
  const u = UNITS[unit] || { scale: 1, post: "", dp: 2 };
  return `${u.pre || ""}${num(v * u.scale, Number.isInteger(v * u.scale) ? 0 : u.dp)}${u.post}`;
};
type Result = {
  sites: any[]; issues: Issue[]; disclosure: Disclosure; baseline: any; actions: any[]; library: Record<string, any>;
  scenario: { actions: Action[]; portfolio: any }; brief: any; evidence: Record<string, Evidence>;
  trace: { node: string; summary: string; mode: string }[]; learned: string[]; assumptions: any; ai: boolean; model: string | null;
};
type Issue = { level: string; text: string; source: Source; ask?: { to: string; text: string } };
type DRow = { label: string; ev?: string[]; cols?: string[]; total?: boolean; text?: string };
type Disclosure = {
  period: string; measured_share: number; needs: string[];
  sections: { id: string; title: string; text?: string; rows?: DRow[]; gaps?: { text: string; source: Source }[] }[];
};
type Pins = { include: string[]; exclude: string[] };
type Report = { v?: number; id: string; name: string; created: string; files: Record<string, string>; result: Result; assume: any; pins: Pins };
type Meta = { defaults: Record<string, number>; sources: Record<string, { label: string; source: string; url: string }> };
type Route = { page: "list" } | { page: "new" } | { page: "report"; id: string };

const REPORTS_KEY = "roa-reports";
const VERSION = 7; // bump when the agent's output changes, so saved reports are rebuilt from their files
const MEMORY_KEY = "roa-memory";
const SITE_COLOURS = ["#db7a30", "#464668", "#44262c", "#7d9a6a"];
const ELEC = "#464668", GAS = "#f0b080";
const MONTHS = "JFMAMJJASOND".split("");
const STEP_NAMES: Record<string, string> = { ingest: "Read and clean", footprint: "Footprint", recommend: "Find actions", simulate: "Price the plan", brief: "Write the brief", disclose: "Draft the disclosure" };
const NAME_KEY = "roa-name";
const STEPS = ["Reading your files", "Fixing messy data", "Working out the footprint", "Finding actions that pay back", "Writing the board report", "Drafting the disclosure"];
const gbp = (n: number) => (n < 0 ? "−£" : "£") + Math.abs(Math.round(n)).toLocaleString("en-GB");
const gbpk = (n: number) => (Math.abs(n) >= 1000 ? `${n < 0 ? "−" : ""}£${Math.round(Math.abs(n) / 1000)}k` : gbp(n));
const num = (n: number, d = 0) => n.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmt = (e: Evidence) =>
  e.unit === "£/kWh" ? `£${e.value.toFixed(3)}` : e.unit === "kgCO2e/kWh" ? e.value.toFixed(5) : num(e.value, e.unit.startsWith("tCO2e") || e.unit === "kgCO2e/m²" ? 1 : 0);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

async function post(path: string, body: any) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    let msg = `${path}: ${r.status}`;
    try { msg = (await r.json()).detail || msg; } catch { /* keep status */ }
    throw new Error(msg);
  }
  return r.json();
}

function pick(a: any) {
  const { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate } = a || {};
  return { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate };
}

function parseRoute(): Route {
  const h = typeof window === "undefined" ? "" : window.location.hash;
  if (h === "#/new") return { page: "new" };
  const m = h.match(/^#\/r\/(.+)$/);
  return m ? { page: "report", id: m[1] } : { page: "list" };
}
const go = (hash: string) => { window.location.hash = hash; };

/* ───────────────────────── App: list → create → report ───────────────────────── */

export default function App() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [memory, setMemory] = useState<Feedback[]>([]);
  const [route, setRoute] = useState<Route>({ page: "list" });
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<Meta | null>(null);

  const save = useCallback((next: Report[]) => {
    setReports(next);
    try { localStorage.setItem(REPORTS_KEY, JSON.stringify(next)); } catch { setError("Your browser storage is full; delete an old report."); }
  }, []);

  useEffect(() => {
    fetch("/api/assumptions").then((r) => r.json()).then(setMeta).catch(() => { /* panel falls back to no sources */ });
    const onHash = () => setRoute(parseRoute());
    onHash(); window.addEventListener("hashchange", onHash);
    let mem: Feedback[] = [];
    try { mem = JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]"); } catch { /* start empty */ }
    setMemory(mem);
    let saved: Report[] = [];
    try { saved = JSON.parse(localStorage.getItem(REPORTS_KEY) || "[]"); } catch { /* start empty */ }
    if (saved.length && saved.every((r) => r.v === VERSION)) setReports(saved);
    else if (saved.length) {
      // Older reports: re-run the agent on their own files with today's defaults and wording; names and dates stay.
      Promise.all(saved.map(async (r) => {
        if (r.v === VERSION) return r;
        const result: Result = await post("/api/analyse", { files: r.files, feedback: mem });
        return { ...r, v: VERSION, result, assume: result.assumptions, pins: { include: [], exclude: [] } };
      })).then(save).catch((e) => { setReports(saved); setError(`Couldn’t refresh older reports: ${e.message || e}`); });
    }
    else {
      // First visit: a finished sample report is already there, so there is something to click straight away.
      fetch("/api/sample").then((r) => r.json()).then(async ({ files }) => {
        const result: Result = await post("/api/analyse", { files, feedback: mem });
        save([{ v: VERSION, id: "sample", name: "Sample company · 3 UK sites", created: new Date().toISOString(), files, result, assume: result.assumptions, pins: { include: [], exclude: [] } }]);
      }).catch((e) => setError(`Couldn’t reach the agent: ${e.message || e}. Is it running? (npm run dev)`));
    }
    return () => window.removeEventListener("hashchange", onHash);
  }, [save]);

  const remember = (next: Feedback[]) => { localStorage.setItem(MEMORY_KEY, JSON.stringify(next)); setMemory(next); };
  const update = (r: Report) => setReports((prev) => {
    const next = (prev || []).map((x) => (x.id === r.id ? r : x));
    try { localStorage.setItem(REPORTS_KEY, JSON.stringify(next)); } catch { /* storage full: keep in memory */ }
    return next;
  });

  const create = async (name: string, files: Record<string, string>) => {
    const result: Result = await post("/api/analyse", { files, feedback: memory });
    const r: Report = { v: VERSION, id: Math.random().toString(36).slice(2, 9), name, created: new Date().toISOString(), files, result, assume: result.assumptions, pins: { include: [], exclude: [] } };
    save([r, ...(reports || [])]);
    go(`#/r/${r.id}`);
  };

  const current = route.page === "report" ? reports?.find((r) => r.id === route.id) : undefined;

  return (
    <>
      <header className="top">
        <button className="brand" onClick={() => go("#/")}>Return on Action<span>.</span></button>
        {current && <><span className="crumb">/</span><span className="crumb-name">{current.name}</span></>}
        <div className="grow" />
        {current
          ? <button className="btn primary" onClick={() => { (document.querySelector('[data-view="report"]') as HTMLElement)?.click(); setTimeout(() => window.print(), 80); }}>Download report</button>
          : route.page === "list" && <button className="btn primary" onClick={() => go("#/new")}>+ Create report</button>}
      </header>

      {error && <div className="wrap"><div className="alert">{error}</div></div>}
      {route.page === "new" && <Create onCreate={create} onCancel={() => go("#/")} />}
      {route.page === "report" && current && <ReportView key={current.id} report={current} meta={meta} memory={memory} remember={remember} onChange={update} />}
      {route.page === "report" && reports && !current && <div className="wrap"><div className="alert">That report isn’t on this device. <button className="link" onClick={() => go("#/")}>See all reports</button></div></div>}
      {route.page === "list" && (reports ? <List reports={reports} decisions={memory.length} onDelete={(id) => save(reports.filter((r) => r.id !== id))} /> : !error && <Loading />)}
    </>
  );
}

function Loading({ text = "Preparing your first report…" }: { text?: string }) {
  return <div className="loading"><div><div className="spin" />{text}</div></div>;
}

/* ───────────────────────── Reports list ───────────────────────── */

function List({ reports, decisions, onDelete }: { reports: Report[]; decisions: number; onDelete: (id: string) => void }) {
  return (
    <div className="wrap">
      <div className="page-head">
        <span className="pill-tag">● Energy & carbon business cases</span>
        <h1>Your reports</h1>
        <p className="lede">Each one turns a pile of bills and notes into a costed plan and a board-ready case. Click a report to open it.</p>
        {decisions > 0 && <p className="memline"><i />Every report uses the {decisions} decision{decisions === 1 ? "" : "s"} your team has recorded: quotes, corrected figures and actions ruled out.</p>}
      </div>
      <div className="reports">
        {reports.map((r) => {
          const p = r.result.scenario.portfolio, base = r.result.baseline.total_t;
          return (
            <div key={r.id} className="rrow" role="link" tabIndex={0} onClick={() => go(`#/r/${r.id}`)} onKeyDown={(e) => e.key === "Enter" && go(`#/r/${r.id}`)}>
              <div className="rr-name">
                <b>{r.name}</b>
                <small>{day(r.created)} · {r.result.sites.length} sites · {Object.keys(r.files).length} files</small>
              </div>
              <div className="rr-stat"><b>{gbpk(p.capex)}</b><small>invest</small></div>
              <div className="rr-stat"><b>{gbpk(p.annual_saving)}</b><small>saved / yr</small></div>
              <div className="rr-stat accent"><b>−{Math.round(p.share_of_baseline * 100)}%</b><small>CO2e</small></div>
              <div className="rr-bar" title={`${num(base)} t today → ${num(base - p.tonnes)} t with the plan`}>
                <i style={{ width: `${(1 - p.share_of_baseline) * 100}%` }} />
              </div>
              <div className="rr-stat"><b>{gbpk(p.npv)}</b><small>net value</small></div>
              <button className="rr-del" aria-label={`Delete ${r.name}`} onClick={(e) => { e.stopPropagation(); if (confirm(`Delete “${r.name}”? This can’t be undone.`)) onDelete(r.id); }}>×</button>
            </div>
          );
        })}
        <button className="rrow add" onClick={() => go("#/new")}>+ Create report</button>
      </div>
    </div>
  );
}

/* ───────────────────────── Create: drop files, get a report ───────────────────────── */

const NOTE_EXT = /\.(txt|md|eml)$/i;
function kindOf(name: string, text: string): { label: string; cls: string } {
  if (NOTE_EXT.test(name)) return { label: "Notes", cls: "notes" };
  if (!/\.csv$/i.test(name)) return { label: "Not supported", cls: "bad" };
  const head = (text.split(/\r?\n/)[0] || "").toLowerCase();
  if (/floor area|\barea\b|gia|sqm/.test(head)) return { label: "Sites list", cls: "sites" };
  if (/site|location|building|property/.test(head) && /usage|consumption|kwh|cost|amount|charge/.test(head)) return { label: "Bills", cls: "bills" };
  return { label: "Not recognised", cls: "bad" };
}

function Create({ onCreate, onCancel }: { onCreate: (name: string, files: Record<string, string>) => Promise<void>; onCancel: () => void }) {
  const [files, setFiles] = useState<Record<string, string>>({});
  const [name, setName] = useState(`Report · ${day(new Date().toISOString())}`);
  const [over, setOver] = useState(false);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const add = async (list: FileList | File[]) => {
    const read = await Promise.all(Array.from(list).map(async (f) => [f.name, await f.text()] as const));
    setFiles((prev) => ({ ...prev, ...Object.fromEntries(read) })); setError("");
  };
  const useSample = async () => { const d = await (await fetch("/api/sample")).json(); setFiles(d.files); setName("Sample company · 3 UK sites"); };

  const run = async () => {
    setError(""); setStep(0);
    const tick = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 260);
    try { await onCreate(name.trim() || "Untitled report", files); }
    catch (e: any) { setError(e.message || String(e)); setStep(-1); }
    clearInterval(tick);
  };

  const entries = Object.entries(files);
  const kinds = entries.map(([n, t]) => kindOf(n, t).cls);

  if (step >= 0) {
    return (
      <div className="wrap narrow">
        <div className="card progress">
          <h2>Building “{name}”</h2>
          <ol>{STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}><span>{i < step ? "✓" : i + 1}</span>{s}</li>)}</ol>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap narrow">
      <div className="page-head">
        <span className="pill-tag">● New report</span>
        <h1>Drop in your files</h1>
        <p className="lede">Energy bills, a list of your sites, and any notes or emails. As many as you like. We’ll sort them out and build the report.</p>
      </div>

      <div
        className={`drop ${over ? "over" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && input.current?.click()}
      >
        <div className="drop-icon">↑</div>
        <b>Drag files here, or click to choose</b>
        <small>CSV bill exports · a sites list (CSV) · notes or emails (.txt)</small>
        <input ref={input} type="file" multiple accept=".csv,.txt,.md,.eml" hidden onChange={(e) => e.target.files && add(e.target.files)} />
      </div>

      {entries.length > 0 && (
        <div className="flist">
          {entries.map(([n, t]) => {
            const k = kindOf(n, t);
            return (
              <div key={n} className="fitem">
                <span className={`kind ${k.cls}`}>{k.label}</span>
                <span className="fname">{n}</span>
                <small>{(t.length / 1024).toFixed(1)} KB</small>
                <button aria-label={`Remove ${n}`} onClick={() => { const x = { ...files }; delete x[n]; setFiles(x); }}>×</button>
              </div>
            );
          })}
        </div>
      )}

      {entries.length > 0 && !kinds.includes("sites") && <div className="hint warn">Add a sites list too: a CSV with each site’s name and floor area, so we can size the actions.</div>}
      {entries.length > 0 && !kinds.includes("bills") && <div className="hint warn">Add at least one bill export: a CSV with site, month and kWh or cost.</div>}
      {error && <div className="alert">{error}</div>}

      <div className="create-foot">
        <label className="namefield">Report name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="row">
          <button className="btn" onClick={onCancel}>Cancel</button>
          {entries.length === 0 && <button className="btn" onClick={useSample}>Use sample files</button>}
          <button className="btn primary" disabled={entries.length === 0} onClick={run}>Create report →</button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── One report ───────────────────────── */

type View = "data" | "plan" | "report";

function ReportView({ report, meta, memory, remember, onChange }: { report: Report; meta: Meta | null; memory: Feedback[]; remember: (m: Feedback[]) => void; onChange: (r: Report) => void }) {
  const [view, setView] = useState<View>("plan");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ ev?: string; source?: Source; title?: string } | null>(null);
  const [doc, setDoc] = useState<"board" | "disclosure">("board");
  const [showDecisions, setShowDecisions] = useState(false);
  const [asking, setAsking] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [who, setWhoState] = useState("");
  useEffect(() => { setWhoState(localStorage.getItem(NAME_KEY) || ""); }, []);
  const setWho = (v: string) => { setWhoState(v); localStorage.setItem(NAME_KEY, v); };
  const latest = useRef(report);
  latest.current = report;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { result, assume, pins } = report;

  // Re-price the plan without another AI call: sliders and ticks feel instant.
  const replan = (nextAssume: any, nextPins: Pins = pins, delay = 150) => {
    onChange({ ...latest.current, assume: nextAssume, pins: nextPins });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await post("/api/simulate", { actions: result.actions, assumptions: pick(nextAssume), prices: result.baseline.prices, total_t: result.baseline.total_t, ...nextPins });
      onChange({ ...latest.current, assume: nextAssume, pins: nextPins, result: { ...latest.current.result, scenario: r.scenario, brief: r.brief } });
    }, delay);
  };

  const toggle = (a: Action) => {
    const include = pins.include.filter((x) => x !== a.id), exclude = pins.exclude.filter((x) => x !== a.id);
    if (a.selected) exclude.push(a.id); else include.push(a.id);
    replan(assume, { include, exclude }, 0);
  };

  // Teaching the agent re-runs it on this report's files; the lesson is kept for every future report too.
  const teach = async (raw: Feedback[]) => {
    // New decisions get who and when, so the team can see the reasoning later.
    const next = raw.map((m) => (m.at ? m : { ...m, at: new Date().toISOString(), ...(who.trim() ? { by: who.trim() } : {}) }));
    remember(next); setBusy(true);
    try {
      const r: Result = await post("/api/analyse", { files: report.files, feedback: next, assumptions: pick(assume) });
      onChange({ ...latest.current, result: r, assume: r.assumptions, pins: { include: [], exclude: [] } });
    } finally { setBusy(false); }
  };

  const redraft = async () => {
    setBusy(true);
    const r = await post("/api/brief", { scenario: result.scenario, assumptions: pick(assume), prices: result.baseline.prices, total_t: result.baseline.total_t });
    onChange({ ...latest.current, result: { ...latest.current.result, brief: r.brief } }); setBusy(false);
  };

  const ev = result.evidence;
  const p = result.scenario.portfolio;
  const siteColour = (name: string) => SITE_COLOURS[result.sites.findIndex((s) => s.name === name) % SITE_COLOURS.length];
  const after = result.baseline.total_t - p.tonnes;
  const fixes = result.issues.filter((i) => i.level !== "error").length;
  // Rows keep the order the agent first found them in, so nothing jumps while you drag a slider.
  const order = result.actions.map((a: any) => a.id);

  return (
    <div className="wrap">
      <section className="hero">
        <div className="hero-head">
          <button className="back" onClick={() => go("#/")}>← All reports</button>
          {result.ai ? <span className="chip ai">AI · {result.model}</span> : <span className="chip rules" title="Set OPENAI_API_KEY to switch on the AI steps">Rules only</span>}
          {busy && <span className="chip rules">Re-planning…</span>}
        </div>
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

      <nav className="stepper">
        <Step id="data" n={1} title="Your data" sub={`${Object.keys(report.files).length} files · ${fixes} fixes`} active={view === "data"} onClick={() => setView("data")} />
        <Step id="plan" n={2} title="Best plan" sub={`${p.ids.length} actions · ${gbpk(p.capex)}`} active={view === "plan"} onClick={() => setView("plan")} />
        <Step id="report" n={3} title="Reports" sub="Board case · Disclosure" active={view === "report"} onClick={() => setView("report")} />
      </nav>

      {view === "plan" && (
        <section className="card">
          <Assumptions assume={assume} meta={meta} bills={result.baseline.prices} used={p.capex} onChange={(a) => replan(a)} />
          <div className="hint-row">Tick or untick any action. The plan updates instantly. Click a name for the reasoning.</div>
          <div className="list">
            {[...result.scenario.actions].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((a) => (
              <ActionRow key={a.id} a={a} who={who} setWho={setWho} colour={siteColour(a.site)} max={Math.max(...result.scenario.actions.map((x) => Math.abs(x.npv)))}
                onToggle={() => toggle(a)} onEv={() => setOpen({ ev: a.ev })}
                onReject={(reason) => teach([...memory, { type: "reject", action: a.id, label: `${a.name} at ${a.site}`, reason }])}
                onTune={(sets, quote, reason) => {
                  const keys = sets.map((x) => x.key);
                  const kept = memory.filter((m) => !(m.type === "set" && keys.includes(m.key)) && !(m.type === "quote" && quote !== undefined && m.action === a.id));
                  teach([...kept, ...sets.map((x) => ({ type: "set" as const, ...x, reason })),
                    ...(quote ? [{ type: "quote" as const, action: a.id, value: quote, label: `${a.name} at ${a.site}`, reason }] : [])]);
                }} />
            ))}
          </div>
          {memory.length > 0 && (
            <button className="decisions-line" onClick={() => setShowDecisions(true)}>
              <span className="dl-count">{memory.length}</span>
              <span><b>Decisions recorded</b> {memLabel(memory[memory.length - 1])}{memory.length > 1 ? ` and ${memory.length - 1} more` : ""}</span>
              <span className="dl-open">See who, when and why →</span>
            </button>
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
                  <li key={k}>
                    <div className="fx-line">
                      <button className="fx-text" onClick={() => setOpen({ source: i.source, title: i.text })}>
                        <span className={`ico ${i.level}`}>{({ fixed: "✓", estimated: "≈", filled: "+", error: "!" } as Record<string, string>)[i.level] || "•"}</span>{i.text}
                      </button>
                      {i.ask && <button className="ask" onClick={() => { setAsking(asking === k ? null : k); setCopied(false); }}>{asking === k ? "Close" : "Ask"}</button>}
                    </div>
                    {i.ask && asking === k && (
                      <div className="ask-box">
                        <div className="ask-to">To: <b>{i.ask.to}</b></div>
                        <p>{i.ask.text}</p>
                        <button className="btn small" onClick={() => { navigator.clipboard?.writeText(i.ask!.text); setCopied(true); }}>{copied ? "Copied ✓" : "Copy message"}</button>
                        <small>When the answer comes back, add it as a file to a new report.</small>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="filesrow">
            <span className="fr-label">Built from</span>
            {Object.entries(report.files).map(([f, text]) => (
              <button className="file" key={f} title="Open this file" onClick={() => setOpen({ source: { file: f, raw: text }, title: "The file exactly as uploaded" })}>{f}</button>
            ))}
          </div>
          <div className="agent-steps">
            <span className="fr-label">How the agent built this</span>
            <ol>
              {result.trace.map((t, i) => (
                <li key={t.node}>
                  <span className="as-n">{i + 1}</span>
                  <span className="as-body"><b>{STEP_NAMES[t.node] || t.node} <span className={`as-mode ${t.mode}`}>{t.mode === "ai" ? "AI" : "Rules"}</span></b><small>{t.summary}</small></span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {view === "report" && (
        <div className="doc-tabs no-print" role="tablist">
          <button role="tab" aria-selected={doc === "board"} className={doc === "board" ? "on" : ""} onClick={() => setDoc("board")}>Board case <small>for a decision</small></button>
          <button role="tab" aria-selected={doc === "disclosure"} className={doc === "disclosure" ? "on" : ""} onClick={() => setDoc("disclosure")}>Disclosure draft <small>SECR, CDP and similar</small></button>
        </div>
      )}
      {view === "report" && doc === "disclosure" && (
        <DisclosureView d={result.disclosure} ev={ev} open={setOpen} actions={result.scenario.actions} p={p} />
      )}
      {view === "report" && doc === "board" && (
        <section className="card report">
          <div className="eyebrow">Business case · for decision</div>
          <h2>{result.brief.headline}</h2>
          <p className="summary">{result.brief.summary}</p>
          <BeforeAfter before={result.baseline.total_t} after={after} />
          <table>
            <thead><tr><th>Action</th><th>Site</th><th className="r">Cost</th><th className="r">Saves / yr</th><th className="r">Payback</th><th className="r">CO2e cut / yr</th></tr></thead>
            <tbody>
              {/* Real cuts first, then the tariffs that only change the reported figure. */}
              {result.scenario.actions.filter((a) => a.selected).sort((a, b) => Number(a.type === "tariff") - Number(b.type === "tariff") || b.tonnes - a.tonnes).map((a) => (
                <tr key={a.id} className={a.type === "tariff" ? "paper-row" : ""}>
                  <td>{a.name}</td><td>{a.site}</td><td className="r">{gbp(a.capex)}</td>
                  <td className={`r ${a.annual_saving < 0 ? "cost" : ""}`}>{a.annual_saving < 0 ? `Costs ${gbp(-a.annual_saving)}` : gbp(a.annual_saving)}</td>
                  <td className="r">{a.payback_years ? `${a.payback_years} yrs` : "—"}</td>
                  <td className="r">{a.type === "tariff"
                    ? <span className="cut paper" title="Lowers reported (market-based) emissions only">−{num(a.tonnes)} t <small>on paper</small></span>
                    : <span className="cut real">−{num(a.tonnes)} t</span>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="tot-real"><td colSpan={5}>Real cut in emissions <small>less energy burned</small></td>
                <td className="r"><span className="cut real big">−{num(p.tonnes)} t</span><small className="pct">{Math.round(p.share_of_baseline * 100)}% of {num(result.baseline.total_t)} t</small></td></tr>
              {p.market_tonnes > 0 && (
                <tr className="tot-paper"><td colSpan={5}>Extra cut on paper <small>green tariffs: reported figure only</small></td>
                  <td className="r"><span className="cut paper">−{num(p.market_tonnes)} t</span></td></tr>
              )}
            </tfoot>
          </table>
          {result.scenario.actions.some((a) => a.selected && a.type === "tariff") && (
            <p className="footnote">Green tariffs cost extra each year and lower only the emissions you report, not the energy used. They are in the plan
              because the {`£${num(assume.carbon_price, 2)}`}/t carbon price values those reported tonnes at more than the extra cost. Set the carbon price to £0 to leave them out.</p>
          )}
          {result.brief.risks?.length ? <><h4>Risks</h4><ul>{result.brief.risks.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></> : null}
          <div className="decision">Decision needed: {result.brief.decision}</div>
          <div className="row no-print" style={{ marginTop: 16 }}>
            <button className="btn primary" onClick={() => window.print()}>Download PDF</button>
            {result.ai && <button className="btn" disabled={busy} onClick={redraft}>Rewrite with AI</button>}
          </div>
        </section>
      )}

      <p className="foot">Emission factors DESNZ 2025 · Click any underlined number to see its source</p>
      {open && <Drawer open={open} ev={ev} onOpen={(id) => setOpen({ ev: id })} onClose={() => setOpen(null)} />}
      {showDecisions && <Decisions memory={memory} onForget={(i) => teach(memory.filter((_, j) => j !== i))} onClose={() => setShowDecisions(false)} />}
    </div>
  );
}

const SLIDERS: { key: string; label: string; min: number; max: number; step: number; show: (v: number) => string }[] = [
  { key: "elec_price", label: "Electricity price", min: 0.12, max: 0.45, step: 0.0001, show: (v) => `${(v * 100).toFixed(2)}p/kWh` },
  { key: "gas_price", label: "Gas price", min: 0.03, max: 0.15, step: 0.0001, show: (v) => `${(v * 100).toFixed(2)}p/kWh` },
  { key: "carbon_price", label: "Carbon price", min: 0, max: 250, step: 0.01, show: (v) => `£${v.toFixed(v % 1 ? 2 : 0)}/t` },
  { key: "discount_rate", label: "Discount rate", min: 0, max: 0.15, step: 0.005, show: (v) => `${(v * 100).toFixed(1)}%` },
  { key: "horizon_years", label: "Horizon", min: 3, max: 25, step: 1, show: (v) => `${v} yrs` },
];

function Assumptions({ assume, meta, bills, used, onChange }: { assume: any; meta: Meta | null; bills: Record<string, number>; used: number; onChange: (a: any) => void }) {
  const d = meta?.defaults;
  const changed = d ? ["budget", ...SLIDERS.map((x) => x.key)].filter((k) => Math.abs((assume[k] ?? 0) - (d[k] ?? 0)) > 1e-9) : [];
  const billPrice: Record<string, number> = { elec_price: bills.electricity, gas_price: bills.gas };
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
        <span className="label">Assumptions</span>
        <span className="ap-note">{changed.length ? `${changed.length} changed from the UK defaults` : "UK averages from official sources"}</span>
        <span className="grow" />
        {d && changed.length > 0 && <button className="btn small" onClick={() => onChange({ ...assume, ...d })}>↺ Reset to UK defaults</button>}
      </div>
      <div className="sliders">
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
      </div>
    </div>
  );
}

function Stat({ big, small, accent }: { big: string; small: string; accent?: boolean }) {
  return <div className={`stat ${accent ? "accent" : ""}`}><b>{big}</b><span>{small}</span></div>;
}

function Step({ id, n, title, sub, active, onClick }: { id: string; n: number; title: string; sub: string; active: boolean; onClick: () => void }) {
  return (
    <button data-view={id} className={`step ${active ? "on" : ""}`} onClick={onClick}>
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
              {low && <circle cx={i * bw + bw / 2} cy={Math.max(H - Math.max(e, g) - 6, 4)} r={3.2} fill="#db7a30" />}
              <text x={i * bw + bw / 2} y={H + 11} textAnchor="middle" fontSize="8.5" fill="#6b6870">{m}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// The weakest of the two figures that drive the result (saving and cost) sets the badge.
function strength(ev: EvidenceNote[]) {
  const key = ev.slice(0, 2).map((e) => e.basis);
  return key.every((b) => b === "official") ? "official" : key.some((b) => b === "official" || b === "industry") ? "industry" : "estimate";
}
function strengthLabel(ev: EvidenceNote[]) {
  return { official: "Sourced", industry: "Partly sourced", estimate: "Estimate" }[strength(ev)];
}

function ActionRow({ a, who, setWho, colour, max, onToggle, onEv, onReject, onTune }: {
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

function Decisions({ memory, onForget, onClose }: { memory: Feedback[]; onForget: (i: number) => void; onClose: () => void }) {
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

function DisclosureView({ d, ev, open, actions, p }: { d: Disclosure; ev: Record<string, Evidence>; open: (o: any) => void; actions: Action[]; p: any }) {
  const planned = actions.filter((a) => a.selected && a.type !== "tariff").sort((a, b) => b.tonnes - a.tonnes);
  const tariffs = actions.filter((a) => a.selected && a.type === "tariff");
  const kpis: [string, string][] = [["Scope 1", "t:scope1"], ["Scope 2", "t:scope2"], ["Total", "t:total"], ["Per m²", "int:total"]];
  return (
    <section className="card report disclosure">
      <div className="eyebrow">Emissions disclosure · draft</div>
      <h2>Scope 1 and 2 emissions, {d.period}</h2>
      <p className="summary">Covers what UK SECR asks for (energy use, emissions, an intensity ratio, method, and efficiency actions) and the
        core of a CDP emissions answer. Every figure is the same one the plan uses: click it to see where it comes from.</p>
      <div className="kpis">
        {kpis.map(([label, id]) => ev[id] && (
          <div key={id} className="kpi"><small>{label}</small><b><Ev ev={ev} id={id} open={open} /></b><small>{ev[id].unit}</small></div>
        ))}
        <div className="kpi"><small>From bills</small><b>{Math.round(d.measured_share * 100)}%</b><small>of readings, unchanged</small></div>
      </div>

      <div className="needs">
        <b>Before publishing</b>
        <ul>{d.needs.map((n, i) => <li key={i}>{n}</li>)}</ul>
      </div>

      {d.sections.map((sec) => (
        <div key={sec.id} className="dsec">
          <h4>{sec.title}</h4>
          {sec.text && <p>{sec.text}</p>}
          {sec.rows && (
            <table>
              {sec.rows.some((r) => r.cols) && <thead><tr><th></th>{sec.rows.find((r) => r.cols)!.cols!.map((c) => <th key={c} className="r">{c}</th>)}</tr></thead>}
              <tbody>
                {sec.rows.map((r) => (
                  <tr key={r.label} className={r.total ? "dtot" : ""}>
                    <td>{r.label}</td>
                    {r.text ? <td className="r muted" colSpan={2}>{r.text}</td>
                      : (r.ev || []).map((id, k, all) => <td key={id} className="r" colSpan={!r.cols && all.length === 1 && sec.rows!.some((x) => x.cols) ? 2 : 1}>
                          <Ev ev={ev} id={id} open={open} /> <small>{ev[id]?.unit}</small></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {sec.gaps && sec.gaps.length > 0 && (
            <ul className="dgaps">{sec.gaps.map((g, i) => <li key={i}><button className="link" onClick={() => open({ source: g.source, title: g.text })}>{g.text}</button></li>)}</ul>
          )}
        </div>
      ))}

      <div className="dsec">
        <h4>Energy efficiency actions planned</h4>
        {planned.length ? (
          <table><tbody>
            {planned.map((a) => <tr key={a.id}><td>{a.name}, {a.site}</td><td className="r"><span className="cut real">−{num(a.tonnes)} t</span></td></tr>)}
            <tr className="dtot"><td>Planned cut a year</td><td className="r"><span className="cut real">−{num(p.tonnes)} t</span></td></tr>
          </tbody></table>
        ) : <p>No actions are in the plan yet.</p>}
        {tariffs.length > 0 && <p className="footnote">Green tariffs at {tariffs.map((a) => a.site).join(", ")} would lower market-based Scope 2 only; they are not counted as efficiency actions.</p>}
      </div>
      <div className="row no-print" style={{ marginTop: 16 }}>
        <button className="btn primary" onClick={() => window.print()}>Download PDF</button>
      </div>
    </section>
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
            <span className="conf" style={{ color: e.confidence < 0.8 ? "var(--accent-deep)" : "var(--ok)" }}>Confidence {Math.round(e.confidence * 100)}%</span>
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
