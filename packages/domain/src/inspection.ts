import { formatScaled, parseScaled } from "./fixed";

/**
 * Inspection records (A30): the checklist's six lines and its answers, findings, hidden conditions and the job's order
 * waste. Pure: no I/O. The database holds the same keys in 076_inspection.sql, and its guards repeat the rules.
 */

/** The checklist lines, in screen order. */
export const INSPECTION_LINES = {
  layers: "Layers",
  decking: "Decking",
  ventilation: "Ventilation",
  flashing: "Flashing",
  gutters: "Gutters",
  access: "Access",
} as const;
export type InspectionLine = keyof typeof INSPECTION_LINES;

export const INSPECTION_ANSWERS = { ok: "OK", issue: "Issue", not_inspected: "Not inspected" } as const;
export type InspectionAnswer = keyof typeof INSPECTION_ANSWERS;

export const FINDING_KINDS = { pre_existing_damage: "Pre-existing damage", access_limitation: "Access limitation" } as const;
export type FindingKind = keyof typeof FINDING_KINDS;

export const HIDDEN_WHATS = { soft_decking: "Soft decking", extra_layer: "Extra layer", other: "Other" } as const;
export type HiddenWhat = keyof typeof HIDDEN_WHATS;

export type WasteResult = { status: "unknown" } | { status: "ok"; percent: string } | { status: "problem"; message: string };

const PERCENT_TEXT = /^\d{1,3}(?:\.\d{1,2})?$/;

/**
 * An order-waste percent as typed. Empty stays unknown (never 0); otherwise 0 to 100 with at most two decimals, returned as a
 * decimal string with two places ("12.50").
 */
export function validateWaste(input: string | null | undefined): WasteResult {
  const text = (input ?? "").trim();
  if (text === "") return { status: "unknown" };
  if (!PERCENT_TEXT.test(text)) return { status: "problem", message: "Waste is a percent from 0 to 100, with at most two decimals." };
  const scaled = parseScaled(text, 2);
  if (scaled > 10_000n) return { status: "problem", message: "Waste is a percent from 0 to 100." };
  return { status: "ok", percent: formatScaled(scaled, 2) };
}

/** A row of an append-only chain: a change is a new row that names the row it replaces. */
export interface ChainRow {
  readonly id: string;
  readonly supersedesId: string | null;
}

/** The rows no other row supersedes. One chain has one; several chains give several. */
export function chainHeads<T extends ChainRow>(rows: readonly T[]): T[] {
  const replaced = new Set(rows.map((r) => r.supersedesId).filter((id): id is string => id !== null));
  return rows.filter((r) => !replaced.has(r.id));
}

/** The current row of one chain, or null when it has no rows. A chain never forks; a fork is an error. */
export function currentOfChain<T extends ChainRow>(rows: readonly T[]): T | null {
  const heads = chainHeads(rows);
  if (heads.length > 1) throw new Error("an append-only chain does not fork");
  return heads[0] ?? null;
}

/** One chain's rows, oldest first, ending at its current row. */
export function chainHistory<T extends ChainRow>(rows: readonly T[]): T[] {
  const head = currentOfChain(rows);
  if (!head) return [];
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  const out: T[] = [];
  for (let row: T | undefined = head; row; row = row.supersedesId === null ? undefined : byId.get(row.supersedesId)) {
    if (out.length > rows.length) throw new Error("an append-only chain does not loop");
    out.unshift(row);
  }
  return out;
}
