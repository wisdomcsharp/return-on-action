"use client";

/** Review and sign-off: Draft → In review → Approved, with who, which role, when and why, and the figures each version locked. */
import { useState } from "react";
import { day, num } from "../lib/format";
import type { Report, SignEvent, SignOff as SignOffT } from "../lib/types";

const LABEL: Record<string, string> = { total: "Scope 1 + 2", scope1: "Scope 1", scope2: "Scope 2", scope3: "Scope 3 (from files)", capex: "Investment", npv: "Net value", cut: "Real cut" };
const UNIT: Record<string, string> = { total: "t", scope1: "t", scope2: "t", scope3: "t", capex: "£", npv: "£", cut: "t" };
const fmt = (k: string, v: number) => (UNIT[k] === "£" ? `£${num(v)}` : `${num(v, 1)} t`);

/** The figures a sign-off vouches for, and a fingerprint that also covers the files and the method. */
export function figures(r: Report): { figures: Record<string, number>; hash: string } {
  const ev = r.result.evidence, p = r.result.scenario.portfolio;
  const f: Record<string, number> = {
    total: ev["t:total"]?.value ?? r.result.baseline.total_t, scope1: ev["t:scope1"]?.value ?? 0, scope2: ev["t:scope2"]?.value ?? 0,
    scope3: ev["t:scope3"]?.value ?? 0, capex: p.capex, npv: p.npv, cut: p.tonnes,
  };
  for (const k in f) f[k] = Math.round(f[k] * 10) / 10;
  const basis = JSON.stringify([f, Object.keys(r.files).sort().map((n) => [n, r.files[n].length]), r.result.trace.map((t) => t.summary)]);
  let h = 0;
  for (let i = 0; i < basis.length; i++) h = (Math.imul(31, h) + basis.charCodeAt(i)) | 0;
  return { figures: f, hash: (h >>> 0).toString(16) };
}

