import {
  CONTRACT_PAPER_SCHEMA,
  CONTRACT_SCHEMA,
  type ContractDocument,
  EXECUTION_SCHEMA,
  type ExecutionRecord,
  NOTICE_SCHEMA,
  type NoticeDocument,
} from "./agreement-document";
import { CHANGE_ORDER_MAX_LINES, CHANGE_ORDER_SCHEMA, CHANGE_ORDER_TERMS, type ChangeOrderDocument } from "./change-order-document";
import { isIsoDay } from "./clocks";
import { COUNT_KINDS, EDGE_KINDS, ROOF_SYSTEMS } from "./measurement";
import {
  CREDIT_MEMO_SCHEMA,
  type CreditMemoDocument,
  INVOICE_SCHEMA,
  type InvoiceDocument,
  LIEN_WAIVER_LINE,
  type PaymentDocument,
  RECEIPT_SCHEMA,
  type ReceiptDocument,
} from "./payment-document";
import { INSTALLMENT_KINDS } from "./payments";
import { PACKAGE_UNITS, RECIPE_LINE_KEYS } from "./recipe";
import { CUSTOMER_SCHEMA, CUSTOMER_UNKNOWN, type CustomerFacing, type QuoteSnapshot, SNAPSHOT_SCHEMA, frozenCopy } from "./quote";
import { type CustomerDocument, DOCUMENT_SCHEMA, TAXES_TERM } from "./quote-document";

// Canonical JSON (T12): the stored text of a version's snapshot, customer view and document, and the input to
// the server's SHA-256 (the domain never hashes; it imports nothing outside itself). Keys are sorted by UTF-16
// code unit, with no whitespace; a bigint is {"$n":"<decimal>"}; only safe integers, strings, booleans and
// null are kept, and floats, functions, symbols, class instances and "$" keys are refused, so the same value
// always gives the same text on every Node version, time zone and locale.

export type CanonicalValue = null | boolean | number | string | readonly CanonicalValue[] | { readonly [key: string]: CanonicalValue };

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function assertKey(key: string, path: string): void {
  if (key.startsWith("$") || key === "__proto__") throw new TypeError(`${path}.${key}: a key starting with "$" (or __proto__) has no canonical form`);
}

/** The canonical value of plain data. An undefined property is left out; undefined anywhere else is refused. */
export function toCanonical(v: unknown, path = "value"): CanonicalValue {
  switch (typeof v) {
    case "bigint":
      return { $n: v.toString() };
    case "string":
    case "boolean":
      return v;
    case "number":
      if (!Number.isSafeInteger(v)) throw new TypeError(`${path}: ${String(v)} is not a safe integer; canonical JSON holds no floats`);
      return v === 0 ? 0 : v;
    case "object": {
      if (v === null) return null;
      if (Array.isArray(v)) {
        return v.map((x: unknown, i) => {
          if (x === undefined) throw new TypeError(`${path}[${i}] is undefined`);
          return toCanonical(x, `${path}[${i}]`);
        });
      }
      const proto: unknown = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new TypeError(`${path}: a class instance has no canonical form`);
      const out: Record<string, CanonicalValue> = {};
      for (const [key, x] of Object.entries(v)) {
        assertKey(key, path);
        if (x !== undefined) out[key] = toCanonical(x, `${path}.${key}`);
      }
      return out;
    }
    default:
      throw new TypeError(`${path}: a ${typeof v} has no canonical form`);
  }
}

function write(v: CanonicalValue): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${(v as readonly CanonicalValue[]).map(write).join(",")}]`;
  const record = v as { readonly [key: string]: CanonicalValue };
  // The default sort compares UTF-16 code units.
  return `{${Object.keys(record)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${write(record[k] ?? null)}`)
    .join(",")}}`;
}

/** The canonical text: sorted keys, no whitespace. */
export function canonicalJson(v: unknown): string {
  return write(toCanonical(v));
}

const DECIMAL = /^-?(0|[1-9]\d*)$/;

function revive(v: unknown, path: string): unknown {
  if (typeof v === "number" && !Number.isSafeInteger(v)) throw new TypeError(`${path}: ${String(v)} is not a safe integer`);
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x: unknown, i) => revive(x, `${path}[${i}]`));
  const record = v as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.includes("$n")) {
    const text = record.$n;
    if (keys.length !== 1 || typeof text !== "string" || !DECIMAL.test(text)) throw new TypeError(`${path}: a malformed {"$n"} number`);
    return BigInt(text);
  }
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    assertKey(key, path);
    out[key] = revive(record[key], `${path}.${key}`);
  }
  return out;
}

