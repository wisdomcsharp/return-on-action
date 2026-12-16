"use client";

/** Return on Action: the reports list, creating a report, and one report. Routes are hash-based: #/, #/new, #/r/<id>. */

import { useCallback, useEffect, useRef, useState } from "react";
import { go, parseRoute, post } from "../lib/api";
import { MEMORY_KEY, REPORTS_KEY, VERSION } from "../lib/format";
import type { Action, CompanyModel, Feedback, Meta, Report, Result, Route } from "../lib/types";
import { slim } from "../lib/model";
import { Create } from "../components/Create";
import { ReportView } from "../components/ReportView";
import { List, Loading } from "../components/ReportsList";

export default function App() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [memory, setMemory] = useState<Feedback[]>([]);
  const [route, setRoute] = useState<Route>({ page: "list" });
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [shared, setShared] = useState(false);
  const [model, setModel] = useState<CompanyModel | null>(null);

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

  // The company model: rebuilt from every report and decision whenever either changes (no AI, a few milliseconds).
  useEffect(() => {
    if (!reports?.length) return;
    const t = setTimeout(() => { post("/api/model", { reports: reports.map(slim), memory }).then(setModel).catch(() => { /* the model is extra: reports still work */ }); }, 400);
    return () => clearTimeout(t);
  }, [reports, memory]);
  const known = model?.known || [];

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
    const result: Result = await post("/api/analyse", { files, feedback: memory, known });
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
          ? <button className="btn primary" onClick={() => window.dispatchEvent(new Event("roa:pdf"))}>Download report</button>
          : route.page === "list" && <button className="btn primary" onClick={() => go("#/new")}>+ Create report</button>}
      </header>

      {error && <div className="wrap"><div className="alert">{error}</div></div>}
      {route.page === "new" && <Create onCreate={create} onCancel={() => go("#/")} />}
      {route.page === "report" && current && <ReportView key={current.id} report={current} meta={meta} memory={memory} remember={remember} onChange={update} known={known} />}
      {route.page === "report" && reports && !current && <div className="wrap"><div className="alert">That report isn’t on this device. <button className="link" onClick={() => go("#/")}>See all reports</button></div></div>}
      {route.page === "list" && (reports ? <List reports={reports} decisions={memory.length} shared={shared} model={model} onDelete={(id) => save(reports.filter((r) => r.id !== id))} /> : !error && <Loading />)}
    </>
  );
}
