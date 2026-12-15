/**
 * Leads and Projects (T7): value lists, normalization for duplicate matching (DUP-2) and the next-action
 * rule (A18). Pure: no I/O.
 *
 * Lists marked PROPOSED wait for Carson's decision (data-model.md open items 1, 2 and 5). The database
 * enums in db/migrations/002 hold the same values; a migration changes both when he decides.
 */

/**
 * PROPOSED beyond LP1's two values and "other". Required at create (N18-2). Carson, 2026-11-29 (decision register
 * part G, "Straight into Leads"): phone calls, website, ads, canvassing, referrals and word of mouth each start as a
 * full Lead with its source, and a storm opportunity filed by a person becomes a Lead with the source "Storm
 * opportunity"; the four sources Ad, Word of mouth, Canvass and Storm opportunity are added. db/migrations/039 adds them to
 * the database enum, with "booking" (A17).
 */
export const LEAD_SOURCES = {
  phone_call: "Phone call",
  website_form: "Website form",
  ad: "Ad", // Carson, 2026-11-29
  referral: "Referral",
  word_of_mouth: "Word of mouth", // Carson, 2026-11-29
  yard_sign: "Yard sign",
  repeat_customer: "Repeat customer",
  neighbor_of_rooftec_job: "Neighbor of a Rooftec job", // LP1
  city_permit_record: "City permit record", // LP1
  canvass: "Canvass", // Carson, 2026-11-29
  booking: "Booking", // A17: a request made through the booking link
  storm_opportunity: "Storm opportunity", // Carson, 2026-11-29: an opportunity lead a person filed as a lead
  other: "Other",
} as const;
export type LeadSource = keyof typeof LEAD_SOURCES;

/** The sources the database stores: all of them (db/migrations/039 added the five that waited). The server validates a create against this list. */
export const STORED_LEAD_SOURCES = Object.keys(LEAD_SOURCES) as LeadSource[];

/** PROPOSED (open item 5). */
export const WORK_TYPES = {
  replacement: "Full replacement",
  repair: "Repair",
  emergency_tarp: "Emergency tarp",
  other: "Other",
} as const;
export type WorkType = keyof typeof WORK_TYPES;

/** Stage-1 action classes (A18/S13). "dead" needs a reason, and a restore records one too. */
export const LEAD_CLASSES = ["active", "unverified", "verified", "dead"] as const;
export type LeadClass = (typeof LEAD_CLASSES)[number];

/** PROPOSED retirement reasons (S44). */
export const RETIREMENT_REASONS = {
  lost_to_competitor: "Lost to a competitor",
  not_interested: "Not interested",
  no_response: "No response",
  duplicate: "Duplicate",
  out_of_area: "Out of our area",
  insurance_denied: "Insurance denied",
  completed: "Completed",
  other: "Other",
} as const;
export type RetirementReason = keyof typeof RETIREMENT_REASONS;

const STREET_WORDS: Record<string, string> = {
  AVENUE: "AVE", AV: "AVE", STREET: "ST", STR: "ST", DRIVE: "DR", LANE: "LN", COURT: "CT", PLACE: "PL",
  CIRCLE: "CIR", ROAD: "RD", BOULEVARD: "BLVD", PARKWAY: "PKWY", TERRACE: "TER", TRAIL: "TRL", HIGHWAY: "HWY",
  NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W", NORTHEAST: "NE", NORTHWEST: "NW", SOUTHEAST: "SE", SOUTHWEST: "SW",
};

/**
 * The address as a matching key: upper case, punctuation dropped, spaces collapsed, common street words and
 * directions abbreviated, with the city when one is given. Null when there is no street line.
 */