/** Parses canonical text, turning each {"$n": "<decimal>"} back into a bigint. */
export function fromCanonical(text: string): unknown {
  return revive(JSON.parse(text) as unknown, "value");
}

/** The input to the idempotency request hash: the request body's canonical text. Validate the body first: a float is refused. */
export function requestFingerprint(body: unknown): string {
  return canonicalJson(body);
}

// ---------- strict decoders: exact keys, the schema tag, measured or entered labels only, every id

type Check = (v: unknown, path: string) => void;

const fail = (path: string, what: string): never => {
  throw new TypeError(`${path}: ${what}`);
};

function shape(v: unknown, path: string, fields: Readonly<Record<string, Check>>, optional: Readonly<Record<string, Check>> = {}): Record<string, unknown> {
  if (!isRecord(v)) return fail(path, "not an object");
  for (const k of Object.keys(v)) if (!(k in fields) && !(k in optional)) fail(`${path}.${k}`, "unexpected key");
  for (const [k, check] of Object.entries(fields)) {
    if (!(k in v)) fail(`${path}.${k}`, "missing");
    check(v[k], `${path}.${k}`);
  }
  for (const [k, check] of Object.entries(optional)) if (k in v) check(v[k], `${path}.${k}`);
  return v;
}

const obj =
  (fields: Readonly<Record<string, Check>>, optional: Readonly<Record<string, Check>> = {}): Check =>
  (v, p) => {
    shape(v, p, fields, optional);
  };
const str: Check = (v, p) => {
  if (typeof v !== "string") fail(p, "not text");
};
const id: Check = (v, p) => {
  if (typeof v !== "string" || v.trim() === "") fail(p, "missing id");
};
const big: Check = (v, p) => {
  if (typeof v !== "bigint") fail(p, "not a whole number");
};
const int: Check = (v, p) => {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) fail(p, "not a whole number");
};
const bool: Check = (v, p) => {
  if (typeof v !== "boolean") fail(p, "not true or false");
};
const any: Check = () => undefined;
const nullable =
  (check: Check): Check =>
  (v, p) => {
    if (v !== null) check(v, p);
  };
const oneOf =
  (...values: readonly unknown[]): Check =>
  (v, p) => {
    if (!values.includes(v)) fail(p, `not one of ${values.map(String).join(", ")}`);
  };
const listOf =
  (check: Check): Check =>
  (v, p) => {
    if (!Array.isArray(v)) return fail(p, "not a list");
    v.forEach((x: unknown, i) => check(x, `${p}[${i}]`));
  };
/** An object whose keys come from `keys`; with `all`, every one of them must be present. */
const keyed =
  (keys: readonly string[], check: Check, all = false): Check =>
  (v, p) => {
    if (!isRecord(v)) return fail(p, "not an object");
    for (const k of Object.keys(v)) {
      if (!keys.includes(k)) fail(`${p}.${k}`, "unexpected key");
      check(v[k], `${p}.${k}`);
    }
    if (all) for (const k of keys) if (!(k in v)) fail(`${p}.${k}`, "missing");
  };
const CUSTOMER_LABELS = ["measured", "entered"] as const;
const labeled =
  (labels: readonly string[], value: Check): Check =>
  (v, p) => {
    shape(v, p, { label: oneOf(...labels), value, source: str, at: str });
  };
const customerValue = (value: Check) => labeled(CUSTOMER_LABELS, value);
const enteredValue = (value: Check) => labeled(["entered"], value);
const maybe =
  (value: Check, reason: Check = str): Check =>
  (v, p) => {
    if (isRecord(v) && v.known === true) shape(v, p, { known: any, value });
    else shape(v, p, { known: oneOf(false), reason });
  };

