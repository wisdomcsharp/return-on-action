/** What the API returns, and what the app keeps for each report. */
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Source = { file: string; row?: number; raw?: string };

export type Evidence = { id: string; label: string; value: number; unit: string; formula: string; inputs: string[]; sources: Source[]; confidence: number };

export type Action = {
  id: string; type: string; name: string; site: string; capex: number; annual_saving: number; npv: number; tonnes: number;
  payback_years: number | null; cost_per_tonne: number | null; selected: boolean; pinned: "on" | "off" | null;
  why: string; risk: string; ev: string; assumption: string; evidence?: EvidenceNote[];
  next_steps?: { step: string; owner: string }[]; life_years?: number; quoted?: boolean;
};

export type EvidenceNote = {
  what: string; param: string; unit: string; value: number; basis: "official" | "industry" | "estimate" | "yours";
  note: string; source: string; url: string; quote?: number | null;
};

export type Feedback =
  | ({ type: "reject"; action: string; label: string } & Stamp)
  | ({ type: "set"; key: string; value: number; label?: string; shown?: string } & Stamp)
  | ({ type: "quote"; action: string; value: number; label?: string } & Stamp)
  | ({ type: "reading"; key: ReadingKey; kwh?: number; label: string } & Stamp)
  | ({ type: "market"; site: string; kg_per_kwh: number; label: string } & Stamp)
  | ({ type: "scope3" } & Stamp)
  | ({ type: "target"; base_year: number; cut: number; by_year: number } & Stamp)
  | ({ type: "triage"; card: string; status: "track" | "dismiss"; label: string } & Stamp)
  | ({ type: "answer"; req: string; text: string; label: string } & Stamp)
  | ({ type: "supplier"; supplier: string; t: number; label: string } & Stamp);
// Something found beyond electricity and gas: kept with its source and an owner, for someone to triage.

export type Found = {
  counted_t?: number; counted_ev?: string[]; counted_by?: string[];
  id: string; category: string; scope: string; title: string; detail: string; why: string; sites: string[]; owner: string;
  next_step: string; source: Source; quote: string; draft: { to: string; text: string } | null; origin: string; mode: string;
  status: "track" | "dismiss" | null; by?: string;
};

export type Answer = { answer: { text: string; refs: string[]; kind?: "point" | "step"; owner?: string }[]; gaps: string; dropped: number; mode: string };

export type ReadingKey = { site: string; month: number; fuel: string };
// Who made a decision, when, and why: the knowledge that usually leaves with people.

export type Stamp = { reason?: string; by?: string; at?: string };

export type Result = {
  sites: any[]; issues: Issue[]; disclosure: Disclosure; baseline: any; actions: any[]; library: Record<string, any>;
  scenario: { actions: Action[]; portfolio: any }; brief: any; evidence: Record<string, Evidence>;
  trace: { node: string; summary: string; mode: string }[]; learned: string[]; assumptions: any; ai: boolean; model: string | null;
  found?: Found[];
  frameworks?: Frameworks;
  wider?: Wider;
};

// Beyond the meters: what the company buys and from whom, its people, and half-hourly meter data.
export type Supplier = { name: string; spend: number; kg: number; t: number; share: number; top: boolean; industries: string[]; lines: number;
  basis: "spend" | "supplier"; by?: string; ask: { to: string; text: string } | null };
export type Workforce = { year: number; headcount: number; fte: number; gender: Record<string, number>; contract: Record<string, number>;
  by_site: Record<string, number>; leavers: number; turnover: number | null; incidents: number; lost_time: number; near_misses: number;
  days_lost: number; fatalities: number; files: string[]; method: string };
export type Wider = {
  spend: { suppliers: Supplier[]; spend: number; left_out: { supplier: string; amount: number; why: string; source: Source }[];
    unmatched: { supplier: string; amount: number; category: string; source: Source }[]; source: { name: string; url: string; file: string; caveat: string } };
  workforce: Workforce | null;
  meters: { file: string; site: string | null; ooh_share: number; night_kw: number; best_night_kw: number; avoidable_kwh: number; avoidable_gbp: number; avoidable_t: number; ev: string }[];
};

// Live data: a CSV link pulled again on sync, readings pushed by a machine, or a sample meter.
export type Feed = { id: string; name: string; kind: "link" | "push" | "sample"; url?: string; fid?: string; site?: string; kwh?: number; file: string; at?: string; rows?: number; error?: string };

// Review and sign-off: who submitted, reviewed and approved which version of the figures.
export type SignEvent = { action: "submit" | "approve" | "return" | "reopen"; label: string; by: string; role: string; at: string; note?: string;
  version: number; figures: Record<string, number>; hash: string };
export type SignOff = { status: "draft" | "review" | "approved"; history: SignEvent[] };

export type CompanyModel = {
  reports: number; periods: string[];
  sites: { name: string; type?: string; area?: number; from?: string; history: { id: string; name: string; period: string; t?: number }[]; change: number | null }[];
  suppliers: { name: string; spend: number; basis?: string; industries: string[]; history: { id: string; period: string; spend?: number; t?: number; basis?: string }[] }[];
  people: { name: string; decisions: number; signoffs: number; answers: number; roles: string[]; last: string }[];
  roles: { role: string; items: { what: string; report: string }[] }[];
  documents: { name: string; reports: { id: string; name: string }[] }[];
  methods: { name: string; reports: { id: string; name: string }[] }[];
  decisions: { total: number; by_type: Record<string, number> };
  timeline: { at: string; what: string; detail: string; report: string | null }[];
  known: Record<string, any>[];
};

export type FwReq = { id: string; title: string; what: string; asks: Record<string, string | null>; pillar: string; owner: string;
  status: "covered" | "partial" | "missing"; detail: string; refs: string[]; fix: Need["id"] | null; ask: { to: string; text: string } | null;
  basis: "data" | "document" | "stated" | null; answer?: string };

export type Frameworks = { frameworks: { id: string; name: string; full: string; status: string; source: string; url: string }[];
  requirements: FwReq[]; summary: Record<string, { asked: number; covered: number; partial: number; missing: number }> };

export type Issue = {
  level: string; text: string; source: Source; ask?: { to: string; text: string };
  key?: ReadingKey; kwh?: number; resolved?: { how: "confirmed" | "corrected"; by: string; kwh?: number | null };
};

export type Need = { id: "readings" | "market" | "scope3" | "target"; title: string; done: boolean; action: string };

export type DRow = { label: string; ev?: string[]; cols?: string[]; total?: boolean; text?: string };

export type Disclosure = {
  period: string; measured_share: number; needs: Need[]; ready: boolean;
  target: { cut: number; by_year: number; base_year: number } | null;
  sections: { id: string; title: string; text?: string; rows?: DRow[]; gaps?: { text: string; source: Source }[] }[];
};

export type Pins = { include: string[]; exclude: string[] };

export type Report = { v?: number; id: string; company?: string; name: string; created: string; files: Record<string, string>; result: Result; assume: any; pins: Pins;
  feeds?: Feed[]; signoff?: SignOff };

/** A company is a container: its own reports, decisions and company model. */
export type Company = { id: string; name: string; created: string; sample?: boolean };

export type Meta = { defaults: Record<string, number>; sources: Record<string, { label: string; source: string; url: string }> };

export type Route = { page: "list" } | { page: "new" } | { page: "report"; id: string };

export type View = "data" | "plan" | "report";
