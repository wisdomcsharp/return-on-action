"use client";

/** The company model on the home page: one picture of the business that every report and decision adds to. */
import { day, gbp, num } from "../lib/format";
import type { CompanyModel as Model } from "../lib/types";
import { go } from "../lib/api";

// "January 2025 to December 2025" → "2025"; other periods as they are.
const short = (p: string) => { const m = p.match(/^January (\d{4}) to December (\d{4})$/); return m && m[1] === m[2] ? m[1] : p; };

export function CompanyModel({ m }: { m: Model | null }) {
  if (!m || !m.reports) return null;
  const people = m.people.filter((p) => p.decisions + p.signoffs + p.answers);
  return (
    <section className="card model">
      <div className="model-head">
        <div>
          <h3 className="h">What we know about the company</h3>
          <p className="muted-p">Every report, file and decision adds to one model of the business. New reports start from it: known site details fill gaps, and every recorded decision is applied again.</p>
        </div>
      </div>
      <div className="model-stats">
        {([[m.reports, m.reports === 1 ? "report" : "reports", m.periods.map(short).join(", ")], [m.sites.length, "sites", ""], [m.suppliers.length, "suppliers", ""], [people.length, "people who decided", ""],
          [m.documents.length, "documents", ""], [m.decisions.total, "decisions", ""]] as [number, string, string][]).map(([n, l, t]) => (
          <div key={l} title={t}><b>{n}</b><small>{l}</small></div>
        ))}
      </div>
      <div className="model-grid">
        <div>
          <h4>Sites <small>tCO2e a year, Scope 1 + 2 from energy</small></h4>
          {m.sites.map((s) => (
            <div key={s.name} className="mrow">
              <span><b>{s.name}</b><small>{[s.type, s.area ? `${num(s.area)} m²` : ""].filter(Boolean).join(" · ")}</small></span>
              <span className="mhist">{s.history.map((h, i) => <button key={i} className="link" title={h.name} onClick={() => go(`#/r/${h.id}`)}>{short(h.period)}: {h.t != null ? `${num(h.t, 1)} t` : "—"}</button>)}
                {s.change != null && <i className={s.change <= 0 ? "down" : "up"}>{s.change <= 0 ? "↓" : "↑"}{Math.abs(Math.round(s.change * 100))}%</i>}</span>
            </div>
          ))}
          {m.suppliers.length > 0 && <>
            <h4>Largest suppliers <small>spend across reports</small></h4>
            {m.suppliers.slice(0, 5).map((s) => (
              <div key={s.name} className="mrow"><span><b>{s.name}</b><small>{s.industries[0]}</small></span>
                <span>{gbp(s.spend)} <small className={`tag basis ${s.basis === "supplier" ? "own" : "est"}`}>{s.basis === "supplier" ? "their figure" : "estimate"}</small></span></div>
            ))}
          </>}
        </div>
        <div>
          <h4>Who owns what <small>from the plans, leads and disclosure gaps</small></h4>
          {m.roles.slice(0, 6).map((r) => (
            <details key={r.role} className="mrole"><summary><b>{r.role}</b> <small>{r.items.length} item{r.items.length === 1 ? "" : "s"}</small></summary>
              <ul>{r.items.slice(0, 8).map((x, i) => <li key={i}>{x.what}</li>)}</ul></details>
          ))}
          {people.length > 0 && <>
            <h4>Who decided and approved</h4>
            {people.slice(0, 6).map((p) => (
              <div key={p.name} className="mrow"><span><b>{p.name}</b><small>{p.roles.join(", ")}</small></span>
                <span className="muted">{[p.decisions && `${p.decisions} decision${p.decisions === 1 ? "" : "s"}`, p.answers && `${p.answers} answer${p.answers === 1 ? "" : "s"}`, p.signoffs && `${p.signoffs} sign-off${p.signoffs === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span></div>
            ))}
          </>}
          <h4>Methods used</h4>
          <ul className="mmethods">{m.methods.map((x) => <li key={x.name}>{x.name} <small>· {x.reports.length} report{x.reports.length === 1 ? "" : "s"}</small></li>)}</ul>
        </div>
      </div>
      {m.timeline.length > 0 && (
        <details className="mtimeline">
          <summary>History <small>{m.timeline.length} events: reports, decisions and sign-offs</small></summary>
          <ol>{m.timeline.slice(0, 20).map((e, i) => (
            <li key={i}><span className="so-when">{e.at ? day(e.at) : ""}</span><span><b>{e.what}</b>{e.detail && <small>{e.detail}</small>}</span></li>
          ))}</ol>
        </details>
      )}
    </section>
  );
}