const pitch: Check = (v, p) => {
  const kind = isRecord(v) ? v.kind : undefined;
  if (kind === "exact") shape(v, p, { kind: any, rise: str });
  else if (kind === "range") shape(v, p, { kind: any, low: str, high: str, highInclusive: bool });
  else if (kind === "unknown") shape(v, p, { kind: any });
  else fail(p, "not a pitch");
};
const planArea = obj({ kind: oneOf("plan"), sqFt: str }, { edge: oneOf("walls", "drip_line") });
const MEASURED_KINDS: readonly string[] = [...EDGE_KINDS, ...COUNT_KINDS];

const section: Check = (v, p) => {
  const s = shape(
    v,
    p,
    {
      id,
      structureId: id,
      name: str,
      excluded: nullable(obj({ reason: str })),
      system: nullable(oneOf(...ROOF_SYSTEMS)),
      stories: nullable(int),
      layers: nullable(int),
      pitch: nullable(customerValue(pitch)),
      roof: nullable(customerValue(big)),
      plan: nullable(customerValue(planArea)),
      measurementIds: listOf(id),
      revision: int,
    },
    { roofIncludesWaste: bool, roofWholeRoofStudio: bool, uncertainty: keyed(["roof_area", "plan_area"], str) },
  );
  const present = (s.roof === null ? 0 : 1) + (s.plan === null ? 0 : 1);
  if ((s.measurementIds as readonly unknown[]).length < present) fail(`${p}.measurementIds`, "an area has no measurement id");
};

const structure: Check = (v, p) => {
  const s = shape(
    v,
    p,
    {
      id,
      name: str,
      kind: oneOf("house", "detached_garage", "other"),
      edges: keyed(EDGE_KINDS, nullable(customerValue(big)), true),
      counts: keyed(COUNT_KINDS, nullable(customerValue(big)), true),
      revision: int,
    },
    { measurementIds: keyed(MEASURED_KINDS, id), includesWaste: listOf(oneOf(...EDGE_KINDS)), uncertainty: keyed(MEASURED_KINDS, str) },
  );
  const ids = (s.measurementIds ?? {}) as Record<string, unknown>;
  for (const [group, kinds] of [
    ["edges", EDGE_KINDS],
    ["counts", COUNT_KINDS],
  ] as const) {
    const values = s[group] as Record<string, unknown>;
    for (const k of kinds) if (values[k] !== null && ids[k] === undefined) fail(`${p}.measurementIds.${k}`, "missing id");
  }
};

const event: Check = (v, p) => {
  const kind = isRecord(v) ? v.kind : undefined;
  if (kind === "observed") shape(v, p, { id, seq: big, kind: any, cents: big, source: str, observedAtMs: big, storeRef: nullable(str) });
  else if (kind === "marked_stale" || kind === "marked_unavailable" || kind === "restored_default") shape(v, p, { id, seq: big, kind: any, reason: str, enteredAtMs: big });
  else if (kind === "refresh_attempt") shape(v, p, { id, seq: big, kind: any, outcome: oneOf("failed", "no_permitted_source"), enteredAtMs: big });
  else fail(p, "not a price event");
};

const product = obj({
  productId: id,
  sku: nullable(str),
  name: str,
  packageUnit: oneOf(...PACKAGE_UNITS),
  coverage: nullable(str),
  coverageSource: nullable(str),
  revision: int,
  events: listOf(event),
});

const tolerance: Check = (v, p) => {
  if (isRecord(v) && "percentOfSloped" in v) shape(v, p, { percentOfSloped: big });
  else shape(v, p, { sqFt: str });
};

