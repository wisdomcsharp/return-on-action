/** Talking to the Python API, and the hash routes (#/, #/new, #/r/<id>). */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Route } from "../lib/types";

export async function post(path: string, body: any, retry = 1): Promise<any> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // A server that is still starting up (or a cold start on Vercel) can fail once: try again before giving up.
  if (r.status >= 500 && retry > 0) { await new Promise((ok) => setTimeout(ok, 1500)); return post(path, body, retry - 1); }
  if (!r.ok) {
    // Always a sentence a person can act on, never a bare status code.
    let msg = r.status === 413 ? "That file is too large to send (over about 4 MB). Split it, or export it as CSV."
      : r.status === 401 ? "You’ve been signed out. Reload the page and sign in again."
      : r.status === 504 ? "That took too long. Try again, or with fewer files at once."
      : "Something went wrong on our side. Try again; if it keeps happening, remove the last file you added.";
    try { const d = (await r.json()).detail; if (typeof d === "string") msg = d; } catch { /* keep the sentence */ }
    throw new Error(msg);
  }
  return r.json();
}

export function pick(a: any) {
  const { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate } = a || {};
  return { elec_price, gas_price, carbon_price, budget, horizon_years, discount_rate };
}

export function parseRoute(): Route {
  const h = typeof window === "undefined" ? "" : window.location.hash;
  if (h === "#/new") return { page: "new" };
  const m = h.match(/^#\/r\/(.+)$/);
  return m ? { page: "report", id: m[1] } : { page: "list" };
}

export const go = (hash: string) => { window.location.hash = hash; };
