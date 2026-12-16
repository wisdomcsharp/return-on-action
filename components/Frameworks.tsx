"use client";

/** The framework map (SECR, UK SRS, CSRD, CDP, TCFD), with answers typed in by the team. */
import { Fragment, useState } from "react";
import { FW_ICON, FW_WORD } from "../lib/format";
import type { Frameworks, FwReq, Need } from "../lib/types";

export function FrameworksView({ fw, openRef, refLabel, onFix, onAnswer, who, setWho }: {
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
      <p className="fw-note">{sel ? "" : "Click a framework to see each requirement. "}A map, not a compliance check: the climate, supplier and workforce requirements of each framework, at headline level, matched to this report’s data.</p>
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
