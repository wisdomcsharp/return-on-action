/** Formatting, labels and app-wide constants. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { post } from "../lib/api";
import type { Evidence, EvidenceNote, Feedback } from "../lib/types";

export const BASIS: Record<string, string> = { official: "Official UK data", industry: "Industry guide", estimate: "Estimate", yours: "Your figure" };

export const memLabel = (m: Feedback): string => {
  switch (m.type) {
    case "reject": return `Skip ${m.label}`;
    case "quote": return `Quote: ${m.label} = ${gbp(m.value)}`;
    case "set": return `${m.label || m.key} = ${m.shown ?? m.value}`;
    case "reading": return m.kwh != null ? `${m.label}: set to ${num(m.kwh)} kWh` : `${m.label}: confirmed`;
    case "market": return `${m.site} electricity: ${m.label}`;
    case "scope3": return "Scope 3 left out of the disclosure";
    case "target": return `Target: −${Math.round(m.cut * 100)}% by ${m.by_year} (base year ${m.base_year})`;
    case "triage": return `${m.status === "track" ? "Tracking" : "Dismissed"}: ${m.label}`;
    case "answer": return `${m.label}: “${m.text.length > 60 ? m.text.slice(0, 60) + "…" : m.text}”`;
    case "supplier": return `${m.supplier}'s own figure: ${num(m.t, 1)} tCO2e`;
  }
};
// One decision per subject: a new answer replaces the old one.

export const sameSubject = (a: Feedback, b: Feedback) =>
  a.type === b.type && (a.type === "reading" ? JSON.stringify(a.key) === JSON.stringify((b as any).key)
    : a.type === "market" ? a.site === (b as any).site : a.type === "triage" ? a.card === (b as any).card : a.type === "answer" ? a.req === (b as any).req : a.type === "supplier" ? a.supplier === (b as any).supplier : a.type === "scope3" || a.type === "target");

// How each kind of figure is shown and typed: percentages as %, pence as p, everything else as is.

export const UNITS: Record<string, { scale: number; pre?: string; post: string; dp: number }> = {
  pct: { scale: 100, post: "%", dp: 1 },
  gbp_m2: { scale: 1, pre: "£", post: " per m²", dp: 2 },
  gbp_kw: { scale: 1, pre: "£", post: " per kW", dp: 0 },
  kwh_kw: { scale: 1, post: " kWh per kW a year", dp: 0 },
  kw_m2: { scale: 1, post: " kW per m²", dp: 3 },
  years: { scale: 1, post: " years", dp: 0 },
  ratio: { scale: 1, post: "", dp: 2 },
  p_kwh: { scale: 100, post: "p per kWh", dp: 2 },
};

export const showUnit = (v: number, unit: string) => {
  const u = UNITS[unit] || { scale: 1, post: "", dp: 2 };
  return `${u.pre || ""}${num(v * u.scale, Number.isInteger(v * u.scale) ? 0 : u.dp)}${u.post}`;
};

export const REPORTS_KEY = "roa-reports";

export const VERSION = 16; // bump when the agent's output changes, so saved reports are rebuilt from their files

export const MEMORY_KEY = "roa-memory";

export const COMPANIES_KEY = "roa-companies", COMPANY_KEY = "roa-company";

export const SITE_COLOURS = ["#db7a30", "#464668", "#44262c", "#7d9a6a"];

export const ELEC = "#464668", GAS = "#f0b080";

export const MONTHS = "JFMAMJJASOND".split("");

export const STEP_NAMES: Record<string, string> = { ingest: "Read and clean", footprint: "Footprint", recommend: "Find actions", simulate: "Price the plan", brief: "Write the brief", disclose: "Draft the disclosure", uncover: "Also found" };

export const NAME_KEY = "roa-name";

export const STEPS = ["Reading your files", "Fixing messy data", "Working out the footprint", "Finding actions that pay back", "Writing the board report", "Drafting the disclosure"];

export const gbp = (n: number) => (n < 0 ? "−£" : "£") + Math.abs(Math.round(n)).toLocaleString("en-GB");

export const gbpk = (n: number) => (Math.abs(n) >= 1000 ? `${n < 0 ? "−" : ""}£${Math.round(Math.abs(n) / 1000)}k` : gbp(n));

export const num = (n: number, d = 0) => n.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });

export const fmt = (e: Evidence) =>
  e.unit === "£/kWh" ? `£${e.value.toFixed(3)}` : e.unit === "kgCO2e/kWh" ? e.value.toFixed(5) : num(e.value, e.unit.startsWith("tCO2e") || e.unit === "kgCO2e/m²" ? 1 : 0);

export const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const modelName = (id: string) => {
  const [, ver, rest] = id.match(/^gpt-([\d.o]+)-?(.*)$/i) || [];
  if (!ver) return id;
  return [`GPT-${ver}`, ...rest.split("-").filter(Boolean).map((w) => (/^(mini|nano)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)))].join(" ");
};

// One action, spelled out for a board: what to do, who does it, and what it achieves.

export function strength(ev: EvidenceNote[]) {
  const key = ev.slice(0, 2).map((e) => e.basis);
  return key.every((b) => b === "official") ? "official" : key.some((b) => b === "official" || b === "industry") ? "industry" : "estimate";
}

export function strengthLabel(ev: EvidenceNote[]) {
  return { official: "Sourced", industry: "Partly sourced", estimate: "Estimate" }[strength(ev)];
}

export const FW_ICON: Record<string, string> = { covered: "✓", partial: "◐", missing: "○" };

export const FW_WORD: Record<string, string> = { covered: "Covered", partial: "Partly", missing: "Missing" };
