// T15 work order (rooftec.work-order/1): the crew's job sheet, JSON on screen. It holds quantities, never money
// (Crew sees no money anywhere). Pure: sibling imports only.
//
// Money scan (deviation from the plan's SQL regexp, which also matches words such as "separate" and "accurate"):
// refuse money KEYS, any "$" in a string, any bigint, and any number other than the two version numbers.
import { canonicalJson, fromCanonical } from "./canonical";
import { type IsoDay, isIsoDay } from "./clocks";

export const WORK_ORDER_SCHEMA = "rooftec.work-order/1";
/** The S36 slot: terms stay with counsel or the CPA; pending. */
export const WORK_ORDER_COUNSEL_SLOT = "S36 terms: counsel or CPA";

/**
 * The work order's fixed lines, each with a word key (A10; the Spanish words are A39a's). A fixed line is wording the
 * app writes, not text a person typed: typed text stays as typed and is never translated, and an unknown stays the word
 * "unknown" in either language, never 0. The keys are stable; the English is the stored text.
 */
export const WORK_ORDER_WORDS = {
  "workorder.counsel_slot": WORK_ORDER_COUNSEL_SLOT,
  "workorder.unknown": "unknown",
  "workorder.unit_not_set": "unit not set",
  "workorder.address_not_recorded": "address not recorded",
} as const;
export type WorkOrderWordKey = keyof typeof WORK_ORDER_WORDS;
export interface WorkOrderFixedLine {
  readonly key: WorkOrderWordKey;
  /** The stored text, as it reads in the work order. */
  readonly text: string;
  /** Where it sits, for example "sections[0].squares". */
  readonly path: string;
}

export interface WorkOrderSection { readonly name: string; readonly system: string | null; readonly squares: string }
export interface WorkOrderMaterial { readonly line: string; readonly sku: string | null; readonly unit: string; readonly quantity: string }

export interface WorkOrderContent {
  readonly schema: typeof WORK_ORDER_SCHEMA;
  readonly number: number;
  readonly contractVersionNumber: number;
  readonly property: string;
  readonly sections: readonly WorkOrderSection[];
  readonly materials: readonly WorkOrderMaterial[];
  readonly dates: { readonly startsOn: IsoDay | null; readonly endsOn: IsoDay | null };
  readonly notes: readonly string[];
  readonly counselSlot: string;
}

export const MONEY_KEY = /(cents|price|cost|total|rate|margin|amount|balance|paid|due)/i;

/** A money key, a "$", a bigint or a stray number in a work order. `path` names where. */
export class WorkOrderMoneyError extends TypeError {
  readonly path: string;
  constructor(path: string, why: string) {
    super(`${path}: ${why}; a work order holds no money`);
    this.name = "WorkOrderMoneyError";
    this.path = path;
  }
}

const NUMBER_PATHS: readonly string[] = ["value.number", "value.contractVersionNumber"];

function scan(v: unknown, path: string): void {
  switch (typeof v) {
    case "bigint":
      throw new WorkOrderMoneyError(path, "a bigint");
    case "number":
      if (!NUMBER_PATHS.includes(path)) throw new WorkOrderMoneyError(path, "a number");
      return;
    case "string":
      if (v.includes("$")) throw new WorkOrderMoneyError(path, 'a "$"');
      return;
    case "object":
      if (v === null) return;
      if (Array.isArray(v)) {
        v.forEach((x: unknown, i) => scan(x, `${path}[${i}]`));
        return;
      }
      for (const [k, x] of Object.entries(v)) {
        if (MONEY_KEY.test(k)) throw new WorkOrderMoneyError(`${path}.${k}`, "a money key");
        scan(x, `${path}.${k}`);
      }
      return;
    default:
  }
}

const text = (s: unknown, what: string, max: number, optional = false): string => {
  if (typeof s !== "string") throw new TypeError(`${what} must be text`);
  const t = s.normalize("NFC").trim();
  if (t.length === 0 && !optional) throw new RangeError(`${what} must not be empty`);
  if (t.length > max) throw new RangeError(`${what} is longer than ${max} characters`);
  return t;
};
const versionNo = (n: unknown, what: string, max: number): number => {
  if (typeof n !== "number" || n % 1 !== 0 || n < 1 || n > max) throw new RangeError(`${what} must be a whole number from 1 to ${max}`);
  return n;
};
const SQUARES = /^(\d{1,6}\.\d{2}|unknown( \([^()]{1,60}\))?)$/;
const QUANTITY = /^(\d{1,9}|unknown( \([^()]{1,60}\))?)$/;
const pattern = (s: string, re: RegExp, what: string): string => {
  if (!re.test(s)) throw new RangeError(`${what} is not a valid value: "${s}"`);
  return s;
};
const day = (d: unknown, what: string): IsoDay | null => {
  if (d === null) return null;
  if (!isIsoDay(d)) throw new RangeError(`${what} is not a day`);
  return d;
};

