"use client";

/** Small shared pieces: stats, steps, charts, clickable figures and the evidence drawer. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect } from "react";
import { ELEC, fmt, GAS, modelName, MONTHS, num, STEP_NAMES } from "../lib/format";
import type { Evidence, Result, Source } from "../lib/types";

export function AiBadge({ result }: { result: Result }) {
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

export function Stat({ big, small, accent }: { big: string; small: string; accent?: boolean }) {
  return <div className={`stat ${accent ? "accent" : ""}`}><b>{big}</b><span>{small}</span></div>;
}

export function Step({ id, n, title, sub, active, onClick }: { id: string; n: number; title: string; sub: string; active: boolean; onClick: () => void }) {
  return (
    <button data-view={id} className={`step ${active ? "on" : ""}`} onClick={onClick}>
      <span className="tick">✓</span>
      <span><b>{n}. {title}</b><small>{sub}</small></span>
    </button>
  );
}

export function BeforeAfter({ before, after }: { before: number; after: number }) {
  return (
    <div className="ba">
      <div className="ba-row"><span>Today</span><div className="ba-bar"><i style={{ width: "100%" }} className="now" /></div><b>{num(before)} t</b></div>
      <div className="ba-row"><span>With plan</span><div className="ba-bar"><i style={{ width: `${(after / before) * 100}%` }} className="then" /><i style={{ width: `${(1 - after / before) * 100}%` }} className="gap" /></div><b>{num(after)} t</b></div>
    </div>
  );
}

export function Ev({ ev, id, open }: { ev: Record<string, Evidence>; id: string; open: (o: any) => void }) {
  const e = ev[id];
  return e ? <button className={`ev ${e.confidence < 0.8 ? "low" : ""}`} onClick={() => open({ ev: id })}>{fmt(e)}</button> : <>–</>;
}

export function Monthly({ site, b }: { site: string; b: any }) {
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

export function Drawer({ open, ev, onOpen, onClose }: { open: { ev?: string; source?: Source; title?: string }; ev: Record<string, Evidence>; onOpen: (id: string) => void; onClose: () => void }) {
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


// Suggested questions come from this report: its own sites, actions, estimates and items. Rules, so they're instant.
