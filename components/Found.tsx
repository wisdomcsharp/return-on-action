"use client";

/** Also found: an item beyond electricity and gas, with its source, owner and drafted message. */
import { useState } from "react";
import type { Found } from "../lib/types";

export function FoundCard({ c, onSource, onTriage }: { c: Found; onSource: () => void; onTriage: (s: "track" | "dismiss" | null) => void }) {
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