/** Every EngineSettings key: a key added to the settings fails here until the decoder knows it. */
const settings = obj({
  version: str,
  laborRates: obj({ perSquare: big, addOnPerSquare: big, schedule: obj({ threshold: str, firstBandUpper: nullable(obj({ rise: str, inclusive: bool })) }) }),
  basePerSquare: obj({ cash: big, insurance: big }),
  pitchAddOnPerSquare: nullable(big),
  addOnThreshold: str,
  billableBasis: oneOf("net-2dp"),
  waste: nullable(big),
  durationSqFtPerBundle: str,
  twoModeTolerance: nullable(tolerance),
  staleAfterHours: nullable(big),
  productLine: str,
  storeLabel: str,
  storeRef: nullable(str),
  overhead: nullable(big),
  margin: nullable(big),
  marginFloor: nullable(big),
  overheadOverrideMax: nullable(big),
  excise: nullable(obj({ rate: big, includeInBase: bool })),
  priceHoldDays: nullable(big),
  escalationRule: oneOf(null),
  hiddenConditions: oneOf(null),
});

const pricing: Check = (v, p) => {
  const mode = isRecord(v) ? v.mode : undefined;
  if (mode === "direct-rate") shape(v, p, { mode: any, basis: oneOf("cash", "insurance") });
  else if (mode === "cost-derived") shape(v, p, { mode: any });
  else if (mode === "final-entered") shape(v, p, { mode: any, total: enteredValue(big) });
  else fail(p, "not a pricing mode");
};

const extra = obj({ description: enteredValue(str), amount: enteredValue(big) });

const choices = obj({
  pricing,
  laborOverrides: listOf(obj({ sectionId: id, amount: enteredValue(big), reason: str })),
  steepAddOns: listOf(obj({ sectionId: id, perSquare: enteredValue(big), reason: str })),
  overheadOverride: nullable(obj({ percent: enteredValue(big), reason: str })),
  extras: listOf(extra),
  workNotIncluded: listOf(enteredValue(str)),
});

const snapshot = obj({
  schema: oneOf(SNAPSHOT_SCHEMA),
  meta: obj({ projectId: id, propertyId: id, optionId: id, number: int, supersedesId: nullable(id) }),
  settings,
  pricedAtMs: big,
  recipe: obj({ id: str, version: str }),
  sections: listOf(section),
  structures: listOf(structure),
  products: keyed(RECIPE_LINE_KEYS, product),
  choices,
});

// The customer view carries no provenance (C.2): each value keeps its label with a blank source and time, an
// unknown carries only a CUSTOMER_UNKNOWN text, and a known price is above zero.
const bareValue =
  (labels: readonly string[], value: Check): Check =>
  (v, p) => {
    shape(v, p, { label: oneOf(...labels), value, source: oneOf(""), at: oneOf("") });
  };
const bareCustomer = (value: Check) => bareValue(CUSTOMER_LABELS, value);
const bareEntered = (value: Check) => bareValue(["entered"], value);
const positive: Check = (v, p) => {
  if (typeof v !== "bigint" || v <= 0n) fail(p, "not a whole number above zero");
};
const customerPrice = maybe(positive, oneOf(CUSTOMER_UNKNOWN.price));

const customer = obj({
  schema: oneOf(CUSTOMER_SCHEMA),
  sections: listOf(
    obj({
      structureName: str,
      name: str,
      system: nullable(oneOf(...ROOF_SYSTEMS)),
      squares: maybe(big, oneOf(CUSTOMER_UNKNOWN.area, CUSTOMER_UNKNOWN.net)),
      roof: nullable(bareCustomer(big)),
      plan: nullable(bareCustomer(planArea)),
      pitch: nullable(bareCustomer(pitch)),
    }),
  ),
  excluded: listOf(obj({ name: str, reason: str })),
  extras: listOf(obj({ description: bareEntered(str), amount: bareEntered(positive) })),
  base: customerPrice,
  total: customerPrice,
  workNotIncluded: listOf(bareEntered(str)),
  priceFrom: listOf(bareCustomer(any)),
});

const line = obj({ name: str, value: str });
const document = obj({
  schema: oneOf(DOCUMENT_SCHEMA),
  heading: obj({ company: str, title: str, version: str, reference: str, dated: nullable(str), property: nullable(str), preparedFor: nullable(str) }),
  sections: listOf(obj({ name: str, system: str, squares: nullable(line), areaRecorded: bool, pitch: nullable(line) })),
  extras: listOf(line),
  price: obj({ roof: nullable(line), total: nullable(line) }),
  workNotIncluded: listOf(str),
  terms: listOf(str),
});

