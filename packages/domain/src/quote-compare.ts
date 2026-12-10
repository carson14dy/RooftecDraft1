import { type CustomerFacing, type CustomerSection, CUSTOMER_UNKNOWN } from "./quote";
import type { Pitch } from "./pitch";
import { formatSquares, type Cents } from "./units";
import type { Maybe } from "./unknown";

// Compare two stored quote versions (A31b). Pure: it reads the two stored customer views and what the version rows say, never re-prices,
// and holds no cost or internal value (the customer view has none). Every difference is a row; an unknown stays unknown on both sides.
// Amounts are structured fields (cents as text, or unknown), never inside a text cell, so a role that may not read amounts loses them with
// withoutCompareAmounts() and nothing else changes.

/** A text value, or unknown with its reason: never an empty string standing for "no value". */
export type CompareCell = { readonly known: true; readonly text: string } | { readonly known: false; readonly reason: string };
/** An amount in cents (as text, never a float), or unknown: never 0. */
export type CompareAmount = { readonly known: true; readonly cents: string } | { readonly known: false; readonly reason: string };
export type CompareChange = "same" | "changed" | "added" | "removed";
export type CompareGroup = "state" | "pricing" | "section" | "base" | "extra" | "total" | "workNotIncluded" | "validUntil";

export interface CompareRow {
  readonly group: CompareGroup;
  readonly key: string;
  readonly label: string;
  readonly diff: CompareChange;
  /** Text sides; null when the row is absent on that side (or is an amount row). */
  readonly a: CompareCell | null;
  readonly b: CompareCell | null;
  /** Amount sides, on amount rows only; null when the row is absent on that side. */
  readonly amountA?: CompareAmount | null;
  readonly amountB?: CompareAmount | null;
}

export interface ComparableVersion {
  readonly number: number;
  readonly state: string;
  readonly withdrawn: boolean;
  readonly pricing: { readonly mode: string; readonly basis: string | null };
  /** valid_until, "YYYY-MM-DD", or null while unknown. */
  readonly validUntil: string | null;
  /** The stored customer view (customer_json decoded). */
  readonly customer: CustomerFacing;
}

export interface VersionComparison {
  readonly a: { readonly number: number; readonly state: string; readonly withdrawn: boolean };
  readonly b: { readonly number: number; readonly state: string; readonly withdrawn: boolean };
  readonly rows: readonly CompareRow[];
  /** Rows whose diff is not "same". */
  readonly changedRows: number;
}

const text = (value: string): CompareCell => ({ known: true, text: value });
const unk = (reason: string): CompareCell => ({ known: false, reason });
const amount = (m: Maybe<Cents>): CompareAmount => (m.known ? { known: true, cents: m.value.toString() } : { known: false, reason: CUSTOMER_UNKNOWN.price });

const sameCell = (x: CompareCell | null, y: CompareCell | null): boolean => (x === null || y === null ? x === y : x.known === y.known && (x.known ? x.text === (y as { text: string }).text : true));
const sameAmount = (x: CompareAmount | null, y: CompareAmount | null): boolean => (x === null || y === null ? x === y : x.known === y.known && (x.known ? x.cents === (y as { cents: string }).cents : true));

const SYSTEM_TEXT: Readonly<Record<string, string>> = { asphalt_shingle: "asphalt shingles", low_slope: "low-slope roof", metal: "metal roof", other: "other roof system" };

function pitchText(p: Pitch): string | null {
  if (p.kind === "exact") return `${p.rise}/12`;
  if (p.kind === "range") return `${p.low} to ${p.high}/12`;
  return null;
}

function sectionCell(s: CustomerSection): CompareCell {
  const system = s.system === null ? "roof system not recorded" : (SYSTEM_TEXT[s.system] ?? "other roof system");
  const area = s.squares.known ? `${formatSquares(s.squares.value)} squares` : s.roof !== null || s.plan !== null ? CUSTOMER_UNKNOWN.net : CUSTOMER_UNKNOWN.area;
  const pitch = s.pitch === null ? null : pitchText(s.pitch.value);
  return text(`${system}, ${area}, ${pitch === null ? "pitch not measured" : `pitch ${pitch}`}`);
}