export function SignOffBar({ report, who, setWho, onChange }: { report: Report; who: string; setWho: (v: string) => void; onChange: (s: SignOffT) => void }) {
  const s: SignOffT = report.signoff || { status: "draft", history: [] };
  const [acting, setActing] = useState<SignEvent["action"] | null>(null);
  const [note, setNote] = useState("");
  const [showAll, setShowAll] = useState(false);
  const now = figures(report);
  const last = [...s.history].reverse();
  const approved = last.find((h) => h.action === "approve");
  const submitted = last.find((h) => h.action === "submit");
  const changed = s.status === "approved" && approved && approved.hash !== now.hash;
  const inReviewChanged = s.status === "review" && submitted && submitted.hash !== now.hash;
  const version = s.history.filter((h) => h.action === "submit").length;
  const role = { submit: "Preparer", approve: "Approver", return: "Approver", reopen: "Preparer" } as const;
  const sameAsPreparer = !!(acting === "approve" && submitted && who.trim() && submitted.by.trim().toLowerCase() === who.trim().toLowerCase());

  const act = (action: SignEvent["action"]) => {
    const e: SignEvent = { action, by: who.trim(), role: role[action], at: new Date().toISOString(), note: note.trim() || undefined,
      label: { submit: `Submitted for review (version ${version + 1})`, approve: `Approved (version ${version})`, return: "Returned for changes", reopen: "Reopened for changes" }[action],
      version: action === "submit" ? version + 1 : version, ...now };
    onChange({ status: action === "submit" ? "review" : action === "approve" ? "approved" : "draft", history: [...s.history, e] });
    setActing(null); setNote("");
  };
  const diff = (base?: SignEvent) => base ? Object.keys(now.figures).filter((k) => base.figures[k] !== now.figures[k]) : [];

  return (
    <section className={`card report signoff ${s.status}${changed ? " changed" : ""}`}>
      <div className="so-head">
        <div className="so-steps" aria-label="Sign-off status">
          {(["draft", "review", "approved"] as const).map((k, i) => (
            <span key={k} className={`so-step ${s.status === k ? "on" : ""} ${["draft", "review", "approved"].indexOf(s.status) > i ? "done" : ""}`}>
              {i + 1}. {k === "draft" ? "Draft" : k === "review" ? "In review" : "Approved"}</span>
          ))}
        </div>
        <span className="grow" />
        <span className="no-print so-buttons">
          {s.status === "draft" && <button className="btn small primary" onClick={() => setActing("submit")}>Submit for review</button>}
          {s.status === "review" && <><button className="btn small primary" onClick={() => setActing("approve")}>Approve</button><button className="btn small" onClick={() => setActing("return")}>Return</button></>}
          {s.status === "approved" && <button className="btn small" onClick={() => setActing("reopen")}>Reopen</button>}
        </span>
      </div>
      <p className="so-line">
        {s.status === "draft" && (s.history.length ? `${last[0].label} by ${last[0].by}, ${day(last[0].at)}${last[0].note ? `: “${last[0].note}”` : ""}.` : "Not reviewed yet. The preparer submits it; someone else approves it.")}
        {s.status === "review" && submitted && `Version ${submitted.version}, submitted by ${submitted.by} (${submitted.role}) on ${day(submitted.at)}. Waiting for an approver.`}
        {s.status === "approved" && approved && `Version ${approved.version}, approved by ${approved.by} (${approved.role}) on ${day(approved.at)}${approved.note ? `: “${approved.note}”` : ""}.`}
      </p>
      {(changed || inReviewChanged) && (
        <div className="so-warn">
          <b>The figures changed after {changed ? "approval" : "submission"}.</b>{" "}
          {diff(changed ? approved : submitted).length === 0 ? "The files or method changed, though the headline figures are the same." : diff(changed ? approved : submitted).map((k) => `${LABEL[k]} ${fmt(k, (changed ? approved! : submitted!).figures[k])} → ${fmt(k, now.figures[k])}`).join("; ") + "."}{" "}
          {changed ? "Reopen and submit again so the change is reviewed." : "The approver should know before approving."}
        </div>
      )}
      {acting && (
        <form className="answer-box no-print" onSubmit={(e) => { e.preventDefault(); if (who.trim() && !sameAsPreparer && (acting !== "return" && acting !== "reopen" || note.trim())) act(acting); }}>
          <div className="row">
            <input className="who" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Your name" aria-label="Your name" />
            <span className="muted">as {role[acting]}</span>
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
            placeholder={acting === "approve" ? "Optional: anything the approval depends on" : acting === "submit" ? "Optional: what changed since the last version" : "Why (needed)"} />
          {sameAsPreparer && <small className="err">The approver must be someone other than the person who submitted it ({submitted!.by}).</small>}
          <div className="row">
            <button className="btn small primary" disabled={!who.trim() || sameAsPreparer || ((acting === "return" || acting === "reopen") && !note.trim())}>
              {{ submit: "Submit", approve: "Approve these figures", return: "Return for changes", reopen: "Reopen" }[acting]}</button>
            <button type="button" className="btn small" onClick={() => setActing(null)}>Cancel</button>
            <small>{acting === "approve" ? "Locks these figures as this version. Any later change to the data shows up here." : "Recorded with your name and the time."}</small>
          </div>
        </form>
      )}
      {s.history.length > 0 && (
        <div className="so-history">
          <button className="link no-print" onClick={() => setShowAll(!showAll)}>{showAll ? "Hide" : "Show"} the full trail ({s.history.length})</button>
          {(showAll ? last : []).map((h, i) => (
            <div key={i} className="so-ev">
              <span className="so-when">{day(h.at)} {new Date(h.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
              <span><b>{h.label}</b> by {h.by} ({h.role}){h.note ? `: “${h.note}”` : ""}
                <small>{Object.entries(h.figures).map(([k, v]) => `${LABEL[k]} ${fmt(k, v)}`).join(" · ")}</small></span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