// The agreement's documents (T13): exact keys, the schema tag, and every hash in lowercase hex.
const sha: Check = (v, p) => {
  if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) fail(p, "not a SHA-256 in lowercase hex");
};
const contractor = obj({ legalName: str, address: str, cityLicense: str, exciseLicense: str }, { signature: str });
const contract = obj({
  schema: oneOf(CONTRACT_SCHEMA),
  contractor,
  heading: obj({ title: str, agreementId: id, versionNumber: str, quoteSha256: sha, rulesPack: str }),
  parties: obj({ property: str, signers: listOf(obj({ name: str, relationship: str })), ownerCheck: str }),
  scope: obj({ sections: listOf(str), extras: listOf(str), roof: nullable(str), price: str, workNotIncluded: listOf(str) }),
  terms: listOf(str),
  footer: str,
});
const notice = obj({
  schema: oneOf(NOTICE_SCHEMA),
  contractor,
  agreementId: id,
  versionNumber: str,
  clauses: listOf(str),
  statutory: str,
  rulesPack: str,
  footer: str,
});
const executionSigner = obj({
  name: str,
  relationship: str,
  method: str,
  mode: oneOf("manual", "live"),
  signedAt: str,
  acknowledgedAt: str,
  returnedFile: str,
  eRecordsConsent: str,
});
const execution = obj({
  schema: oneOf(EXECUTION_SCHEMA),
  contractor,
  reference: obj({ agreementId: id, versionNumber: str, quoteSha256: sha, contractSha256: sha, noticeSha256: sha, paperOfRecord: str }),
  signers: listOf(executionSigner),
  oralNotice: str,
  countersigner: str,
  executedAt: str,
  clocks: listOf(str),
  rulesPack: str,
  footer: str,
});

// T14 payment documents: exact keys, the schema tag, positive amounts, and days as YYYY-MM-DD.
const day: Check = (v, p) => {
  if (!isIsoDay(v)) fail(p, "not a YYYY-MM-DD day");
};
const positiveCents: Check = (v, p) => {
  if (typeof v !== "bigint") return fail(p, "not a whole number");
  if (v <= 0n) fail(p, "not more than 0");
};
const nonNegativeCents: Check = (v, p) => {
  if (typeof v !== "bigint") return fail(p, "not a whole number");
  if (v < 0n) fail(p, "less than 0");
};
const installment = oneOf(...INSTALLMENT_KINDS);
const lienWaiver = oneOf("none", "progress", "final");
const invoiceShape = obj({
  schema: oneOf(INVOICE_SCHEMA),
  contractor,
  number: oneOf(null),
  issuedOn: day,
  customer: str,
  property: str,
  installment,
  dueUpon: str,
  lienWaiver,
  amounts: obj({ contract: positiveCents, paidToDate: nonNegativeCents, dueNow: positiveCents }, { credits: positiveCents }),
  terms: listOf(str),
});
const invoice: Check = (v, p) => {
  invoiceShape(v, p);
  const d = v as InvoiceDocument;
  const a = d.amounts;
  if (a.paidToDate + (a.credits ?? 0n) + a.dueNow > a.contract) fail(`${p}.amounts`, "paid to date, credits and due now exceed the contract");
  // The same rule as buildInvoice: a waiver point fits its installment, and the terms follow from the point.
  const fits = d.lienWaiver === "none" || (d.installment === "progress" && d.lienWaiver === "progress") || (d.installment === "final" && d.lienWaiver === "final");
  if (!fits) fail(`${p}.lienWaiver`, "lien waiver point does not fit the installment");
  const terms = d.lienWaiver === "none" ? [TAXES_TERM] : [TAXES_TERM, LIEN_WAIVER_LINE];
  if (d.terms.length !== terms.length || d.terms.some((t, i) => t !== terms[i])) fail(`${p}.terms`, "terms do not match the lien waiver point");
};
const receiptShape = obj({
  schema: oneOf(RECEIPT_SCHEMA),
  contractor,
  number: oneOf(null),
  receivedOn: day,
  customer: str,
  property: str,
  installment,
  tender: nullable(str),
  amounts: obj({ received: positiveCents, paidToDate: nonNegativeCents, remaining: nonNegativeCents }, { credits: positiveCents, overpaid: positiveCents }),
});
const receipt: Check = (v, p) => {
  receiptShape(v, p);
  const a = (v as ReceiptDocument).amounts;
  if (a.received > a.paidToDate) fail(`${p}.amounts`, "received exceeds paid to date");
  if (a.remaining > 0n && a.overpaid !== undefined) fail(`${p}.amounts`, "remaining and overpaid are both positive");
};
const creditMemo = obj({
  schema: oneOf(CREDIT_MEMO_SCHEMA),
  contractor,
  number: oneOf(null),
  issuedOn: day,
  customer: str,
  corrects: obj({ issuedOn: day, installment }),
  amount: positiveCents,
  reason: str,
});

