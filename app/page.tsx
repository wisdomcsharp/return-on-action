"use client";

/** Return on Action: the reports list, creating a report, and one report. Routes are hash-based: #/, #/new, #/r/<id>. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { go, parseRoute, post } from "../lib/api";
import { COMPANIES_KEY, COMPANY_KEY, MEMORY_KEY, REPORTS_KEY, VERSION } from "../lib/format";
import type { Company, CompanyModel, Feedback, Meta, Report, Result, Route } from "../lib/types";
import { slim } from "../lib/model";
import { newId, normalise, SAMPLE, SAMPLE_REPORT_NAME, type Memory } from "../lib/companies";
import { CompanySwitcher } from "../components/CompanySwitcher";
import { Create } from "../components/Create";
import { ReportView } from "../components/ReportView";
import { List, Loading } from "../components/ReportsList";

export default function App() {
  const [all, setReports] = useState<Report[] | null>(null);
  const [memAll, setMemAll] = useState<Memory>({});
  const [companies, setCompanies] = useState<Company[]>([SAMPLE]);
  const [companyId, setCompanyId] = useState<string>(SAMPLE.id);
  const [route, setRoute] = useState<Route>({ page: "list" });
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [shared, setShared] = useState(false);
  const [model, setModel] = useState<CompanyModel | null>(null);
  const [waiting, setWaiting] = useState("Preparing the sample report… about 30 seconds the first time.");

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
    let mem: Feedback[] | Memory = [];
    try { mem = JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]"); } catch { /* start empty */ }
    let saved: Report[] = [];
    try { saved = JSON.parse(localStorage.getItem(REPORTS_KEY) || "[]"); } catch { /* start empty */ }
    let cos: Company[] | null = null;
    try { cos = JSON.parse(localStorage.getItem(COMPANIES_KEY) || "null"); } catch { /* start with the sample */ }
    try {
      const st = await fetch("/api/store").then((r) => r.json());
      if (st.enabled) {
        remote.current = true; setShared(true);
        synced.current = Object.fromEntries((st.reports as Report[]).map((r) => [r.id, JSON.stringify(r)]));
        // The team's copy wins. A first visit to an empty team database brings this browser's reports and decisions along.
        if (st.reports.length) saved = st.reports;
        if (st.memory) mem = st.memory;
        if (st.companies) cos = st.companies;
        if (!st.reports.length && saved.length) sync(saved);
      }
    } catch { /* no team storage: this browser only */ }
    const n = normalise(cos, saved, mem);
    saved = n.reports;
    setCompanies(n.companies); keepCompanies(n.companies);
    setMemAll(n.memory); keepMemory(n.memory);
    if (n.changed) sync(saved);
    const last = localStorage.getItem(COMPANY_KEY);
    if (last && n.companies.some((c) => c.id === last)) setCompanyId(last);
    const mem0 = n.memory[SAMPLE.id] || [];
    if (saved.length && saved.every((r) => r.v === VERSION)) {
      setReports(saved);
      try { localStorage.setItem(REPORTS_KEY, JSON.stringify(saved)); } catch { /* full: still in memory */ }
    }
    else if (saved.length) {
      // Older reports: re-run the agent on their own files with today's defaults and wording; names and dates stay.
      const old = saved.filter((r) => r.v !== VERSION).length;
      setWaiting(`Updating ${old === 1 ? "your report" : `${old} reports`} to the latest version… about 30 seconds, once.`);
      Promise.all(saved.map(async (r) => {
        if (r.v === VERSION) return r;
        // The built-in sample takes today's sample files, so it always shows what the agent can do now.
        const files = r.id === "sample" ? (await (await fetch("/api/sample")).json()).files : r.files;
        const result: Result = await post("/api/analyse", { files, feedback: n.memory[r.company!] || [] });
        return { ...r, v: VERSION, files, result, assume: result.assumptions, pins: { include: [], exclude: [] } };
      })).then(save).catch((e) => { setReports(saved); setError(`Couldn’t refresh older reports: ${e.message || e}`); });
    }
    else {
      // First visit: a finished sample report is already there, so there is something to click straight away.
      fetch("/api/sample").then((r) => r.json()).then(async ({ files }) => {
        const result: Result = await post("/api/analyse", { files, feedback: mem0 });
        save([{ v: VERSION, id: "sample", company: SAMPLE.id, name: SAMPLE_REPORT_NAME, created: new Date().toISOString(), files, result, assume: result.assumptions, pins: { include: [], exclude: [] } }]);
      }).catch((e) => setError(`Couldn’t reach the agent: ${e.message || e}. Is it running? (npm run dev)`));
    }
    })();
    return () => window.removeEventListener("hashchange", onHash);
  }, [save, sync]);

  const route0 = route.page === "report" ? all?.find((r) => r.id === route.id) : undefined;
  // Opening a report's link switches to its company.
  useEffect(() => { if (route0?.company && route0.company !== companyId) setCompanyId(route0.company); }, [route0?.company, companyId]);
  useEffect(() => { try { localStorage.setItem(COMPANY_KEY, companyId); } catch { /* not remembered */ } }, [companyId]);

  const company = companies.find((c) => c.id === companyId) || companies[0];
  const reports = useMemo(() => all?.filter((r) => r.company === company.id) ?? null, [all, company.id]);
  const memory = useMemo(() => memAll[company.id] || [], [memAll, company.id]);
  const counts = useMemo(() => (all || []).reduce<Record<string, number>>((m, r) => ({ ...m, [r.company!]: (m[r.company!] || 0) + 1 }), {}), [all]);

  // The company model: rebuilt from this company's reports and decisions whenever either changes (no AI, a few milliseconds).
  useEffect(() => {
    setModel(null);
    if (!reports?.length) return;
    const t = setTimeout(() => { post("/api/model", { reports: reports.map(slim), memory }).then(setModel).catch(() => { /* the model is extra: reports still work */ }); }, 400);
    return () => clearTimeout(t);
  }, [reports, memory]);
  const known = model?.known || [];

  function keepMemory(next: Memory) {
    try { localStorage.setItem(MEMORY_KEY, JSON.stringify(next)); } catch { /* full: still in memory */ }
    if (remote.current) fetch("/api/store/memory", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) }).catch(() => { /* retried on the next decision */ });
  }
  function keepCompanies(next: Company[]) {
    try { localStorage.setItem(COMPANIES_KEY, JSON.stringify(next)); } catch { /* full: still in memory */ }
    if (remote.current) fetch("/api/store/companies", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) }).catch(() => { /* retried on the next change */ });
  }
  const remember = (next: Feedback[]) => {
    const m = { ...memAll, [company.id]: next };
    setMemAll(m); keepMemory(m);
  };
  const setCos = (next: Company[]) => { setCompanies(next); keepCompanies(next); };
  const addCompany = (name: string) => {
    const c: Company = { id: newId(), name, created: new Date().toISOString() };
    setCos([...companies, c]); setCompanyId(c.id); go("#/");
  };
  const switchTo = (id: string) => { setCompanyId(id); if (route.page !== "new") go("#/"); };
  const renameCompany = (name: string) => setCos(companies.map((c) => (c.id === company.id ? { ...c, name } : c)));
  const deleteCompany = () => {
    if (company.sample) return;
    save((all || []).filter((r) => r.company !== company.id));
    const m = { ...memAll }; delete m[company.id]; setMemAll(m); keepMemory(m);
    setCos(companies.filter((c) => c.id !== company.id)); setCompanyId(SAMPLE.id); go("#/");
  };
  const update = (r: Report) => setReports((prev) => {
    const next = (prev || []).map((x) => (x.id === r.id ? r : x));
    try { localStorage.setItem(REPORTS_KEY, JSON.stringify(next)); } catch { /* storage full: keep in memory */ }
    sync(next);
    return next;
  });

  const create = async (name: string, files: Record<string, string>) => {
    const result: Result = await post("/api/analyse", { files, feedback: memory, known });
    const r: Report = { v: VERSION, id: newId(), company: company.id, name, created: new Date().toISOString(), files, result, assume: result.assumptions, pins: { include: [], exclude: [] } };
    save([r, ...(all || [])]);
    go(`#/r/${r.id}`);
  };

  const current = route0;

  return (
    <>
      <header className="top">
        <button className="brand" onClick={() => go("#/")} aria-label="Return on Action: home"><b>Return on Action</b><i>R</i><span>.</span></button>
        <span className="crumb">/</span>
        <CompanySwitcher companies={companies} current={company} counts={counts} onSwitch={switchTo} onCreate={addCompany} />
        {current && <><span className="crumb">/</span><span className="crumb-name">{current.name}</span></>}
        <div className="grow" />
        {current
          ? <button className="btn primary" onClick={() => window.dispatchEvent(new Event("roa:pdf"))}>Download report</button>
          : route.page === "list" && <button className="btn primary" onClick={() => go("#/new")}>+ Create report</button>}
      </header>

      {error && <div className="wrap"><div className="alert">{error}</div></div>}
      {route.page === "new" && <Create company={company.name} onCreate={create} onCancel={() => go("#/")} />}
      {route.page === "report" && current && <ReportView key={current.id} report={current} meta={meta} memory={memory} remember={remember} onChange={update} known={known} />}
      {route.page === "report" && all && !current && <div className="wrap"><div className="alert">That report isn’t on this device. <button className="link" onClick={() => go("#/")}>See all reports</button></div></div>}
      {route.page === "list" && (reports ? <List company={company} reports={reports} decisions={memory.length} shared={shared} model={model}
        onDelete={(id) => save((all || []).filter((r) => r.id !== id))} onRename={renameCompany} onDeleteCompany={deleteCompany} /> : !error && <Loading text={waiting} />)}
    </>
  );
}
