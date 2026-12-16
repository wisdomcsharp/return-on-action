"use client";

/** Ask: questions answered only from the report, with suggested questions drawn from it. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { post } from "../lib/api";
import { gbp, MONTH_LONG } from "../lib/format";
import type { Answer, Feedback, Report, Result } from "../lib/types";

export function suggestions(res: Result): string[] {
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

export function AskBox({ report, memory, openRef, refLabel }: { report: Report; memory: Feedback[]; openRef: (r: string) => void; refLabel: (r: string) => string }) {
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
  // Citation numbers run through the whole answer, points and steps alike.
  const cites = (i: number) => a!.answer[i].refs.map((r, k) => {
    const n = a!.answer.slice(0, i).reduce((t, x) => t + x.refs.length, 0) + k + 1;
    return <button key={r} className="cite" title={refLabel(r)} onClick={() => openRef(r)}>{n}</button>;
  });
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
          {a.answer.some((s) => s.kind !== "step") && <p>{a.answer.map((s, i) => s.kind === "step" ? null : (
            <span key={i}>{s.text}{cites(i)} </span>))}</p>}
          {a.answer.some((s) => s.kind === "step") && (
            <div className="aa-steps">
              <h4>What to do</h4>
              <ul>{a.answer.map((s, i) => s.kind !== "step" ? null : (
                <li key={i}>{s.owner && <b className="aa-owner">{s.owner}</b>}<span>{s.text}{cites(i)}</span></li>))}</ul>
            </div>
          )}
          {a.gaps && <div className="aa-gap"><b>Not in the data:</b> {a.gaps}</div>}
          <small className="aa-mode">{a.mode === "ai" ? "AI answer, checked: every sentence cites the report, and any figure not in the data is removed." : "Rules answer (AI off)."}
            {a.dropped > 0 && ` ${a.dropped} sentence${a.dropped > 1 ? "s were" : " was"} removed because ${a.dropped > 1 ? "they" : "it"} used a figure or source not in the report.`}</small>
        </div>
      )}
    </section>
  );
}
