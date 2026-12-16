"use client";

/** The disclosure draft (SECR and more), every figure linked to its evidence. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { num } from "../lib/format";
import type { Action, Disclosure, Evidence, Need } from "../lib/types";
import { Ev } from "./ui";

export function DisclosureView({ d, ev, open, actions, p, total, onFix }: {
  d: Disclosure; ev: Record<string, Evidence>; open: (o: any) => void; actions: Action[]; p: any; total: number; onFix: (id: Need["id"]) => void;
}) {
  const done = d.needs.filter((n) => n.done).length;
  const first = d.needs.find((n) => !n.done);
  const planned = actions.filter((a) => a.selected && a.type !== "tariff").sort((a, b) => b.tonnes - a.tonnes);
  const tariffs = actions.filter((a) => a.selected && a.type === "tariff");
  const kpis: [string, string][] = [["Scope 1", "t:scope1"], ["Scope 2", "t:scope2"], ["Total", "t:total"], ["Per m²", "int:total"]];
  return (
    <section className="card report disclosure">
      <div className="eyebrow">Emissions disclosure · draft</div>
      <h2>Scope 1 and 2 emissions, {d.period}</h2>
      <p className="summary">Covers what UK SECR asks for (energy use, emissions, an intensity ratio, method, and efficiency actions) and the
        core of a CDP emissions answer. Every figure is the same one the plan uses: click it to see where it comes from.</p>
      <div className="kpis">
        {kpis.map(([label, id]) => ev[id] && (
          <div key={id} className="kpi"><small>{label}</small><b><Ev ev={ev} id={id} open={open} /></b><small>{ev[id].unit}</small></div>
        ))}
        <div className="kpi"><small>From bills</small><b>{Math.round(d.measured_share * 100)}%</b><small>of readings, unchanged</small></div>
      </div>

      <div className={`needs no-print ${d.ready ? "ready" : ""}`}>
        <div className="needs-head">
          <b>{d.ready ? "✓ Ready to publish" : "Before publishing"}</b>
          <span className="needs-count">{done} of {d.needs.length} done</span>
          <span className="grow" />
          {first && <button className="btn primary small" onClick={() => onFix(first.id)}>{done ? "Continue" : "Start"} →</button>}
        </div>
        <div className="needs-bar"><i style={{ width: `${(done / d.needs.length) * 100}%` }} /></div>
        <ul>
          {d.needs.map((n) => (
            <li key={n.id} className={n.done ? "done" : ""}>
              <span className="tick">{n.done ? "✓" : ""}</span>
              <span className="nt">{n.title}</span>
              <button className="link" onClick={() => onFix(n.id)}>{n.done ? "Change" : `${n.action} →`}</button>
            </li>
          ))}
        </ul>
      </div>

      {d.sections.map((sec) => (
        <div key={sec.id} className="dsec">
          <h4>{sec.title}</h4>
          {sec.text && <p>{sec.text}</p>}
          {sec.id === "target" && d.target && (() => {
            const need = total * d.target.cut, share = need ? p.tonnes / need : 0;
            return <p className="progress-note">This plan cuts {num(p.tonnes)} t of the {num(need)} t needed: <b>{Math.round(share * 100)}% of the way</b> to the target.</p>;
          })()}
          {sec.rows && (
            <table>
              {sec.rows.some((r) => r.cols) && <thead><tr><th></th>{sec.rows.find((r) => r.cols)!.cols!.map((c) => <th key={c} className="r">{c}</th>)}</tr></thead>}
              <tbody>
                {sec.rows.map((r) => (
                  <tr key={r.label} className={r.total ? "dtot" : ""}>
                    <td>{r.label}</td>
                    {r.text ? <td className="r muted" colSpan={2}>{r.text}</td>
                      : (r.ev || []).map((id, k, all) => <td key={id} className="r" colSpan={!r.cols && all.length === 1 && sec.rows!.some((x) => x.cols) ? 2 : 1}>
                          <Ev ev={ev} id={id} open={open} /> <small>{ev[id]?.unit}</small></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {sec.gaps && sec.gaps.length > 0 && (
            <ul className="dgaps">{sec.gaps.map((g, i) => <li key={i}><button className="link" onClick={() => open({ source: g.source, title: g.text })}>{g.text}</button></li>)}</ul>
          )}
        </div>
      ))}

      <div className="dsec">
        <h4>Energy efficiency actions planned</h4>
        {planned.length ? (
          <table><tbody>
            {planned.map((a) => <tr key={a.id}><td>{a.name}, {a.site}</td><td className="r"><span className="cut real">−{num(a.tonnes)} t</span></td></tr>)}
            <tr className="dtot"><td>Planned cut a year</td><td className="r"><span className="cut real">−{num(p.tonnes)} t</span></td></tr>
          </tbody></table>
        ) : <p>No actions are in the plan yet.</p>}
        {tariffs.length > 0 && <p className="footnote">Green tariffs at {tariffs.map((a) => a.site).join(", ")} would lower market-based Scope 2 only; they are not counted as efficiency actions.</p>}
      </div>
      <div className="row no-print" style={{ marginTop: 16 }}>
        <button className="btn primary" onClick={() => window.print()}>Download PDF</button>
      </div>
    </section>
  );
}
