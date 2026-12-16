"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Source = { file: string; row?: number; raw?: string };
type Evidence = { id: string; label: string; value: number; unit: string; formula: string; inputs: string[]; sources: Source[]; confidence: number };
type Action = {
  id: string; type: string; name: string; site: string; capex: number; annual_saving: number; npv: number; tonnes: number;
  payback_years: number | null; cost_per_tonne: number | null; selected: boolean; pinned: "on" | "off" | null;
  why: string; risk: string; ev: string; assumption: string; evidence?: EvidenceNote[];
  next_steps?: { step: string; owner: string }[]; life_years?: number; quoted?: boolean;
};
type EvidenceNote = {
  what: string; param: string; unit: string; value: number; basis: "official" | "industry" | "estimate" | "yours";
  note: string; source: string; url: string; quote?: number | null;
};
const BASIS: Record<string, string> = { official: "Official UK data", industry: "Industry guide", estimate: "Estimate", yours: "Your figure" };
type Feedback =
  | ({ type: "reject"; action: string; label: string } & Stamp)
  | ({ type: "set"; key: string; value: number; label?: string; shown?: string } & Stamp)
  | ({ type: "quote"; action: string; value: number; label?: string } & Stamp)
  | ({ type: "reading"; key: ReadingKey; kwh?: number; label: string } & Stamp)
  | ({ type: "market"; site: string; kg_per_kwh: number; label: string } & Stamp)
  | ({ type: "scope3" } & Stamp)
  | ({ type: "target"; base_year: number; cut: number; by_year: number } & Stamp)
  | ({ type: "triage"; card: string; status: "track" | "dismiss"; label: string } & Stamp)
  | ({ type: "answer"; req: string; text: string; label: string } & Stamp);
// Something found beyond electricity and gas: kept with its source and an owner, for someone to triage.
type Found = {
  counted_t?: number; counted_ev?: string[]; counted_by?: string[];
  id: string; category: string; scope: string; title: string; detail: string; why: string; sites: string[]; owner: string;
  next_step: string; source: Source; quote: string; draft: { to: string; text: string } | null; origin: string; mode: string;
  status: "track" | "dismiss" | null; by?: string;
};
type Answer = { answer: { text: string; refs: string[] }[]; gaps: string; dropped: number; mode: string };
type ReadingKey = { site: string; month: number; fuel: string };
// Who made a decision, when, and why: the knowledge that usually leaves with people.
type Stamp = { reason?: string; by?: string; at?: string };
const memLabel = (m: Feedback): string => {
  switch (m.type) {
    case "reject": return `Skip ${m.label}`;
    case "quote": return `Quote: ${m.label} = ${gbp(m.value)}`;
    case "set": return `${m.label || m.key} = ${m.shown ?? m.value}`;
    case "reading": return m.kwh != null ? `${m.label}: set to ${num(m.kwh)} kWh` : `${m.label}: confirmed`;
    case "market": return `${m.site} electricity: ${m.label}`;
    case "scope3": return "Scope 3 left out of the disclosure";
    case "target": return `Target: −${Math.round(m.cut * 100)}% by ${m.by_year} (base year ${m.base_year})`;
    case "triage": return `${m.status === "track" ? "Tracking" : "Dismissed"}: ${m.label}`;
    case "answer": return `${m.label}: “${m.text.length > 60 ? m.text.slice(0, 60) + "…" : m.text}”`;
  }
};
// One decision per subject: a new answer replaces the old one.
const sameSubject = (a: Feedback, b: Feedback) =>
  a.type === b.type && (a.type === "reading" ? JSON.stringify(a.key) === JSON.stringify((b as any).key)
    : a.type === "market" ? a.site === (b as any).site : a.type === "triage" ? a.card === (b as any).card : a.type === "answer" ? a.req === (b as any).req : a.type === "scope3" || a.type === "target");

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
  found?: Found[];
  frameworks?: Frameworks;
};
type FwReq = { id: string; title: string; what: string; asks: Record<string, string | null>; pillar: string; owner: string;
  status: "covered" | "partial" | "missing"; detail: string; refs: string[]; fix: Need["id"] | null; ask: { to: string; text: string } | null;
  basis: "data" | "document" | "stated" | null; answer?: string };
type Frameworks = { frameworks: { id: string; name: string; full: string; status: string; source: string; url: string }[];
  requirements: FwReq[]; summary: Record<string, { asked: number; covered: number; partial: number; missing: number }> };
type Issue = {
  level: string; text: string; source: Source; ask?: { to: string; text: string };
  key?: ReadingKey; kwh?: number; resolved?: { how: "confirmed" | "corrected"; by: string; kwh?: number | null };
};
type Need = { id: "readings" | "market" | "scope3" | "target"; title: string; done: boolean; action: string };
type DRow = { label: string; ev?: string[]; cols?: string[]; total?: boolean; text?: string };
type Disclosure = {
  period: string; measured_share: number; needs: Need[]; ready: boolean;
  target: { cut: number; by_year: number; base_year: number } | null;
  sections: { id: string; title: string; text?: string; rows?: DRow[]; gaps?: { text: string; source: Source }[] }[];
};
type Pins = { include: string[]; exclude: string[] };
type Report = { v?: number; id: string; name: string; created: string; files: Record<string, string>; result: Result; assume: any; pins: Pins };
type Meta = { defaults: Record<string, number>; sources: Record<string, { label: string; source: string; url: string }> };
type Route = { page: "list" } | { page: "new" } | { page: "report"; id: string };