/** Decodes stored text strictly: its shape, then that it is exactly the canonical text of what it decodes to. */
function decode(text: string, check: Check, what: string): unknown {
  const value = fromCanonical(text);
  check(value, what);
  if (canonicalJson(value) !== text) throw new TypeError(`${what}: not in canonical form`);
  return frozenCopy(value);
}

export function snapshotToCanonical(s: QuoteSnapshot): string {
  if (s.schema !== SNAPSHOT_SCHEMA) throw new TypeError(`Not a quote snapshot: ${String(s.schema)}`);
  return canonicalJson(s);
}

/** The stored snapshot, decoded strictly and frozen again. */
export function snapshotFromCanonical(text: string): QuoteSnapshot {
  return decode(text, snapshot, "snapshot") as QuoteSnapshot;
}

export function customerToCanonical(c: CustomerFacing): string {
  if (c.schema !== CUSTOMER_SCHEMA) throw new TypeError(`Not a customer view: ${String(c.schema)}`);
  return canonicalJson(c);
}

export function customerFromCanonical(text: string): CustomerFacing {
  return decode(text, customer, "customer") as CustomerFacing;
}

export function documentToCanonical(d: CustomerDocument): string {
  if (d.schema !== DOCUMENT_SCHEMA) throw new TypeError(`Not a customer document: ${String(d.schema)}`);
  return canonicalJson(d);
}

/** The stored document, decoded strictly and branded again: only a document this module checked becomes one. */
export function documentFromCanonical(text: string): CustomerDocument {
  return decode(text, document, "document") as CustomerDocument;
}

export function contractToCanonical(d: ContractDocument): string {
  if (d.schema !== CONTRACT_SCHEMA) throw new TypeError(`Not a contract: ${String(d.schema)}`);
  return canonicalJson(d);
}

/**
 * The stored contract, decoded strictly and branded again. A /2 contract (A33b2) is the typed contract plus its printed `paper`: it
 * decodes to the typed contract (schema /1), so every reader that wants the contractor block reads either shape.
 */
export function contractFromCanonical(text: string): ContractDocument {
  const value = fromCanonical(text);
  if (isRecord(value) && value.schema === CONTRACT_PAPER_SCHEMA) {
    const { paper, ...rest } = value;
    if (!isRecord(paper)) fail("contract.paper", "missing");
    const typed = { ...rest, schema: CONTRACT_SCHEMA };
    contract(typed, "contract");
    if (canonicalJson(value) !== text) throw new TypeError("contract: not in canonical form");
    return frozenCopy(typed) as ContractDocument;
  }
  return decode(text, contract, "contract") as ContractDocument;
}

export function noticeToCanonical(d: NoticeDocument): string {
  if (d.schema !== NOTICE_SCHEMA) throw new TypeError(`Not a notice of cancellation: ${String(d.schema)}`);
  return canonicalJson(d);
}