/** Keys with an occurrence number, so two lines with the same words pair in order. */
function keyed<T>(items: readonly T[], name: (t: T) => string): Map<string, T> {
  const seen = new Map<string, number>();
  const out = new Map<string, T>();
  for (const it of items) {
    const n = (seen.get(name(it)) ?? 0) + 1;
    seen.set(name(it), n);
    out.set(`${name(it)}#${n}`, it);
  }
  return out;
}

function textRows(group: CompareGroup, a: Map<string, { label: string; cell: CompareCell }>, b: Map<string, { label: string; cell: CompareCell }>): CompareRow[] {
  const rows: CompareRow[] = [];
  for (const [k, x] of a) {
    const y = b.get(k);
    rows.push({ group, key: `${group}:${k}`, label: x.label, diff: y === undefined ? "removed" : sameCell(x.cell, y.cell) ? "same" : "changed", a: x.cell, b: y?.cell ?? null });
  }
  for (const [k, y] of b) if (!a.has(k)) rows.push({ group, key: `${group}:${k}`, label: y.label, diff: "added", a: null, b: y.cell });
  return rows;
}

const single = (group: CompareGroup, label: string, x: CompareCell, y: CompareCell): CompareRow => ({ group, key: group, label, diff: sameCell(x, y) ? "same" : "changed", a: x, b: y });

const amountRow = (group: CompareGroup, key: string, label: string, x: CompareAmount, y: CompareAmount): CompareRow => ({
  group, key, label, diff: sameAmount(x, y) ? "same" : "changed", a: null, b: null, amountA: x, amountB: y,
});

export function compareVersions(a: ComparableVersion, b: ComparableVersion): VersionComparison {
  const stateText = (v: ComparableVersion) => text(v.withdrawn ? "withdrawn" : v.state);
  const mode = (v: ComparableVersion) => text(v.pricing.basis === null ? v.pricing.mode : `${v.pricing.mode} (${v.pricing.basis})`);
  const valid = (v: ComparableVersion) => (v.validUntil === null ? unk("not set") : text(v.validUntil));
  const sections = (v: ComparableVersion) => new Map([...keyed(v.customer.sections, (s) => `${s.structureName}, ${s.name}`)].map(([k, s]) => [k, { label: `${s.structureName}, ${s.name}`, cell: sectionCell(s) }]));
  const work = (v: ComparableVersion) => {
    const lines = [...v.customer.excluded.map((e) => `${e.name}: ${e.reason}`), ...v.customer.workNotIncluded.map((w) => w.value)];
    return new Map([...keyed(lines, (l) => l)].map(([k, l]) => [k, { label: l, cell: text(l) }]));
  };
  const rows: CompareRow[] = [
    single("state", "State", stateText(a), stateText(b)),
    single("pricing", "Pricing mode", mode(a), mode(b)),
    ...textRows("section", sections(a), sections(b)),
    amountRow("base", "base", "Roof price before extras", amount(a.customer.base), amount(b.customer.base)),
  ];
  const ea = keyed(a.customer.extras, (e) => e.description.value);
  const eb = keyed(b.customer.extras, (e) => e.description.value);
  for (const [k, x] of ea) {
    const y = eb.get(k);
    const ax = amount({ known: true, value: x.amount.value });
    rows.push(y === undefined
      ? { group: "extra", key: `extra:${k}`, label: x.description.value, diff: "removed", a: null, b: null, amountA: ax, amountB: null }
      : { ...amountRow("extra", `extra:${k}`, x.description.value, ax, amount({ known: true, value: y.amount.value })) });
  }
  for (const [k, y] of eb) if (!ea.has(k)) rows.push({ group: "extra", key: `extra:${k}`, label: y.description.value, diff: "added", a: null, b: null, amountA: null, amountB: amount({ known: true, value: y.amount.value }) });
  rows.push(amountRow("total", "total", "Total", amount(a.customer.total), amount(b.customer.total)));
  rows.push(...textRows("workNotIncluded", work(a), work(b)));
  rows.push(single("validUntil", "Price valid until", valid(a), valid(b)));
  const head = (v: ComparableVersion) => ({ number: v.number, state: v.state, withdrawn: v.withdrawn });
  return { a: head(a), b: head(b), rows, changedRows: rows.filter((r) => r.diff !== "same").length };
}

/** The comparison for a role that may not read customer amounts: every amount is dropped, each row keeps whether it changed. */
export function withoutCompareAmounts(c: VersionComparison): VersionComparison {
  return { ...c, rows: c.rows.map(({ amountA: _a, amountB: _b, ...r }) => r) };
}