const REPORTS_KEY = "roa-reports";
const VERSION = 15; // bump when the agent's output changes, so saved reports are rebuilt from their files
const MEMORY_KEY = "roa-memory";
const SITE_COLOURS = ["#db7a30", "#464668", "#44262c", "#7d9a6a"];
const ELEC = "#464668", GAS = "#f0b080";
const MONTHS = "JFMAMJJASOND".split("");
const STEP_NAMES: Record<string, string> = { ingest: "Read and clean", footprint: "Footprint", recommend: "Find actions", simulate: "Price the plan", brief: "Write the brief", disclose: "Draft the disclosure", uncover: "Also found" };
const NAME_KEY = "roa-name";
const STEPS = ["Reading your files", "Fixing messy data", "Working out the footprint", "Finding actions that pay back", "Writing the board report", "Drafting the disclosure"];
const gbp = (n: number) => (n < 0 ? "−£" : "£") + Math.abs(Math.round(n)).toLocaleString("en-GB");
const gbpk = (n: number) => (Math.abs(n) >= 1000 ? `${n < 0 ? "−" : ""}£${Math.round(Math.abs(n) / 1000)}k` : gbp(n));
const num = (n: number, d = 0) => n.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmt = (e: Evidence) =>
  e.unit === "£/kWh" ? `£${e.value.toFixed(3)}` : e.unit === "kgCO2e/kWh" ? e.value.toFixed(5) : num(e.value, e.unit.startsWith("tCO2e") || e.unit === "kgCO2e/m²" ? 1 : 0);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

