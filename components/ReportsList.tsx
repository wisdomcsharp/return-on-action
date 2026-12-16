"use client";

/** The list of saved reports. */
import { go } from "../lib/api";
import { day, gbpk, num } from "../lib/format";
import type { CompanyModel as Model, Report } from "../lib/types";
import { CompanyModel } from "./CompanyModel";
import { Create } from "./Create";

export function Loading({ text = "Preparing your first report…" }: { text?: string }) {
  return <div className="loading"><div><div className="spin" />{text}</div></div>;
}

export function List({ reports, decisions, shared, model, onDelete }: { reports: Report[]; decisions: number; shared: boolean; model: Model | null; onDelete: (id: string) => void }) {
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
      <CompanyModel m={model} />
    </div>
  );
}
