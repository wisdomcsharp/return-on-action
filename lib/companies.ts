/** Companies: containers for reports and decisions. Older saves had one shared list; they are sorted into companies here. */
import type { Company, Feedback, Report } from "./types";

export const SAMPLE: Company = { id: "sample", name: "Sample company", created: "2025-01-01T00:00:00.000Z", sample: true };
export const SAMPLE_REPORT_NAME = "2025 review · 3 UK sites";
const OLD_SAMPLE_NAME = "Sample company · 3 UK sites";
const MINE = "mine";

export type Memory = Record<string, Feedback[]>;

export const newId = () => Math.random().toString(36).slice(2, 9);

/** Every report gets a company, every company its own decisions; the sample company is always there and first. */
export function normalise(companies: Company[] | null | undefined, reports: Report[], memory: Feedback[] | Memory | null | undefined) {
  let cos = (companies || []).filter((c) => c && c.id);
  if (!cos.some((c) => c.id === SAMPLE.id)) cos = [SAMPLE, ...cos];
  const legacy = reports.some((r) => !r.company && r.id !== "sample");
  if (legacy && !cos.some((c) => c.id === MINE)) cos.push({ id: MINE, name: "My company", created: new Date().toISOString() });
  const ids = new Set(cos.map((c) => c.id));
  const rs = reports.map((r) => {
    let company = r.company && ids.has(r.company) ? r.company : r.id === "sample" ? SAMPLE.id : MINE;
    const name = r.id === "sample" && r.name === OLD_SAMPLE_NAME ? SAMPLE_REPORT_NAME : r.name;
    return company === r.company && name === r.name ? r : { ...r, company, name };
  });
  // The old shared decision log applied to every report, so each company it touched keeps a copy.
  const mem: Memory = Array.isArray(memory) ? Object.fromEntries([...new Set(rs.map((r) => r.company!))].concat(SAMPLE.id).map((id) => [id, memory])) : { ...(memory || {}) };
  return { companies: cos, reports: rs, memory: mem, changed: rs.some((r, i) => r !== reports[i]) };
}

const PALETTE = ["#db7a30", "#464668", "#7d9a6a", "#2f6f8f", "#8a5a9e", "#b0563c", "#3d7a6e"];

export function look(c: Company) {
  const words = c.name.trim().split(/\s+/).filter(Boolean);
  const initials = ((words[0]?.[0] || "?") + (words.length > 1 ? words[1][0] : words[0]?.[1] || "")).toUpperCase();
  let h = 0;
  for (const ch of c.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { initials, colour: c.sample ? "#0f141a" : PALETTE[h % PALETTE.length] };
}