async function post(path: string, body: any, retry = 1): Promise<any> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // A server that is still starting up (or a cold start on Vercel) can fail once: try again before giving up.
  if (r.status >= 500 && retry > 0) { await new Promise((ok) => setTimeout(ok, 1500)); return post(path, body, retry - 1); }
  if (!r.ok) {
    // Always a sentence a person can act on, never a bare status code.
    let msg = r.status === 413 ? "That file is too large to send (over about 4 MB). Split it, or export it as CSV."
      : r.status === 401 ? "You’ve been signed out. Reload the page and sign in again."
      : r.status === 504 ? "That took too long. Try again, or with fewer files at once."
      : "Something went wrong on our side. Try again; if it keeps happening, remove the last file you added.";
    try { const d = (await r.json()).detail; if (typeof d === "string") msg = d; } catch { /* keep the sentence */ }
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
  const [shared, setShared] = useState(false);

  // Team storage (Postgres) when the server has it; this browser's storage otherwise, and always as a cache.
  const remote = useRef(false);
  const synced = useRef<Record<string, string>>({});
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sync = useCallback((next: Report[]) => {
    if (!remote.current) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(async () => {
      try {
        const ids = new Set(next.map((r) => r.id));
        for (const r of next) {
          const json = JSON.stringify(r);
          if (synced.current[r.id] === json) continue;
          const res = await fetch(`/api/store/reports/${encodeURIComponent(r.id)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: json });
          if (res.ok) synced.current[r.id] = json;
        }
        for (const id of Object.keys(synced.current)) {
          if (ids.has(id)) continue;
          const res = await fetch(`/api/store/reports/${encodeURIComponent(id)}`, { method: "DELETE" });
          if (res.ok) delete synced.current[id];
        }
      } catch { /* offline: this browser still has everything, and the next change retries */ }
    }, 700);
  }, []);

  const save = useCallback((next: Report[]) => {
    setReports(next);
    try { localStorage.setItem(REPORTS_KEY, JSON.stringify(next)); } catch { setError("Your browser storage is full; delete an old report."); }
    sync(next);
  }, [sync]);

  useEffect(() => {
    fetch("/api/assumptions").then((r) => r.json()).then(setMeta).catch(() => { /* panel falls back to no sources */ });
    const onHash = () => setRoute(parseRoute());
    onHash(); window.addEventListener("hashchange", onHash);
    (async () => {
    let mem: Feedback[] = [];
    try { mem = JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]"); } catch { /* start empty */ }
    let saved: Report[] = [];
    try { saved = JSON.parse(localStorage.getItem(REPORTS_KEY) || "[]"); } catch { /* start empty */ }
    try {
      const st = await fetch("/api/store").then((r) => r.json());
      if (st.enabled) {
        remote.current = true; setShared(true);
        synced.current = Object.fromEntries((st.reports as Report[]).map((r) => [r.id, JSON.stringify(r)]));
        // The team's copy wins. A first visit to an empty team database brings this browser's reports and decisions along.
        if (st.reports.length) saved = st.reports;
        if (st.memory) mem = st.memory;
        else if (mem.length) fetch("/api/store/memory", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(mem) });
        localStorage.setItem(MEMORY_KEY, JSON.stringify(mem));
        if (!st.reports.length && saved.length) sync(saved);
      }
    } catch { /* no team storage: this browser only */ }
    setMemory(mem);
    if (saved.length && saved.every((r) => r.v === VERSION)) {
      setReports(saved);
      try { localStorage.setItem(REPORTS_KEY, JSON.stringify(saved)); } catch { /* full: still in memory */ }
    }
    else if (saved.length) {
      // Older reports: re-run the agent on their own files with today's defaults and wording; names and dates stay.
      Promise.all(saved.map(async (r) => {
        if (r.v === VERSION) return r;
        // The built-in sample takes today's sample files, so it always shows what the agent can do now.
        const files = r.id === "sample" ? (await (await fetch("/api/sample")).json()).files : r.files;
        const result: Result = await post("/api/analyse", { files, feedback: mem });
        return { ...r, v: VERSION, files, result, assume: result.assumptions, pins: { include: [], exclude: [] } };
      })).then(save).catch((e) => { setReports(saved); setError(`Couldn’t refresh older reports: ${e.message || e}`); });
    }
    else {
      // First visit: a finished sample report is already there, so there is something to click straight away.
      fetch("/api/sample").then((r) => r.json()).then(async ({ files }) => {
        const result: Result = await post("/api/analyse", { files, feedback: mem });
        save([{ v: VERSION, id: "sample", name: "Sample company · 3 UK sites", created: new Date().toISOString(), files, result, assume: result.assumptions, pins: { include: [], exclude: [] } }]);
      }).catch((e) => setError(`Couldn’t reach the agent: ${e.message || e}. Is it running? (npm run dev)`));
    }
    })();
    return () => window.removeEventListener("hashchange", onHash);
  }, [save, sync]);

  const remember = (next: Feedback[]) => {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(next)); setMemory(next);
    if (remote.current) fetch("/api/store/memory", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) }).catch(() => { /* retried on the next decision */ });
  };
  const update = (r: Report) => setReports((prev) => {
    const next = (prev || []).map((x) => (x.id === r.id ? r : x));
    try { localStorage.setItem(REPORTS_KEY, JSON.stringify(next)); } catch { /* storage full: keep in memory */ }
    sync(next);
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
      {route.page === "list" && (reports ? <List reports={reports} decisions={memory.length} shared={shared} onDelete={(id) => save(reports.filter((r) => r.id !== id))} /> : !error && <Loading />)}
    </>
  );
}

function Loading({ text = "Preparing your first report…" }: { text?: string }) {
  return <div className="loading"><div><div className="spin" />{text}</div></div>;
}

/* ───────────────────────── Reports list ───────────────────────── */

function List({ reports, decisions, shared, onDelete }: { reports: Report[]; decisions: number; shared: boolean; onDelete: (id: string) => void }) {
  return (
    <div className="wrap">
      <div className="page-head">
        <span className="pill-tag">● Energy & carbon business cases</span>
        <h1>Your reports</h1>
        <p className="lede">Each one turns a pile of bills and notes into a costed plan and a board-ready case. Click a report to open it.</p>
        <p className={`saveline ${shared ? "on" : ""}`}><i />{shared ? "Shared with your team: everyone who signs in sees the same reports and decisions." : "Saved in this browser."}</p>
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
              <div className="rr-stat"><b>{gbpk(Math.abs(p.annual_saving))}</b><small>{p.annual_saving < 0 ? "cost / yr" : "saved / yr"}</small></div>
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

function kindOf(name: string, text: string): { label: string; cls: string } {
  const first = (text.split(/\r?\n/)[0] || "").toLowerCase();
  const csvLike = /\.csv$/i.test(name) || (first.split(",").length > 2 && /site|location|building|property|premises/.test(first));
  if (!csvLike) return { label: "Notes", cls: "notes" };
  const head = (text.split(/\r?\n/)[0] || "").toLowerCase();
  if (/floor area|\barea\b|gia|sqm/.test(head)) return { label: "Sites list", cls: "sites" };
  if (/site|location|building|property/.test(head) && /usage|consumption|kwh|cost|amount|charge/.test(head)) return { label: "Bills", cls: "bills" };
  return { label: "Not recognised", cls: "bad" };
}

// Plain text is read in the browser. PDFs, images and Excel are read once by the agent (the AI for scans
// and photos) into the same rows a CSV would give; the report keeps what was read, not the original.
const TEXT_EXT = /\.(csv|txt|md|eml|tsv)$/i;
const ACCEPT = ".csv,.tsv,.txt,.md,.eml,.pdf,.xlsx,.xlsm,.png,.jpg,.jpeg,.webp,.gif,.heic";
async function shrinkImage(f: File): Promise<string> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } catch { return await asDataUrl(f); }
}
const asDataUrl = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(f); });
async function readUploads(list: File[], status: (s: string) => void): Promise<{ files: Record<string, string>; notes: string[] }> {
  const files: Record<string, string> = {}, notes: string[] = [];
  for (const f of list) {
    if (TEXT_EXT.test(f.name)) { files[f.name] = await f.text(); continue; }
    status(`Reading ${f.name}…`);
    try {
      const isImg = f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic)$/i.test(f.name);
      if (!isImg && f.size > 3_200_000) { notes.push(`${f.name} is too large to read here (over 3 MB). Split it, or export it as CSV.`); continue; }
      const data = isImg ? await shrinkImage(f) : await asDataUrl(f);
      const r = await post("/api/extract", { name: f.name, type: isImg ? "image/jpeg" : f.type, data });
      Object.assign(files, r.files); notes.push(r.note);
    } catch (e: any) { notes.push(`${f.name}: ${e.message || e}`); }
  }
  status("");
  return { files, notes };
}

function Create({ onCreate, onCancel }: { onCreate: (name: string, files: Record<string, string>) => Promise<void>; onCancel: () => void }) {
  const [files, setFiles] = useState<Record<string, string>>({});
  const [name, setName] = useState(`Report · ${day(new Date().toISOString())}`);
  const [over, setOver] = useState(false);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const [reading, setReading] = useState("");
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const add = async (list: FileList | File[]) => {
    setError("");
    const r = await readUploads(Array.from(list), setReading);
    setFiles((prev) => ({ ...prev, ...r.files })); setReadNotes((n) => [...n, ...r.notes]);
  };
  // A different made-up company each time, so every demo report has its own estate and numbers.
  const useSample = async () => {
    const d = await (await fetch("/api/sample?random=1")).json();
    setFiles(d.files); setName(d.name || "Sample company"); setReadNotes([]);
  };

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
        <small>Whatever you have: bill exports (CSV or Excel), PDF bills, photos of bills, a list of sites, notes or emails. Anything missing is estimated and flagged.</small>
        <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => e.target.files && add(e.target.files)} />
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

      {reading && <div className="hint reading"><span className="spin" />{reading}</div>}
      {readNotes.length > 0 && <ul className="read-notes">{readNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {entries.length > 0 && !kinds.includes("sites") && kinds.includes("bills") && <div className="hint">No sites list? That’s fine: the sites are taken from the bills. Add floor areas and heating later to get more actions.</div>}
      {entries.length > 0 && !kinds.includes("bills") && kinds.includes("sites") && <div className="hint">No bills? That’s fine: energy is estimated from UK benchmarks for each site’s size, and flagged so you can replace it later.</div>}
      {error && <div className="alert">{error}</div>}

      <div className="create-foot">
        <label className="namefield">Report name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="row">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn" onClick={useSample}>{entries.length ? "New sample company" : "Try with a sample company"}</button>
          <button className="btn primary" disabled={entries.length === 0 || !!reading} onClick={run}>Create report →</button>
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
  const [openAct, setOpenAct] = useState<string | null>(null);
  const [showDecisions, setShowDecisions] = useState(false);
  const [fixing, setFixing] = useState<Need["id"] | null>(null);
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

  // Answers from the disclosure checklist are decisions too: recorded with who, when and why.
  const decide = (items: Feedback[]) => teach([...memory.filter((m) => !items.some((n) => sameSubject(m, n))), ...items]);

  // Revising the data: add or remove files, then rebuild the report from them.
  const [draftFiles, setDraftFiles] = useState<Record<string, string>>(report.files);
  const [rebuildError, setRebuildError] = useState("");
  const [reading, setReading] = useState("");
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const addInput = useRef<HTMLInputElement>(null);
  useEffect(() => { setDraftFiles(report.files); }, [report.id]);
  const filesChanged = JSON.stringify(Object.keys(draftFiles).sort().map((f) => [f, draftFiles[f]])) !== JSON.stringify(Object.keys(report.files).sort().map((f) => [f, report.files[f]]));
  const rebuild = async () => {
    setBusy(true); setRebuildError("");
    try {
      const r: Result = await post("/api/analyse", { files: draftFiles, feedback: memory, assumptions: pick(assume) });
      onChange({ ...latest.current, files: draftFiles, result: r, assume: r.assumptions, pins: { include: [], exclude: [] } });
      setReadNotes([]);
    } catch (e: any) { setRebuildError(e.message || String(e)); }
    finally { setBusy(false); }
  };

  const redraft = async () => {
    setBusy(true);
    const r = await post("/api/brief", { scenario: result.scenario, assumptions: pick(assume), prices: result.baseline.prices, total_t: result.baseline.total_t });
    onChange({ ...latest.current, result: { ...latest.current.result, brief: r.brief } }); setBusy(false);
  };

  // A reference from Ask: open whatever it points at, in the same drawer as every other number.
  const openRef = (ref: string) => {
    const [kind, ...rest] = ref.split(":"); const id = rest.join(":");
    if (kind === "ev") setOpen({ ev: id });
    else if (kind === "action") { const a = result.scenario.actions.find((x) => x.id === id); if (a) setOpen({ ev: a.ev }); }
    else if (kind === "issue") { const i = result.issues[Number(id)]; if (i) setOpen({ source: i.source, title: i.text }); }
    else if (kind === "found") { const c = found.find((x) => x.id === id); if (c) setOpen({ source: c.source, title: c.title }); }
    else if (kind === "file") setOpen({ source: { file: id, raw: report.files[id] }, title: "The file exactly as uploaded" });
    else if (kind === "decision") setShowDecisions(true);
    else if (kind === "fw") { const r = result.frameworks?.requirements.find((x) => x.id === id); if (r) setOpen({ source: { file: "Frameworks", raw: `${r.status === "covered" ? "Covered" : r.status === "partial" ? "Partly covered" : "Missing"}: ${r.detail}` }, title: r.title }); }
  };
  const refLabel = (ref: string) => {
    const [kind, ...rest] = ref.split(":"); const id = rest.join(":");
    if (kind === "ev") return ev[id]?.label || id;
    if (kind === "action") { const a = result.scenario.actions.find((x) => x.id === id); return a ? `${a.name} at ${a.site}` : id; }
    if (kind === "issue") return result.issues[Number(id)]?.text || "A data fix";
    if (kind === "found") return found.find((x) => x.id === id)?.title || "Also found";
    if (kind === "decision") return "A recorded decision";
    if (kind === "fw") return `Frameworks: ${result.frameworks?.requirements.find((x) => x.id === id)?.title || id}`;
    return id;
  };
  // Triage is a decision like any other (who, when, why), but it needs no re-run: only the card changes.
  const triage = (c: Found, status: "track" | "dismiss" | null) => {
    const rest = memory.filter((m) => !(m.type === "triage" && m.card === c.id));
    remember(status ? [...rest, { type: "triage", card: c.id, status, label: c.title, at: new Date().toISOString(), ...(who.trim() ? { by: who.trim() } : {}) }] : rest);
    onChange({ ...latest.current, result: { ...latest.current.result, found: (latest.current.result.found || []).map((x) => x.id === c.id ? { ...x, status, by: status ? who.trim() || undefined : undefined } : x) } });
  };

  // A typed answer for a framework requirement: recorded with who and when, and the map is re-checked at once (no AI).
  const answer = async (r: FwReq, text: string) => {
    const rest = memory.filter((m) => !(m.type === "answer" && m.req === r.id));
    const next: Feedback[] = text.trim() ? [...rest, { type: "answer", req: r.id, text: text.trim(), label: r.title, at: new Date().toISOString(), ...(who.trim() ? { by: who.trim() } : {}) }] : rest;
    remember(next);
    const fw: Frameworks = await post("/api/frameworks", { result: latest.current.result, files: report.files, feedback: next });
    onChange({ ...latest.current, result: { ...latest.current.result, frameworks: fw } });
  };

  const ev = result.evidence;
  const found = result.found || [];
  const toTriage = found.filter((c) => c.status !== "dismiss").length;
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
          <AiBadge result={result} />
          {busy && <span className="chip rules">Re-planning…</span>}
        </div>
        <div className="hero-line">
          <Stat big={gbpk(p.capex)} small="invest" />
          <span className="arrow">→</span>
          {/* A plan of green tariffs only costs money each year: say "extra cost", never "saved −£24". */}
          <Stat big={`${gbpk(Math.abs(p.annual_saving))}/yr`} small={p.annual_saving < 0 ? "extra cost" : "saved"} />
          <span className="arrow">→</span>
          <Stat big={Math.round(p.share_of_baseline * 100) ? `−${Math.round(p.share_of_baseline * 100)}%` : "0%"}
            small={!Math.round(p.share_of_baseline * 100) && p.market_tonnes ? `real cut · ${num(p.market_tonnes)} t on paper only` : "emissions"} accent />
          <span className="arrow">→</span>
          <Stat big={gbpk(p.npv)} small={`net value, ${assume.horizon_years} yrs`} />
        </div>
        <BeforeAfter before={result.baseline.total_t} after={after} />
      </section>

      <nav className="stepper">
        <Step id="data" n={1} title="Your data" sub={`${Object.keys(report.files).length} files · ${fixes} fixes${toTriage ? ` · ${toTriage} also found` : ""}`} active={view === "data"} onClick={() => setView("data")} />
        <Step id="plan" n={2} title="Best plan" sub={`${p.ids.length} actions · ${gbpk(p.capex)}`} active={view === "plan"} onClick={() => setView("plan")} />
        <Step id="report" n={3} title="Reports" sub="Board case · Disclosure" active={view === "report"} onClick={() => setView("report")} />
      </nav>

      <AskBox report={report} memory={memory} openRef={openRef} refLabel={refLabel} />


      {view === "plan" && (
        <section className="card">
          <Assumptions assume={assume} meta={meta} bills={result.baseline.prices} used={p.capex} onChange={(a) => replan(a)} />
          {result.scenario.actions.length === 0 ? (
            <div className="hint">No actions yet: there isn’t enough about the sites to size any. Add a sites list with floor area, heating, lighting and whether you own each site, or more months of bills, under <button className="link" onClick={() => setView("data")}>Your data</button>, then rebuild.</div>
          ) : <div className="hint-row">Tick or untick any action. The plan updates instantly. Click a name for the reasoning.</div>}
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
              {Object.keys(result.baseline.other?.cats || {}).length > 0 && (
                <div className="other-src">
                  <h4>Beyond electricity and gas <small>DESNZ 2025 factors, row by row</small></h4>
                  {Object.entries(result.baseline.other.cats as Record<string, any>).map(([k, c]) => (
                    <div className="os-row" key={k}><span>{k} <small>Scope {c.scope}{c.sites?.length ? ` · ${c.sites.join(", ")}` : ""}</small></span><span><Ev ev={ev} id={c.ev} open={setOpen} /> t</span></div>
                  ))}
                </div>
              )}
              <div className="total">Total Scope 1 + 2 <Ev ev={ev} id="t:total" open={setOpen} /> tCO2e
                {ev["t:scope3"] && <small className="s3"> · plus Scope 3 from your files <Ev ev={ev} id="t:scope3" open={setOpen} /> t, reported separately</small>}</div>

              <h3 className="h" style={{ marginTop: 22 }}>What the agent fixed</h3>
              <ul className="fixes">
                {result.issues.map((i, k) => (
                  <li key={k}>
                    <div className="fx-line">
                      <button className="fx-text" onClick={() => setOpen({ source: i.source, title: i.text })}>
                        <span className={`ico ${i.level}`}>{({ fixed: "✓", estimated: "≈", filled: "+", error: "!", missing: "?" } as Record<string, string>)[i.level] || "•"}</span>{i.text}
                      </button>
                      {i.ask && <button className="ask" onClick={() => { setAsking(asking === k ? null : k); setCopied(false); }}>{asking === k ? "Close" : "Ask"}</button>}
                    </div>
                    {i.ask && asking === k && (
                      <div className="ask-box">
                        <div className="ask-to">To: <b>{i.ask.to}</b></div>
                        <p>{i.ask.text}</p>
                        <button className="btn small" onClick={() => { navigator.clipboard?.writeText(i.ask!.text); setCopied(true); }}>{copied ? "Copied ✓" : "Copy message"}</button>
                        <small>When the answer comes back, add it under “Built from” below and rebuild.</small>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {found.length > 0 && (
            <div className="also">
              <h3 className="h">Also in your files <small>beyond electricity and gas · {found.filter((c) => c.counted_t).length ? `${found.filter((c) => c.counted_t).length} counted, the rest to look into` : "not counted in the figures"}</small></h3>
              <div className="hint-row">Each item keeps its source and a suggested owner. Draft a message to them, or dismiss it.</div>
              <div className="found-list">
                {found.map((c) => <FoundCard key={c.id} c={c} onSource={() => setOpen({ source: c.source, title: c.title })} onTriage={(st) => triage(c, st)} />)}
              </div>
            </div>
          )}
          <div className="filesrow">
            <span className="fr-label">Built from</span>
            {Object.entries(draftFiles).map(([f, text]) => (
              <span className={`file-chip ${report.files[f] === undefined ? "new" : ""}`} key={f}>
                <button className="file" title="Open this file" onClick={() => setOpen({ source: { file: f, raw: text }, title: "The file exactly as uploaded" })}>{f}</button>
                <button className="x" aria-label={`Remove ${f}`} title="Remove this file" disabled={busy} onClick={() => { const x = { ...draftFiles }; delete x[f]; setDraftFiles(x); }}>×</button>
              </span>
            ))}
            {Object.keys(report.files).filter((f) => !(f in draftFiles)).map((f) => <span key={f} className="file-chip gone"><s>{f}</s></span>)}
            <button className="btn small" disabled={busy} onClick={() => addInput.current?.click()}>+ Add files</button>
            <input ref={addInput} type="file" multiple accept={ACCEPT} hidden onChange={async (e) => {
              const list = Array.from(e.target.files || []); e.target.value = "";
              const r = await readUploads(list, setReading);
              setDraftFiles((d) => ({ ...d, ...r.files })); setReadNotes(r.notes);
            }} />
          </div>
          {reading && <div className="hint reading"><span className="spin" />{reading}</div>}
          {readNotes.length > 0 && <ul className="read-notes">{readNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {filesChanged && (
            <div className="rebuild">
              <span>{Object.keys(draftFiles).length ? "Files changed. Rebuild the report from these files? Your decisions and settings are kept." : "Add at least one file to rebuild the report."}</span>
              <button className="btn small" disabled={busy} onClick={() => { setDraftFiles(report.files); setRebuildError(""); }}>Undo</button>
              <button className="btn small primary" disabled={busy || !!reading || !Object.keys(draftFiles).length} onClick={rebuild}>{busy ? "Rebuilding…" : "Rebuild report"}</button>
            </div>
          )}
          {rebuildError && <div className="alert">{rebuildError}</div>}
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
          <button role="tab" aria-selected={doc === "disclosure"} className={doc === "disclosure" ? "on" : ""} onClick={() => setDoc("disclosure")}>Disclosure draft <small>with SECR, UK SRS, CSRD, CDP, TCFD</small></button>
        </div>
      )}
      {view === "report" && doc === "disclosure" && result.frameworks && (
        <FrameworksView fw={result.frameworks} openRef={openRef} refLabel={refLabel} onFix={setFixing} onAnswer={answer} who={who} setWho={setWho} />
      )}
      {view === "report" && doc === "disclosure" && (
        <DisclosureView d={result.disclosure} ev={ev} open={setOpen} actions={result.scenario.actions} p={p} total={result.baseline.total_t} onFix={setFixing} />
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
                <Fragment key={a.id}>
                <tr className={`act-row ${a.type === "tariff" ? "paper-row" : ""} ${openAct === a.id ? "open" : ""}`} onClick={() => setOpenAct(openAct === a.id ? null : a.id)}
                  aria-expanded={openAct === a.id} tabIndex={0} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpenAct(openAct === a.id ? null : a.id))}>
                  <td><span className="chev">›</span>{a.name}</td><td>{a.site}</td><td className="r">{gbp(a.capex)}</td>
                  <td className={`r ${a.annual_saving < 0 ? "cost" : ""}`}>{a.annual_saving < 0 ? `Costs ${gbp(-a.annual_saving)}` : gbp(a.annual_saving)}</td>
                  <td className="r">{a.payback_years ? `${a.payback_years} yrs` : "—"}</td>
                  <td className="r">{a.type === "tariff"
                    ? <span className="cut paper" title="Lowers reported (market-based) emissions only">−{num(a.tonnes)} t <small>on paper</small></span>
                    : <span className="cut real">−{num(a.tonnes)} t</span>}</td>
                </tr>
                <tr className={`act-more ${openAct === a.id ? "open" : ""}`}><td colSpan={6}>
                  <ActionBrief a={a} total={result.baseline.total_t} horizon={assume.horizon_years} />
                </td></tr>
                </Fragment>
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
      {fixing && <FixPanel id={fixing} result={result} memory={memory} busy={busy} who={who} setWho={setWho}
        onDecide={decide} onGo={setFixing} onClose={() => setFixing(null)} />}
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
const modelName = (id: string) => {
  const [, ver, rest] = id.match(/^gpt-([\d.o]+)-?(.*)$/i) || [];
  if (!ver) return id;
  return [`GPT-${ver}`, ...rest.split("-").filter(Boolean).map((w) => (/^(mini|nano)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)))].join(" ");
};

// One action, spelled out for a board: what to do, who does it, and what it achieves.
function ActionBrief({ a, total, horizon }: { a: Action; total: number; horizon: number }) {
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

function AiBadge({ result }: { result: Result }) {
  const used = result.trace.some((t) => t.mode === "ai");
  if (used && result.model) {
    return (
      <span className="ai-badge" title={`AI steps: ${result.trace.filter((t) => t.mode === "ai").map((t) => STEP_NAMES[t.node]).join(", ")}. Every number it wrote was checked against the data.`}>
        <span className="ai-orb" aria-hidden><i /><b /><b /><b /></span>
        <span className="ai-text">Analysed by <strong>{modelName(result.model)}</strong></span>
      </span>
    );
  }
  return result.ai
    ? <span className="chip rules offline" title="The AI didn’t answer this time, so the rules did the work. Numbers are the same either way."><i className="off-dot" />AI unavailable · rules used</span>
    : <span className="chip rules offline" title="No AI key is set. Everything still works on rules; numbers are the same either way."><i className="off-dot" />AI offline</span>;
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

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function FixPanel({ id, result, memory, busy, who, setWho, onDecide, onGo, onClose }: {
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

function FixReadings({ issues, busy, onDecide }: { issues: Issue[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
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

function FixMarket({ sites, memory, busy, onDecide }: { sites: string[]; memory: Feedback[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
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

function FixScope3({ memory, busy, onDecide }: { memory: Feedback[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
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

function FixTarget({ period, memory, busy, onDecide }: { period: string; memory: Feedback[]; busy: boolean; onDecide: (f: Feedback[]) => void }) {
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

function DisclosureView({ d, ev, open, actions, p, total, onFix }: {
  d: Disclosure; ev: Record<string, Evidence>; open: (o: any) => void; actions: Action[]; p: any; total: number; onFix: (id: Need["id"]) => void;
}) {
  const done = d.needs.filter((n) => n.done).length;
  const first = d.needs.find((n) => !n.done);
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

      <div className={`needs no-print ${d.ready ? "ready" : ""}`}>
        <div className="needs-head">
          <b>{d.ready ? "✓ Ready to publish" : "Before publishing"}</b>
          <span className="needs-count">{done} of {d.needs.length} done</span>
          <span className="grow" />
          {first && <button className="btn primary small" onClick={() => onFix(first.id)}>{done ? "Continue" : "Start"} →</button>}
        </div>
        <div className="needs-bar"><i style={{ width: `${(done / d.needs.length) * 100}%` }} /></div>
        <ul>
          {d.needs.map((n) => (
            <li key={n.id} className={n.done ? "done" : ""}>
              <span className="tick">{n.done ? "✓" : ""}</span>
              <span className="nt">{n.title}</span>
              <button className="link" onClick={() => onFix(n.id)}>{n.done ? "Change" : `${n.action} →`}</button>
            </li>
          ))}
        </ul>
      </div>

      {d.sections.map((sec) => (
        <div key={sec.id} className="dsec">
          <h4>{sec.title}</h4>
          {sec.text && <p>{sec.text}</p>}
          {sec.id === "target" && d.target && (() => {
            const need = total * d.target.cut, share = need ? p.tonnes / need : 0;
            return <p className="progress-note">This plan cuts {num(p.tonnes)} t of the {num(need)} t needed: <b>{Math.round(share * 100)}% of the way</b> to the target.</p>;
          })()}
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

/* ───────────────────────── Ask and Also found ───────────────────────── */

// Suggested questions come from this report: its own sites, actions, estimates and items. Rules, so they're instant.
function suggestions(res: Result): string[] {
  const tot = (n: string) => { const b = res.baseline.sites?.[n]; return b ? (b.electricity?.t || 0) + (b.gas?.t || 0) : 0; };
  const names = res.sites.map((s) => s.name);
  const biggest = names.length > 1 ? names.reduce((a, b) => (tot(b) > tot(a) ? b : a)) : null;
  const acts = res.scenario.actions.filter((a) => a.selected && a.type !== "tariff");
  const top = acts.length ? acts.reduce((a, b) => (b.npv > a.npv ? b : a)) : null;
  const est = res.issues.find((i) => i.key && !i.resolved && ["estimated", "filled"].includes(i.level));
  const item = (res.found || []).find((c) => c.status !== "dismiss");
  const qs = [
    biggest && `Why does ${biggest} emit the most?`,
    res.frameworks && "What’s still missing for UK SRS, and who can provide it?",
    est?.key && (est.key.month ? `How sure are we about ${est.key.site}’s ${MONTH_LONG[est.key.month - 1]} ${est.key.fuel}?` : `How sure are we about ${est.key.site}’s ${est.key.fuel} estimate?`),
    item && `What should we do about ${item.category.toLowerCase()} ${item.sites.length === 1 ? `at ${item.sites[0]}` : "across our sites"}?`,
    top && `Is ${top.name} at ${top.site} worth ${gbp(top.capex)}?`,
    !res.disclosure?.ready && "What do we still need before we can publish?",
    "Where should we start, and why?",
  ].filter(Boolean) as string[];
  return qs.slice(0, 4);
}

function AskBox({ report, memory, openRef, refLabel }: { report: Report; memory: Feedback[]; openRef: (r: string) => void; refLabel: (r: string) => string }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<(Answer & { q: string }) | null>(null);
  const [err, setErr] = useState("");
  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    setQ(question); setBusy(true); setErr("");
    try {
      const r: Answer = await post("/api/ask", { question, result: report.result, files: Object.keys(report.files), decisions: memory });
      setA({ ...r, q: question });
    } catch (e: any) { setErr(e.message || String(e)); }
    finally { setBusy(false); }
  };
  return (
    <section className="askbox no-print">
      <form className="ask-in" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <span className="ask-icon" aria-hidden>?</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask anything about this report: answers come only from its data, with sources" aria-label="Ask a question about this report" />
        <button className="btn small primary" disabled={busy || !q.trim()}>{busy ? "Thinking…" : "Ask"}</button>
      </form>
      {!a && !busy && <div className="ask-sugg">{suggestions(report.result).map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>}
      {busy && <div className="hint reading"><span className="spin" />Reading the report…</div>}
      {err && <div className="alert">{err}</div>}
      {a && !busy && (
        <div className="ask-ans">
          <div className="aa-q"><b>{a.q}</b><button className="link" onClick={() => { setA(null); setQ(""); }}>Clear</button></div>
          {a.answer.length > 0 && <p>{a.answer.map((s, i) => (
            <span key={i}>{s.text}{s.refs.map((r) => {
              const n = a.answer.slice(0, i).reduce((t, x) => t + x.refs.length, 0) + s.refs.indexOf(r) + 1;
              return <button key={r} className="cite" title={refLabel(r)} onClick={() => openRef(r)}>{n}</button>;
            })} </span>))}</p>}
          {a.gaps && <div className="aa-gap"><b>Not in the data:</b> {a.gaps}</div>}
          <small className="aa-mode">{a.mode === "ai" ? "AI answer, checked: every sentence cites the report, and any figure not in the data is removed." : "Rules answer (AI off)."}
            {a.dropped > 0 && ` ${a.dropped} sentence${a.dropped > 1 ? "s were" : " was"} removed because ${a.dropped > 1 ? "they" : "it"} used a figure or source not in the report.`}</small>
        </div>
      )}
    </section>
  );
}

function FoundCard({ c, onSource, onTriage }: { c: Found; onSource: () => void; onTriage: (s: "track" | "dismiss" | null) => void }) {
  const [draft, setDraft] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className={`found ${c.status || ""}`}>
      <div className="fd-main">
        <div className="fd-tags"><span className={`tag cat-${c.category.split(" ")[0].toLowerCase()}`}>{c.category}</span><span className="tag scope">{c.scope}</span>
          {c.sites.map((s) => <span key={s} className="tag site">{s}</span>)}{c.mode === "ai" && <span className="tag ai">AI · quote checked</span>}</div>
        <b className="fd-title">{c.title}</b>
        <p>{c.detail}</p>
        <small className="fd-why">{c.why}</small>
        {c.next_step && <div className="fd-next"><b>Next step</b> {c.next_step}</div>}
        {draft && c.draft && (
          <div className="ask-box">
            <div className="ask-to">To: <b>{c.draft.to}</b></div>
            <p>{c.draft.text}</p>
            <button className="btn small" onClick={() => { navigator.clipboard?.writeText(c.draft!.text); setCopied(true); }}>{copied ? "Copied ✓" : "Copy message"}</button>
          </div>
        )}
      </div>
      <div className="fd-side">
        <span>For: <b>{c.owner}</b></span>
        <button className="link" onClick={onSource}>From: {c.source.file}{c.source.row ? ` · row ${c.source.row}` : ""}</button>
        {c.draft && <button className="btn small primary" onClick={() => setDraft(!draft)}>{draft ? "Hide message" : "Draft message"}</button>}
        {c.status === "dismiss" ? (
          <span className="fd-status">Dismissed{c.by ? ` · ${c.by}` : ""} <button className="link" onClick={() => onTriage(null)}>Undo</button></span>
        ) : (
          <span className="fd-btns"><button className="btn small" onClick={() => onTriage("dismiss")}>Dismiss</button></span>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── Frameworks ───────────────────────── */

const FW_ICON: Record<string, string> = { covered: "✓", partial: "◐", missing: "○" };
const FW_WORD: Record<string, string> = { covered: "Covered", partial: "Partly", missing: "Missing" };

function FrameworksView({ fw, openRef, refLabel, onFix, onAnswer, who, setWho }: {
  fw: Frameworks; openRef: (r: string) => void; refLabel: (r: string) => string; onFix: (id: Need["id"]) => void;
  onAnswer: (r: FwReq, text: string) => Promise<void>; who: string; setWho: (v: string) => void;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const f = fw.frameworks.find((x) => x.id === sel);
  const key = sel === "tcfd" ? "uksrs" : sel || "";
  const rows = fw.requirements.filter((r) => r.asks[key]);
  return (
    <section className="card fw no-print">
      <div className="eyebrow">Frameworks · what this draft already answers</div>
      <p className="fw-note">{sel ? "" : "Click a framework to see each requirement. "}A map, not a compliance check: the climate requirements of each framework, at headline level, matched to this report’s data.</p>
      <div className="fw-cards" role="tablist">
        {fw.frameworks.map((x) => {
          const s = fw.summary[x.id];
          return (
            <button key={x.id} role="tab" aria-selected={sel === x.id} className={`fw-card ${sel === x.id ? "on" : ""}`} onClick={() => setSel(sel === x.id ? null : x.id)}>
              <b>{x.name}</b>
              <span className="fw-bar"><i className="covered" style={{ flex: s.covered }} /><i className="partial" style={{ flex: s.partial }} /><i className="missing" style={{ flex: s.missing }} /></span>
              <small>{s.covered} covered · {s.partial} partly · {s.missing} missing</small>
            </button>
          );
        })}
      </div>
      {f && <>
      <div className="fw-head">
        <div><b>{f.full}</b><p>{f.status}</p></div>
        <a href={f.url} target="_blank" rel="noreferrer">{f.source} ↗</a>
      </div>
      <table className="fw-table">
        <thead><tr><th>Requirement</th><th>{sel === "tcfd" ? "TCFD pillar" : `Where ${f.name} asks`}</th><th>In this report</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.id}>
              <tr className={`fw-row ${r.status}`}>
                <td><span className={`fw-st ${r.status}`} title={FW_WORD[r.status]}>{FW_ICON[r.status]}</span><b>{r.title}</b><small>{r.what}</small></td>
                <td className="fw-ref">{sel === "tcfd" ? r.pillar : r.asks[key]}</td>
                <td><span className={`fw-word ${r.status}`}>{FW_WORD[r.status]}</span>
                  {r.basis === "document" && <span className="tag basis">From your documents</span>}
                  {r.basis === "stated" && <span className="tag basis stated" title="Typed in by the team, not evidenced by a file">Stated by the team</span>} {r.detail}
                  {r.refs.map((x, i) => <button key={x} className="cite" title={refLabel(x)} onClick={() => openRef(x)}>{i + 1}</button>)}</td>
                <td className="fw-act">
                  {r.fix && <button className="btn small primary" onClick={() => onFix(r.fix!)}>Fix in app</button>}
                  {r.ask && r.status !== "covered" && <button className="btn small" onClick={() => { setAsking(asking === r.id ? null : r.id); setCopied(false); }}>{asking === r.id ? "Close" : "Ask"}</button>}
                  {(r.status !== "covered" || r.basis === "stated") && <button className="btn small" onClick={() => { setAnswering(answering === r.id ? null : r.id); setDraft(r.answer || ""); }}>{answering === r.id ? "Close" : r.answer ? "Edit answer" : "Answer"}</button>}
                </td>
              </tr>
              {answering === r.id && (
                <tr className="fw-askrow"><td colSpan={4}>
                  <div className="answer-box">
                    <label>Your answer for <b>{r.title}</b> <small>{r.what} It’s recorded with your name and the date, and shown as stated by the team.</small>
                      <textarea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. The Audit and Risk Committee reviews climate risk twice a year; the Finance Director owns the programme." /></label>
                    <div className="row">
                      <input className="who" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Your name" aria-label="Your name" />
                      {r.answer && <button className="btn small" disabled={saving} onClick={async () => { setSaving(true); await onAnswer(r, ""); setSaving(false); setAnswering(null); }}>Remove answer</button>}
                      <button className="btn small primary" disabled={saving || !draft.trim()} onClick={async () => { setSaving(true); await onAnswer(r, draft); setSaving(false); setAnswering(null); }}>{saving ? "Saving…" : "Save answer"}</button>
                    </div>
                  </div>
                </td></tr>
              )}
              {asking === r.id && r.ask && (
                <tr className="fw-askrow"><td colSpan={4}>
                  <div className="ask-box">
                    <div className="ask-to">To: <b>{r.ask.to}</b></div>
                    <p>{r.ask.text}</p>
                    <button className="btn small" onClick={() => { navigator.clipboard?.writeText(r.ask!.text); setCopied(true); }}>{copied ? "Copied ✓" : "Copy message"}</button>
                  </div>
                </td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      </>}
    </section>
  );
}
