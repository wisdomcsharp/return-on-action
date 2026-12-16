"use client";

/** Live data: feeds that keep a report up to date. Listed with the files in Your data; connected from a side panel. */
import { useState } from "react";
import { post } from "../lib/api";
import type { Feed } from "../lib/types";

const ago = (iso?: string) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const KIND = { link: "CSV link", push: "Push API", sample: "Sample meter" };

export function FeedList({ feeds, busy, onSync, onRemove, onConnect }: {
  feeds: Feed[]; busy: boolean; onSync: () => void; onRemove: (f: Feed) => void; onConnect: () => void;
}) {
  return (
    <div className="feeds">
      <span className="fr-label">Live data</span>
      {feeds.map((f) => (
        <span key={f.id} className={`feed-chip ${f.error ? "err" : ""}`} title={f.error || f.url || ""}>
          <i className="live" />{f.name} <small>{KIND[f.kind]} · {f.error ? "couldn’t sync" : `${(f.rows || 0).toLocaleString("en-GB")} rows · ${ago(f.at)}`}</small>
          <button className="x" aria-label={`Disconnect ${f.name}`} title="Disconnect" disabled={busy} onClick={() => onRemove(f)}>×</button>
        </span>
      ))}
      {feeds.length > 0 && <button className="btn small" disabled={busy} onClick={onSync}>{busy ? "Syncing…" : "Sync now"}</button>}
      <button className="btn small" disabled={busy} onClick={onConnect}>+ Connect a feed</button>
    </div>
  );
}

export function ConnectFeed({ sites, onAdd, onClose }: { sites: { name: string; kwh: number }[]; onAdd: (f: Feed) => Promise<void>; onClose: () => void }) {
  const [kind, setKind] = useState<Feed["kind"]>("link");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [site, setSite] = useState(sites[0]?.name || "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ id: string; token: string } | null>(null);
  const [copied, setCopied] = useState("");
  const id = () => Math.random().toString(36).slice(2, 9);
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "feed";
  const pushUrl = made ? `${location.origin}/api/feeds/push/${made.token}` : "";
  const example = `curl -X POST ${pushUrl} \\\n  -H "content-type: text/csv" \\\n  --data-binary $'Timestamp,Site,kWh\\n2026-01-05 09:00,${site || "London HQ"},21.4'`;
  const copy = (t: string, k: string) => { navigator.clipboard?.writeText(t); setCopied(k); };

  const add = async () => {
    setErr(""); setBusy(true);
    try {
      if (kind === "link") await onAdd({ id: id(), kind, name: name.trim() || new URL(url).hostname, url: url.trim(), file: `feed_${slug(name || "link")}.csv` });
      if (kind === "sample") await onAdd({ id: id(), kind, name: `${site} smart meter (sample)`, site, kwh: sites.find((s) => s.name === site)?.kwh, file: `feed_${slug(site)}_meter.csv` });
      if (kind === "push") {
        if (!made) { setMade(await post("/api/feeds", { name: name.trim() || "Meter readings" })); setBusy(false); return; }
        await onAdd({ id: id(), kind, name: name.trim() || "Meter readings", fid: made.id, file: `feed_${slug(name || "push")}.csv` });
      }
      onClose();
    } catch (e: any) { setErr(e.message || String(e)); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer feed-panel" role="dialog" aria-label="Connect a feed">
        <div className="drawer-head"><b>Connect a feed</b><button className="link" onClick={onClose}>Close ✕</button></div>
        <p className="muted-p">A feed keeps this report up to date: the agent re-reads it on every sync, with your decisions and settings kept.</p>
        <div className="feed-kinds" role="tablist">
          {(["link", "push", "sample"] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => { setKind(k); setErr(""); }}>
              <b>{KIND[k]}</b><small>{k === "link" ? "A Google Sheet or any CSV export at a web address" : k === "push" ? "Meters, building systems or accounting tools send readings" : "Four weeks of half-hourly data, to try it"}</small>
            </button>
          ))}
        </div>
        {kind !== "sample" && <label className="fl">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "link" ? "e.g. Purchase ledger (Xero export)" : "e.g. London HQ half-hourly"} /></label>}
        {kind === "link" && <label className="fl">Link to the CSV<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
          <small>Google Sheets: Share → Anyone with the link. Any https link that downloads a CSV works. Only public addresses are fetched.</small></label>}
        {kind === "sample" && <label className="fl">Site<select value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.name}>{s.name}</option>)}</select>
          <small>Made-up readings ending now, shaped like a real office: busy weekdays, a night load that some nights falls lower.</small></label>}
        {kind === "push" && made && (
          <div className="push-box">
            <b>Send readings to this address</b>
            <p className="muted-p">It works without signing in, so keep it secret: the key at the end is shown only once.</p>
            <code className="push-url">{pushUrl}</code>
            <button className="btn small" onClick={() => copy(pushUrl, "url")}>{copied === "url" ? "Copied ✓" : "Copy address"}</button>
            <b>Example</b>
            <pre>{example}</pre>
            <button className="btn small" onClick={() => copy(example, "ex")}>{copied === "ex" ? "Copied ✓" : "Copy example"}</button>
            <small>Any CSV with a header row works: half-hourly kWh, bills, fuel cards or a ledger. Each batch is added to what was sent before.</small>
          </div>
        )}
        {err && <div className="alert">{err}</div>}
        <div className="row">
          <button className="btn primary" disabled={busy || (kind === "link" && !/^https:\/\/\S+/.test(url.trim())) || (kind === "sample" && !site)} onClick={add}>
            {busy ? "Connecting…" : kind === "push" ? (made ? "Done, add it to this report" : "Create the address") : "Connect and sync"}</button>
        </div>
      </aside>
    </>
  );
}

/** Fetch a feed's latest data: the text to use as its file. */
export async function pullFeed(f: Feed): Promise<{ text: string; rows: number; at: string }> {
  if (f.kind === "link") return post("/api/feeds/pull", { url: f.url });
  if (f.kind === "sample") {
    const r = await fetch(`/api/feeds/sample-meter?site=${encodeURIComponent(f.site || "")}&kwh=${Math.round(f.kwh || 200000)}`);
    if (!r.ok) throw new Error("The sample meter didn’t answer.");
    return r.json();
  }
  const r = await fetch(`/api/feeds/${encodeURIComponent(f.fid || "")}`);
  if (!r.ok) throw new Error(r.status === 404 ? "That feed isn’t in this workspace any more." : "Couldn’t read the feed.");
  const d = await r.json();
  return { text: d.text, rows: d.rows, at: d.at || new Date().toISOString() };
}
