"use client";

/** One report: the three steps (Your data, Best plan, Reports), Ask, and the evidence drawer. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from "react";
import { go, pick, post } from "../lib/api";
import { downloadPdf } from "../lib/pdf";
import { ELEC, GAS, gbp, gbpk, memLabel, NAME_KEY, num, sameSubject, SITE_COLOURS, STEP_NAMES } from "../lib/format";
import type { Action, Disclosure, Feed, Feedback, Found, Frameworks, FwReq, Meta, Need, Pins, Report, Result, Source, View } from "../lib/types";
import { AskBox } from "./Ask";
import { ACCEPT, readUploads } from "./Create";
import { DisclosureView } from "./Disclosure";
import { Decisions, FixPanel } from "./Fixes";
import { FoundCard } from "./Found";
import { FrameworksView } from "./Frameworks";
import { ConnectFeed, FeedList, pullFeed } from "./Feeds";
import { SignOffBar } from "./SignOff";
import { Suppliers, Workforce } from "./Wider";
import { ActionBrief, ActionRow, Assumptions } from "./Plan";
import { AiBadge, BeforeAfter, Drawer, Ev, Monthly, Stat, Step } from "./ui";

export function ReportView({ report, meta, memory, remember, onChange, known }: { report: Report; meta: Meta | null; memory: Feedback[]; remember: (m: Feedback[]) => void; onChange: (r: Report) => void; known: Record<string, any>[] }) {
  const [view, setView] = useState<View>("plan");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ ev?: string; source?: Source; title?: string } | null>(null);
  const [doc, setDoc] = useState<"board" | "disclosure">("board");
  const [openAct, setOpenAct] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  /** Downloads the Board case and the Disclosure draft as one PDF file. */
  async function exportPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    const was = { view, doc, openAct };
    const settle = () => new Promise((r) => setTimeout(r, 120));
    try {
      setOpenAct(null); setView("report"); setDoc("board"); await settle();
      const signoff = document.querySelector<HTMLElement>(".report.signoff")?.cloneNode(true) as HTMLElement | undefined;
      const board = document.querySelector<HTMLElement>(".report.board")?.cloneNode(true) as HTMLElement | undefined;
      setDoc("disclosure"); await settle();
      const disclosure = document.querySelector<HTMLElement>(".report.disclosure")?.cloneNode(true) as HTMLElement | undefined;
      setView(was.view); setDoc(was.doc); setOpenAct(was.openAct);
      const name = (report.name || "report").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase();
      if (signoff) { signoff.querySelectorAll(".so-history").forEach((n) => n.remove()); board?.prepend(signoff); }
      await downloadPdf([board, disclosure].filter(Boolean) as HTMLElement[], `${name}.pdf`);
    } catch (e) {
      console.error(e);
      alert("The PDF couldn't be made. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  }

  // The header's Download button asks for the PDF with this event.
  const exportRef = useRef(exportPdf);
  exportRef.current = exportPdf;
  useEffect(() => {
    const on = () => exportRef.current();
    window.addEventListener("roa:pdf", on);
    return () => window.removeEventListener("roa:pdf", on);
  }, []);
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
      const r: Result = await post("/api/analyse", { files: report.files, feedback: next, assumptions: pick(assume), known });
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
      const r: Result = await post("/api/analyse", { files: draftFiles, feedback: memory, assumptions: pick(assume), known });
      onChange({ ...latest.current, files: draftFiles, result: r, assume: r.assumptions, pins: { include: [], exclude: [] } });
      setReadNotes([]);
    } catch (e: any) { setRebuildError(e.message || String(e)); }
    finally { setBusy(false); }
  };

  // Live feeds: pull each one, use what it returns as its file, and rebuild with every decision kept.
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const feeds = report.feeds || [];
  const syncFeeds = async (list: Feed[] = latest.current.feeds || []) => {
    if (!list.length) return;
    setSyncing(true); setRebuildError("");
    const files = { ...latest.current.files };
    const done = await Promise.all(list.map(async (f) => {
      try { const d = await pullFeed(f); if (d.text.trim()) files[f.file] = d.text; return { ...f, at: d.at, rows: d.rows, error: undefined }; }
      catch (e: any) { return { ...f, error: e.message || String(e) }; }
    }));
    try {
      const r: Result = await post("/api/analyse", { files, feedback: memory, assumptions: pick(latest.current.assume), known });
      onChange({ ...latest.current, files, feeds: done, result: r, assume: r.assumptions });
      setDraftFiles(files);
    } catch (e: any) { onChange({ ...latest.current, feeds: done }); setRebuildError(e.message || String(e)); }
    finally { setSyncing(false); }
  };
  // Opening a report re-syncs feeds older than six hours, so the figures are current without anyone pressing a button.
  useEffect(() => {
    const stale = (report.feeds || []).some((f) => !f.at || Date.now() - new Date(f.at).getTime() > 6 * 3600 * 1000);
    if (stale) syncFeeds(report.feeds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report.id]);
  const addFeed = async (f: Feed) => {
    const d = await pullFeed(f);  // fails here, in the panel, if the link doesn't work
    const files = { ...latest.current.files, [f.file]: d.text };
    const nf = { ...f, at: d.at, rows: d.rows };
    const r: Result = await post("/api/analyse", { files, feedback: memory, assumptions: pick(latest.current.assume), known });
    onChange({ ...latest.current, files, feeds: [...(latest.current.feeds || []), nf], result: r, assume: r.assumptions });
    setDraftFiles(files);
  };
  const removeFeed = async (f: Feed) => {
    if (!confirm(`Disconnect “${f.name}”? Its data is removed from this report and the report is rebuilt.`)) return;
    const files = { ...latest.current.files }; delete files[f.file];
    setSyncing(true);
    try {
      const r: Result = await post("/api/analyse", { files, feedback: memory, assumptions: pick(latest.current.assume), known });
      onChange({ ...latest.current, files, feeds: (latest.current.feeds || []).filter((x) => x.id !== f.id), result: r, assume: r.assumptions });
      setDraftFiles(files);
    } catch (e: any) { setRebuildError(e.message || String(e)); }
    finally { setSyncing(false); }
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

  // A supplier's own emissions figure replaces the spend estimate: a decision like any other (who, when).
  const supplierFigure = (supplier: string, t: number | null) => teach([...memory.filter((m) => !(m.type === "supplier" && m.supplier === supplier)),
    ...(t == null ? [] : [{ type: "supplier" as const, supplier, t, label: supplier }])]);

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
          {syncing && <span className="chip rules">Syncing live data…</span>}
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
          {result.wider && <Suppliers w={result.wider} ev={ev} open={setOpen} busy={busy} onFigure={supplierFigure} />}
          {result.wider && <Workforce w={result.wider} ev={ev} open={setOpen} />}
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
          <FeedList feeds={feeds} busy={busy || syncing} onSync={() => syncFeeds()} onRemove={removeFeed} onConnect={() => setConnecting(true)} />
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

      {view === "report" && <SignOffBar report={report} who={who} setWho={setWho} onChange={(so) => onChange({ ...latest.current, signoff: so })} />}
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
        <section className="card report board">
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
            <button className="btn primary" disabled={pdfBusy} onClick={exportPdf}>{pdfBusy ? "Making PDF…" : "Download PDF"}</button>
            {result.ai && <button className="btn" disabled={busy} onClick={redraft}>Rewrite with AI</button>}
          </div>
        </section>
      )}

      <p className="foot">Emission factors DESNZ 2025 · Click any underlined number to see its source</p>
      {connecting && <ConnectFeed sites={result.sites.map((x: any) => ({ name: x.name, kwh: result.baseline.sites[x.name]?.electricity?.kwh || 0 }))} onAdd={addFeed} onClose={() => setConnecting(false)} />}
      {open && <Drawer open={open} ev={ev} onOpen={(id) => setOpen({ ev: id })} onClose={() => setOpen(null)} />}
      {fixing && <FixPanel id={fixing} result={result} memory={memory} busy={busy} who={who} setWho={setWho}
        onDecide={decide} onGo={setFixing} onClose={() => setFixing(null)} />}
      {showDecisions && <Decisions memory={memory} onForget={(i) => teach(memory.filter((_, j) => j !== i))} onClose={() => setShowDecisions(false)} />}
    </div>
  );
}