export function normalizeAddress(line: string | null | undefined, city?: string | null): string | null {
  const words = (s: string) =>
    s
      .toUpperCase()
      .replace(/[.,#]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter(Boolean)
      .map((w) => STREET_WORDS[w] ?? w)
      .join(" ");
  const street = line ? words(line) : "";
  if (!street) return null;
  const town = city ? words(city) : "";
  return town ? `${street}|${town}` : street;
}

/** A unit as a matching key ("Apt 2", "#2" and "2" match); null when blank. */
export function normalizeUnit(unit: string | null | undefined): string | null {
  const u = (unit ?? "").toUpperCase().replace(/\b(APT|APARTMENT|UNIT|STE|SUITE)\b/g, "").replace(/[^A-Z0-9]/g, "");
  return u || null;
}

/** US phone numbers as ten digits; a leading country code 1 is dropped. Null when it is not a phone number. */
export function normalizePhone(value: string): string | null {
  let digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return digits.length === 10 ? digits : null;
}

export function normalizeEmail(value: string): string | null {
  const v = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

/** A1, A18: an open Project always has an accountable person, a next action and a due date. */
export function nextActionProblems(input: { accountableUserId?: unknown; nextAction?: unknown; nextActionDue?: unknown }): string[] {
  const problems: string[] = [];
  if (typeof input.accountableUserId !== "string" || !input.accountableUserId) problems.push("accountable person");
  if (typeof input.nextAction !== "string" || !input.nextAction.trim()) problems.push("next action");
  if (typeof input.nextActionDue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.nextActionDue)) problems.push("due date");
  return problems;
}

// ---------- The company's lead-source list (owner-finish-lead-sources; docs/briefs/owner-finish-lead-sources.md) ----------
// The Owner renames, adds, retires and restores sources. Since migration 280 every company stores a row for each built-in (seeded) and for
// every source added; a project's lead_source is the key. mergeLeadSources still reads a missing built-in as LEAD_SOURCES. Keys never change.

/** The longest a source's name is, in characters (migration 191). */
export const LEAD_SOURCE_LABEL_MAX = 60;

/** One source as the company reads it. */
export interface LeadSourceEntry {
  key: string;
  label: string;
  builtIn: boolean;
  retired: boolean;
}
/** A stored change: a renamed or retired built-in, or an added source. */
export interface LeadSourceRow {
  key: string;
  label: string;
  retired: boolean;
}

/** An added source's key: custom_ and 12 hex digits (migration 191). */
export function isAddedLeadSourceKey(key: string): boolean {
  return /^custom_[0-9a-f]{12}$/.test(key);
}

/** The built-ins in their order with the stored changes laid over them, then the added sources in the order given. */
export function mergeLeadSources(rows: readonly LeadSourceRow[]): LeadSourceEntry[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const built = (Object.keys(LEAD_SOURCES) as LeadSource[]).map((key) => {
    const r = byKey.get(key);
    return { key: key as string, label: r?.label ?? LEAD_SOURCES[key], builtIn: true, retired: r?.retired ?? false };
  });
  const added = rows.filter((r) => !(r.key in LEAD_SOURCES)).map((r) => ({ key: r.key, label: r.label, builtIn: false, retired: r.retired }));
  return [...built, ...added];
}

/** A typed name: trimmed, 1 to 60 characters, and not the name of another source (any case). Answers the trimmed name or a plain sentence. */
export function checkLeadSourceLabel(label: unknown, list: readonly LeadSourceEntry[], exceptKey?: string): { ok: true; label: string } | { ok: false; message: string } {
  const t = typeof label === "string" ? label.trim() : "";
  if (!t) return { ok: false, message: "Enter a name for the lead source." };
  if (t.length > LEAD_SOURCE_LABEL_MAX) return { ok: false, message: `A lead source name is ${LEAD_SOURCE_LABEL_MAX} characters or fewer.` };
  if (list.some((e) => e.key !== exceptKey && e.label.toLowerCase() === t.toLowerCase())) return { ok: false, message: "That name is already in the list." };
  return { ok: true, label: t };
}

/** The sources a new lead may pick: not retired. */
export function activeLeadSources(list: readonly LeadSourceEntry[]): LeadSourceEntry[] {
  return list.filter((e) => !e.retired);
}