/** The stored notice of cancellation, decoded strictly and branded again. */
export function noticeFromCanonical(text: string): NoticeDocument {
  return decode(text, notice, "notice") as NoticeDocument;
}

export function executionRecordToCanonical(d: ExecutionRecord): string {
  if (d.schema !== EXECUTION_SCHEMA) throw new TypeError(`Not an execution record: ${String(d.schema)}`);
  return canonicalJson(d);
}

/** The stored execution record, decoded strictly and branded again. */
export function executionRecordFromCanonical(text: string): ExecutionRecord {
  return decode(text, execution, "execution record") as ExecutionRecord;
}

export function paymentDocumentToCanonical(d: PaymentDocument): string {
  if (d.schema !== INVOICE_SCHEMA && d.schema !== RECEIPT_SCHEMA && d.schema !== CREDIT_MEMO_SCHEMA) {
    throw new TypeError(`Not a payment document: ${String((d as { schema?: unknown }).schema)}`);
  }
  return canonicalJson(d);
}

/** The stored invoice, decoded strictly. */
export function invoiceFromJson(text: string): InvoiceDocument {
  return decode(text, invoice, "invoice") as InvoiceDocument;
}

/** The stored receipt, decoded strictly. */
export function receiptFromJson(text: string): ReceiptDocument {
  return decode(text, receipt, "receipt") as ReceiptDocument;
}

/** The stored credit memo, decoded strictly. */
export function creditMemoFromJson(text: string): CreditMemoDocument {
  return decode(text, creditMemo, "credit memo") as CreditMemoDocument;
}

// T15 change order: exact keys, the schema tag, a null number, positive totals with old + change = next, and lines
// (when given) that are non-zero and add up to the change. The check is built when called, so the import cycle
// with change-order-document (which imports changeOrderToCanonical) never reads a constant before it exists.
function changeOrderCheck(): Check {
  const nonZeroCents: Check = (v, p) => {
    if (typeof v !== "bigint") return fail(p, "not a whole number");
    if (v === 0n) fail(p, "is 0");
  };
  const shapeCheck = obj({
    schema: oneOf(CHANGE_ORDER_SCHEMA),
    contractor,
    number: oneOf(null),
    customer: str,
    property: str,
    changeTo: obj({
      agreementOn: day,
      versionNumber: (v, p) => {
        if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1) fail(p, "not a version number");
      },
    }),
    reason: str,
    lines: listOf(obj({ text: str, cents: nonZeroCents })),
    scope: listOf(str),
    totals: obj({ old: nullable(positiveCents), change: nullable(big), next: nullable(positiveCents) }),
    workNotIncluded: listOf(str),
    validUntil: nullable(day),
    terms: listOf(str),
  });
  return (v, p) => {
    shapeCheck(v, p);
    const d = v as ChangeOrderDocument;
    const t = d.totals;
    if ((t.old === null || t.next === null) !== (t.change === null)) fail(`${p}.totals`, "change is unknown exactly when old or new total is unknown");
    if (t.old !== null && t.change !== null && t.next !== null && t.old + t.change !== t.next) fail(`${p}.totals`, "old plus change is not the new total");
    if (d.lines.length > CHANGE_ORDER_MAX_LINES) fail(`${p}.lines`, "too many lines");
    if (d.lines.length > 0 && d.lines.reduce((a, l) => a + l.cents, 0n) !== d.totals.change && d.totals.change !== null) fail(`${p}.lines`, "lines do not add up to the change");
    if (d.terms.length !== 1 || d.terms[0] !== CHANGE_ORDER_TERMS) fail(`${p}.terms`, "terms are not the change order terms");
  };
}

export function changeOrderToCanonical(d: ChangeOrderDocument): string {
  if (d.schema !== CHANGE_ORDER_SCHEMA) throw new TypeError(`Not a change order: ${String((d as { schema?: unknown }).schema)}`);
  return canonicalJson(d);
}

/** The stored change order, decoded strictly. */
export function changeOrderFromCanonical(text: string): ChangeOrderDocument {
  return decode(text, changeOrderCheck(), "change order") as ChangeOrderDocument;
}
