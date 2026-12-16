"use client";

/** Create a report: drop files (CSV, Excel, PDF, photos), read them in the browser, send them to the agent. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useRef, useState } from "react";
import { post } from "../lib/api";
import { day, STEPS } from "../lib/format";
import type { Report } from "../lib/types";

export function kindOf(name: string, text: string): { label: string; cls: string } {
  const first = (text.split(/\r?\n/)[0] || "").toLowerCase();
  const csvLike = /\.csv$/i.test(name) || (first.split(",").length > 2 && /site|location|building|property|premises/.test(first));
  if (!csvLike) return { label: "Notes", cls: "notes" };
  const head = (text.split(/\r?\n/)[0] || "").toLowerCase();
  if (/floor area|\barea\b|gia|sqm/.test(head)) return { label: "Sites list", cls: "sites" };
  if (/site|location|building|property/.test(head) && /usage|consumption|kwh|cost|amount|charge/.test(head)) return { label: "Bills", cls: "bills" };
  return { label: "Not recognised", cls: "bad" };
}

// Plain text is read in the browser. PDFs, images and Excel are read once by the agent (the AI for scans
// and photos) into the same rows a CSV would give; the report keeps what was read, not the original.

export const TEXT_EXT = /\.(csv|txt|md|eml|tsv)$/i;

export const ACCEPT = ".csv,.tsv,.txt,.md,.eml,.pdf,.xlsx,.xlsm,.png,.jpg,.jpeg,.webp,.gif,.heic";

export async function shrinkImage(f: File): Promise<string> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } catch { return await asDataUrl(f); }
}

export const asDataUrl = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(f); });

export async function readUploads(list: File[], status: (s: string) => void): Promise<{ files: Record<string, string>; notes: string[] }> {
  const files: Record<string, string> = {}, notes: string[] = [];
  for (const f of list) {
    if (TEXT_EXT.test(f.name)) { files[f.name] = await f.text(); continue; }
    status(`Reading ${f.name}…`);
    try {
      const isImg = f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic)$/i.test(f.name);
      if (!isImg && f.size > 3_200_000) { notes.push(`${f.name} is too large to read here (over 3 MB). Split it, or export it as CSV.`); continue; }
      const data = isImg ? await shrinkImage(f) : await asDataUrl(f);
      const r = await post("/api/extract", { name: f.name, type: isImg ? "image/jpeg" : f.type, data });
      Object.assign(files, r.files); notes.push(r.note);
    } catch (e: any) { notes.push(`${f.name}: ${e.message || e}`); }
  }
  status("");
  return { files, notes };
}

export function Create({ company, onCreate, onCancel }: { company?: string; onCreate: (name: string, files: Record<string, string>) => Promise<void>; onCancel: () => void }) {
  const [files, setFiles] = useState<Record<string, string>>({});
  const [name, setName] = useState(`Report · ${day(new Date().toISOString())}`);
  const [over, setOver] = useState(false);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const [reading, setReading] = useState("");
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const add = async (list: FileList | File[]) => {
    setError("");
    const r = await readUploads(Array.from(list), setReading);
    setFiles((prev) => ({ ...prev, ...r.files })); setReadNotes((n) => [...n, ...r.notes]);
  };
  // A different made-up company each time, so every demo report has its own estate and numbers.
  const useSample = async () => {
    const d = await (await fetch("/api/sample?random=1")).json();
    setFiles(d.files); setName(d.name || "Sample company"); setReadNotes([]);
  };

  const run = async () => {
    setError(""); setStep(0);
    const tick = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 260);
    try { await onCreate(name.trim() || "Untitled report", files); }
    catch (e: any) { setError(e.message || String(e)); setStep(-1); }
    clearInterval(tick);
  };

  const entries = Object.entries(files);
  const kinds = entries.map(([n, t]) => kindOf(n, t).cls);

  if (step >= 0) {
    return (
      <div className="wrap narrow">
        <div className="card progress">
          <h2>Building “{name}”</h2>
          <ol>{STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}><span>{i < step ? "✓" : i + 1}</span>{s}</li>)}</ol>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap narrow">
      <div className="page-head">
        <span className="pill-tag">● New report{company ? ` · ${company}` : ""}</span>
        <h1>Drop in your files</h1>
        <p className="lede">Energy bills, a list of your sites, and any notes or emails. As many as you like. We’ll sort them out and build the report.</p>
      </div>

      <div
        className={`drop ${over ? "over" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && input.current?.click()}
      >
        <div className="drop-icon">↑</div>
        <b>Drag files here, or click to choose</b>
        <small>Whatever you have: bill exports (CSV or Excel), PDF bills, photos of bills, a list of sites, notes or emails. Anything missing is estimated and flagged.</small>
        <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => e.target.files && add(e.target.files)} />
      </div>

      {entries.length > 0 && (
        <div className="flist">
          {entries.map(([n, t]) => {
            const k = kindOf(n, t);
            return (
              <div key={n} className="fitem">
                <span className={`kind ${k.cls}`}>{k.label}</span>
                <span className="fname">{n}</span>
                <small>{(t.length / 1024).toFixed(1)} KB</small>
                <button aria-label={`Remove ${n}`} onClick={() => { const x = { ...files }; delete x[n]; setFiles(x); }}>×</button>
              </div>
            );
          })}
        </div>
      )}

      {reading && <div className="hint reading"><span className="spin" />{reading}</div>}
      {readNotes.length > 0 && <ul className="read-notes">{readNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {entries.length > 0 && !kinds.includes("sites") && kinds.includes("bills") && <div className="hint">No sites list? That’s fine: the sites are taken from the bills. Add floor areas and heating later to get more actions.</div>}
      {entries.length > 0 && !kinds.includes("bills") && kinds.includes("sites") && <div className="hint">No bills? That’s fine: energy is estimated from UK benchmarks for each site’s size, and flagged so you can replace it later.</div>}
      {error && <div className="alert">{error}</div>}

      <div className="create-foot">
        <label className="namefield">Report name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="row">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn" onClick={useSample}>{entries.length ? "New sample company" : "Try with a sample company"}</button>
          <button className="btn primary" disabled={entries.length === 0 || !!reading} onClick={run}>Create report →</button>
        </div>
      </div>
    </div>
  );
}
