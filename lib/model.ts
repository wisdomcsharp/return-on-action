/** What each report contributes to the company model (agent/model.py): its facts, never its raw files. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Report } from "./types";

export function slim(r: Report) {
  const res = r.result, b = res.baseline;
  const owners: { role: string; what: string }[] = [];
  for (const a of res.scenario.actions.filter((x) => x.selected)) for (const s of a.next_steps || []) if (s.owner) owners.push({ role: s.owner, what: `${s.step} (${a.name}, ${a.site})` });
  for (const c of res.found || []) if (c.owner && c.status !== "dismiss") owners.push({ role: c.owner, what: c.next_step || c.title });
  for (const q of res.frameworks?.requirements || []) if (q.status !== "covered" && q.owner) owners.push({ role: q.owner, what: `${q.title} for the disclosure` });
  const methods = ["GHG Protocol Corporate Standard, operational control", "DESNZ GHG conversion factors 2025"];
  if (res.wider?.spend?.suppliers?.length) methods.push("Defra spend-based emissions multipliers by SIC, 2023");
  if (res.wider?.workforce) methods.push("Workforce at 31 December (CSRD ESRS S1)");
  if (res.wider?.meters?.length) methods.push("Half-hourly electricity: out-of-hours load");
  return {
    id: r.id, name: r.name, created: r.created, period: res.disclosure?.period, files: Object.keys(r.files),
    sites: res.sites.map((s: any) => ({ name: s.name, type: s.type, area: s.area, heating: s.heating, lighting: s.lighting, tenure: s.tenure,
      t: Math.round(((b.sites[s.name]?.electricity?.t || 0) + (b.sites[s.name]?.gas?.t || 0)) * 10) / 10 })),
    suppliers: (res.wider?.spend?.suppliers || []).map((s) => ({ name: s.name, spend: s.spend, t: s.t, basis: s.basis, industries: s.industries })),
    owners, methods, signoff: r.signoff,
  };
}
