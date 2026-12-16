"use client";

/** The company model on the home page: one picture of the business that every report and decision adds to. */
import { day, gbp, num } from "../lib/format";
import type { CompanyModel as Model } from "../lib/types";
import { go } from "../lib/api";
import { useEffect, useState } from "react";

// "January 2025 to December 2025" → "2025"; other periods as they are.
const short = (p: string) => { const m = p.match(/^January (\d{4}) to December (\d{4})$/); return m && m[1] === m[2] ? m[1] : p; };

function Section({ title, note, count, open, children }: { title: string; note?: string; count?: number; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="msec" open={open}>
      <summary><span>{title}{count != null && <em>{count}</em>}</span>{note && <small>{note}</small>}</summary>
      <div className="msec-body">{children}</div>
    </details>
  );
}

// Beside the reports every section is listed; above them, on narrower screens, they fold behind one line.
function Wrap({ wide, label, children }: { wide: boolean; label: string; children: React.ReactNode }) {
  if (wide) return <>{children}</>;
  return <details className="mmore"><summary><span>More</span><small>{label}</small></summary>{children}</details>;
}

export function CompanyModel({ m, name }: { m: Model | null; name: string }) {
  // Wide screens show the main sections open beside the reports; phones start with just the figures.
  const [wide, setWide] = useState(true);
  useEffect(() => { setWide(window.matchMedia("(min-width: 1100px)").matches); }, []);
  if (!m || !m.reports) return <aside className="card model model-wait"><h3 className="h">What we know</h3><p className="muted-p">Building the picture of {name}…</p></aside>;
  const people = m.people.filter((p) => p.decisions + p.signoffs + p.answers);
  const latest = m.sites.reduce((t, s) => t + (s.history[s.history.length - 1]?.t || 0), 0);
  return (
    <aside className="card model" aria-label={`What we know about ${name}`}>
      <div className="model-head">
        <h3 className="h">What we know</h3>
        <p className="muted-p">One picture of {name}, built from {m.reports} report{m.reports === 1 ? "" : "s"} and {m.decisions.total} decision{m.decisions.total === 1 ? "" : "s"}. New reports start from it.</p>
      </div>
      <div className="model-stats">
        {([[`${num(latest, 0)} t`, "CO2e a year, latest", m.periods.map(short).join(", ")], [m.sites.length, "sites", ""], [m.suppliers.length, "suppliers", ""],
          [people.length, "people who decided", ""], [m.documents.length, "documents", ""], [m.decisions.total, "decisions", ""]] as [number | string, string, string][]).map(([n, l, t]) => (
          <div key={l} title={t}><b>{n}</b><small>{l}</small></div>
        ))}
      </div>
      <Wrap wide={wide} label={`Sites, suppliers, owners${people.length ? ", people" : ""}, methods and history`}>
      <Section title="Sites" count={m.sites.length} note="tCO2e a year, Scope 1 + 2" open={wide}>
        {m.sites.map((s) => (
          <div key={s.name} className="mrow">
            <span><b>{s.name}</b><small>{[s.type, s.area ? `${num(s.area)} m²` : ""].filter(Boolean).join(" · ")}</small></span>
            <span className="mhist">{s.history.map((h, i) => <button key={i} className="link" title={h.name} onClick={() => go(`#/r/${h.id}`)}>{short(h.period)}: {h.t != null ? `${num(h.t, 1)} t` : "—"}</button>)}
              {s.change != null && <i className={s.change <= 0 ? "down" : "up"}>{s.change <= 0 ? "↓" : "↑"}{Math.abs(Math.round(s.change * 100))}%</i>}</span>
          </div>
        ))}
      </Section>
      {m.suppliers.length > 0 && <Section title="Largest suppliers" count={m.suppliers.length} note="spend across reports" open={wide}>
        {m.suppliers.slice(0, 5).map((s) => (
          <div key={s.name} className="mrow"><span><b>{s.name}</b><small>{s.industries[0]}</small></span>
            <span className="mright">{gbp(s.spend)} <small className={`tag basis ${s.basis === "supplier" ? "own" : "est"}`}>{s.basis === "supplier" ? "their figure" : "estimate"}</small></span></div>
        ))}
      </Section>}
      <Section title="Who owns what" count={m.roles.length} note="from plans, leads and gaps">
        {m.roles.slice(0, 8).map((r) => (
          <details key={r.role} className="mrole"><summary><b>{r.role}</b> <small>{r.items.length} item{r.items.length === 1 ? "" : "s"}</small></summary>
            <ul>{r.items.slice(0, 8).map((x, i) => <li key={i}>{x.what}</li>)}</ul></details>
        ))}
      </Section>
      {people.length > 0 && <Section title="Who decided and approved" count={people.length}>
        {people.slice(0, 8).map((p) => (
          <div key={p.name} className="mrow"><span><b>{p.name}</b><small>{p.roles.join(", ")}</small></span>
            <span className="muted">{[p.decisions && `${p.decisions} decision${p.decisions === 1 ? "" : "s"}`, p.answers && `${p.answers} answer${p.answers === 1 ? "" : "s"}`, p.signoffs && `${p.signoffs} sign-off${p.signoffs === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span></div>
        ))}
      </Section>}
      <Section title="Methods used" count={m.methods.length}>
        <ul className="mmethods">{m.methods.map((x) => <li key={x.name}>{x.name} <small>· {x.reports.length} report{x.reports.length === 1 ? "" : "s"}</small></li>)}</ul>
      </Section>
      {m.timeline.length > 0 && <Section title="History" count={m.timeline.length} note="reports, decisions, sign-offs">
        <ol className="mtimeline">{m.timeline.slice(0, 20).map((e, i) => (
          <li key={i}><span className="so-when">{e.at ? day(e.at) : ""}</span><span><b>{e.what}</b>{e.detail && <small>{e.detail}</small>}</span></li>
        ))}</ol>
      </Section>}
      </Wrap>
    </aside>
  );
}
