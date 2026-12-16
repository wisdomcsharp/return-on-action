"use client";

/** The list of saved reports. */
import { go } from "../lib/api";
import { day, gbpk, num } from "../lib/format";
import { useState } from "react";
import type { Company, CompanyModel as Model, Report } from "../lib/types";
import { Avatar } from "./CompanySwitcher";
import { CompanyModel } from "./CompanyModel";
import { Create } from "./Create";

export function Loading({ text = "Preparing your first report…" }: { text?: string }) {
  return <div className="loading"><div><div className="spin" />{text}</div></div>;
}

export function List({ company, reports, decisions, shared, model, onDelete, onRename, onDeleteCompany }: {
  company: Company; reports: Report[]; decisions: number; shared: boolean; model: Model | null;
  onDelete: (id: string) => void; onRename: (name: string) => void; onDeleteCompany: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const done = () => { const n = editing?.trim(); if (n && n !== company.name) onRename(n); setEditing(null); };
  return (
    <div className="wrap home">
      <div className="page-head">
        <span className="pill-tag">● {company.sample ? "Sample company · made-up data to explore" : "Company"}</span>
        <div className="co-title">
          <Avatar c={company} size={44} />
          {editing !== null
            ? <form onSubmit={(e) => { e.preventDefault(); done(); }}><input className="co-input" autoFocus value={editing} maxLength={80} aria-label="Company name"
                onChange={(e) => setEditing(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} /></form>
            : <h1>{company.name}</h1>}
        </div>
        <div className="co-tools">
          <button className="link" onClick={() => setEditing(company.name)}>Rename</button>
          {!company.sample && <button className="link danger" onClick={() => {
            if (confirm(`Delete “${company.name}” and its ${reports.length} report${reports.length === 1 ? "" : "s"} and decisions? This can’t be undone.`)) onDeleteCompany();
          }}>Delete company</button>}
        </div>
        <p className="lede">Each report turns a pile of bills and notes into a costed plan and a board-ready case. Reports, decisions and what we know stay inside this company.</p>
        <p className={`saveline ${shared ? "on" : ""}`}><i />{shared ? "Shared with your team: everyone who signs in sees the same companies, reports and decisions." : "Saved in this browser."}</p>
        {decisions > 0 && <p className="memline"><i />Every report here uses the {decisions} decision{decisions === 1 ? "" : "s"} your team has recorded for {company.name}: quotes, corrected figures and actions ruled out.</p>}
      </div>
      <div className={`home-grid ${reports.length ? "" : "solo"}`}>
      {reports.length > 0 && <CompanyModel m={model} name={company.name} />}
      <div className="home-main">
      {!reports.length && (
        <div className="co-empty">
          <b>No reports yet</b>
          <p>Add this company’s bills, a sites list, a purchase ledger or anything else you have. The first report starts its company model.</p>
          <button className="btn primary" onClick={() => go("#/new")}>+ Create the first report</button>
        </div>
      )}
      {reports.length > 0 && <div className="home-h"><h3>Reports</h3><span>{reports.length}</span></div>}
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
        {reports.length > 0 && <button className="rrow add" onClick={() => go("#/new")}>+ Create report</button>}
      </div>
      </div>
      </div>
    </div>
  );
}