/** Validates, NFC-normalizes and trims, and returns the frozen content. */
export function workOrderContent(i: Omit<WorkOrderContent, "schema" | "counselSlot">): WorkOrderContent {
  if (i.sections.length > 100) throw new RangeError("a work order has at most 100 sections");
  if (i.materials.length > 100) throw new RangeError("a work order has at most 100 material lines");
  if (i.notes.length > 20) throw new RangeError("a work order has at most 20 notes");
  const startsOn = day(i.dates.startsOn, "startsOn");
  const endsOn = day(i.dates.endsOn, "endsOn");
  if (startsOn !== null && endsOn !== null && startsOn > endsOn) throw new RangeError("startsOn is after endsOn");
  const c: WorkOrderContent = {
    schema: WORK_ORDER_SCHEMA,
    number: versionNo(i.number, "number", 100),
    contractVersionNumber: versionNo(i.contractVersionNumber, "contractVersionNumber", 1_000_000),
    property: text(i.property, "property", 300),
    sections: i.sections.map((s, n) => ({
      name: text(s.name, `sections[${n}].name`, 200),
      system: s.system === null ? null : text(s.system, `sections[${n}].system`, 200),
      squares: pattern(text(s.squares, `sections[${n}].squares`, 80), SQUARES, `sections[${n}].squares`),
    })).map((s) => Object.freeze(s)),
    materials: i.materials.map((m, n) => ({
      line: text(m.line, `materials[${n}].line`, 200),
      sku: m.sku === null ? null : text(m.sku, `materials[${n}].sku`, 100),
      unit: text(m.unit, `materials[${n}].unit`, 40),
      quantity: pattern(text(m.quantity, `materials[${n}].quantity`, 80), QUANTITY, `materials[${n}].quantity`),
    })).map((m) => Object.freeze(m)),
    dates: Object.freeze({ startsOn, endsOn }),
    notes: i.notes.map((n, k) => text(n, `notes[${k}]`, 500)),
    counselSlot: WORK_ORDER_COUNSEL_SLOT,
  };
  Object.freeze(c.sections);
  Object.freeze(c.materials);
  Object.freeze(c.notes);
  return Object.freeze(c);
}

/** The fixed lines a work order holds, each with its word key, in reading order. Typed text is never one. */
export function workOrderFixedLines(c: WorkOrderContent): readonly WorkOrderFixedLine[] {
  const out: WorkOrderFixedLine[] = [];
  const unknownWord = /^unknown( \([^()]{1,60}\))?$/;
  if (c.property === WORK_ORDER_WORDS["workorder.address_not_recorded"]) out.push({ key: "workorder.address_not_recorded", text: c.property, path: "property" });
  c.sections.forEach((s, n) => {
    if (unknownWord.test(s.squares)) out.push({ key: "workorder.unknown", text: s.squares, path: `sections[${n}].squares` });
  });
  c.materials.forEach((m, n) => {
    if (m.unit === WORK_ORDER_WORDS["workorder.unit_not_set"]) out.push({ key: "workorder.unit_not_set", text: m.unit, path: `materials[${n}].unit` });
    if (unknownWord.test(m.quantity)) out.push({ key: "workorder.unknown", text: m.quantity, path: `materials[${n}].quantity` });
  });
  out.push({ key: "workorder.counsel_slot", text: c.counselSlot, path: "counselSlot" });
  return out;
}

/** The canonical text, after the money scan. */
export function encodeWorkOrder(c: WorkOrderContent): string {
  scan(c, "value");
  return canonicalJson(c);
}

const KEYS = ["contractVersionNumber", "counselSlot", "dates", "materials", "notes", "number", "property", "schema", "sections"];
const exact = (o: unknown, keys: readonly string[], what: string): Record<string, unknown> => {
  if (o === null || typeof o !== "object" || Array.isArray(o)) throw new TypeError(`${what} must be an object`);
  const got = Object.keys(o).sort();
  if (got.length !== keys.length || got.some((k, n) => k !== [...keys].sort()[n])) throw new TypeError(`${what} has the wrong keys`);
  return o as Record<string, unknown>;
};
const list = (v: unknown, what: string): readonly unknown[] => {
  if (!Array.isArray(v)) throw new TypeError(`${what} must be a list`);
  return v as readonly unknown[];
};

/** Strict: exact keys, schema tag, types, the money scan, and the text is the canonical text of what it decodes to. */
export function decodeWorkOrder(raw: string): WorkOrderContent {
  let parsed: unknown;
  try {
    parsed = fromCanonical(raw);
  } catch (e) {
    throw e instanceof TypeError ? e : new TypeError("not a work order: the text is not valid JSON");
  }
  scan(parsed, "value");
  const o = exact(parsed, KEYS, "work order");
  if (o.schema !== WORK_ORDER_SCHEMA) throw new TypeError("not a rooftec.work-order/1 document");
  if (o.counselSlot !== WORK_ORDER_COUNSEL_SLOT) throw new TypeError("the counsel slot is not the S36 slot");
  if (typeof o.number !== "number" || typeof o.contractVersionNumber !== "number") throw new TypeError("version numbers must be numbers");
  if (typeof o.property !== "string") throw new TypeError("property must be text");
  const dates = exact(o.dates, ["endsOn", "startsOn"], "dates");
  const str = (v: unknown, w: string): string => {
    if (typeof v !== "string") throw new TypeError(`${w} must be text`);
    return v;
  };
  const opt = (v: unknown, w: string): string | null => (v === null ? null : str(v, w));
  const c = workOrderContent({
    number: o.number,
    contractVersionNumber: o.contractVersionNumber,
    property: o.property,
    sections: list(o.sections, "sections").map((s, n) => {
      const r = exact(s, ["name", "squares", "system"], `sections[${n}]`);
      return { name: str(r.name, "name"), system: opt(r.system, "system"), squares: str(r.squares, "squares") };
    }),
    materials: list(o.materials, "materials").map((m, n) => {
      const r = exact(m, ["line", "quantity", "sku", "unit"], `materials[${n}]`);
      return { line: str(r.line, "line"), sku: opt(r.sku, "sku"), unit: str(r.unit, "unit"), quantity: str(r.quantity, "quantity") };
    }),
    dates: { startsOn: opt(dates.startsOn, "startsOn"), endsOn: opt(dates.endsOn, "endsOn") },
    notes: list(o.notes, "notes").map((n) => str(n, "note")),
  });
  if (canonicalJson(c) !== raw) throw new TypeError("the text is not the canonical text of this work order");
  return c;
}
