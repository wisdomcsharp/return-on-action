"use client";

/** The company switcher in the header: a menu on desktop, a sheet from the bottom on phones. ⌘K or Ctrl+K opens it. */
import { useEffect, useMemo, useRef, useState } from "react";
import { look } from "../lib/companies";
import type { Company } from "../lib/types";

export function Avatar({ c, size = 26 }: { c: Company; size?: number }) {
  const { initials, colour } = look(c);
  return <span className="cs-av" style={{ background: colour, width: size, height: size, fontSize: size * 0.42 }} aria-hidden>{initials}</span>;
}

export function CompanySwitcher({ companies, current, counts, onSwitch, onCreate }: {
  companies: Company[]; current: Company; counts: Record<string, number>;
  onSwitch: (id: string) => void; onCreate: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => companies.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase())), [companies, q]);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  const close = () => { setOpen(false); setQ(""); setCreating(false); setName(""); btn.current?.focus(); };
  const pick = (id: string) => { onSwitch(id); close(); };
  const create = () => { const n = name.trim(); if (!n) return; onCreate(n); close(); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setHi(Math.max(0, shown.findIndex((c) => c.id === current.id)));
    // Phones get the sheet without the keyboard jumping up; desktops can type straight away.
    if (window.matchMedia("(min-width: 700px)").matches) setTimeout(() => search.current?.focus(), 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { if (hi >= shown.length) setHi(Math.max(0, shown.length - 1)); }, [shown.length, hi]);
  useEffect(() => { list.current?.querySelectorAll<HTMLElement>(".cs-item")[hi]?.scrollIntoView({ block: "nearest" }); }, [hi]);

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (creating) return;
    else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(shown.length, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (hi < shown.length) pick(shown[hi].id); else { setCreating(true); setName(q); } }
  };

  return (
    <div className="cs">
      <button ref={btn} className={`cs-btn ${open ? "on" : ""}`} onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open}
        title={`Switch company (${mac ? "⌘" : "Ctrl+"}K)`}>
        <Avatar c={current} size={24} />
        <span className="cs-name">{current.name}</span>
        <svg className="cs-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M3.5 4.5 6 2l2.5 2.5M3.5 7.5 6 10l2.5-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && <>
        <div className="cs-backdrop" onClick={close} />
        <div className="cs-pop" role="dialog" aria-label="Companies" onKeyDown={onListKey}>
          {creating
            ? <form className="cs-create" onSubmit={(e) => { e.preventDefault(); create(); }}>
                <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name, e.g. Acme Foods Ltd" aria-label="New company name" maxLength={80} />
                <button type="button" className="btn" onClick={() => setCreating(false)}>Cancel</button>
                <button className="btn primary" disabled={!name.trim()}>Create</button>
              </form>
            : <div className="cs-search">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            <input ref={search} value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} placeholder="Find a company" aria-label="Find a company" />
            <kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
          </div>}
          <div className="cs-list" ref={list} role="listbox" aria-label="Companies">
            {shown.map((c, i) => (
              <button key={c.id} role="option" aria-selected={c.id === current.id} className={`cs-item ${i === hi ? "hi" : ""} ${c.id === current.id ? "cur" : ""}`}
                onMouseEnter={() => setHi(i)} onClick={() => pick(c.id)}>
                <Avatar c={c} size={32} />
                <span className="cs-text">
                  <b>{c.name}</b>
                  <small>{counts[c.id] || 0} report{counts[c.id] === 1 ? "" : "s"}{c.sample ? " · sample data" : ""}</small>
                </span>
                {c.id === current.id && <svg className="cs-tick" width="16" height="16" viewBox="0 0 16 16" aria-label="Current"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </button>
            ))}
            {!shown.length && <p className="cs-empty">No company called “{q}”.</p>}
          </div>
          {!creating && <button className={`cs-new ${hi === shown.length ? "hi" : ""}`} onMouseEnter={() => setHi(shown.length)} onClick={() => { setCreating(true); setName(q); }}>
            <span className="cs-plus" aria-hidden>+</span>New company
          </button>}
        </div>
      </>}
    </div>
  );
}
