import { canonicalJson } from "./canonical";
import { type IsoDay, isIsoDay } from "./clocks";

// The rules pack (N18-5): the cancellation-clock rules as versioned data, not code branches. The data lives in
// docs/spec/constants.md ("Rules pack"), copied by `npm run constants` into rules-pack.generated.ts, which only
// @rooftec/domain/server exports. This module only decodes and checks it, so it holds no data of its own and is
// safe in the index. Each Agreement stores the version and the SHA-256 of rulesPackCanonical() (the server
// hashes it: the domain never hashes). Counsel signs a version before any clock is used with a customer.

export interface Holiday {
  readonly day: IsoDay;
  readonly name: string;
}

export interface RulesPack {
  readonly version: string;
  readonly counsel: "pending counsel" | "signed";
  /** Who signed the version for counsel; null while it is pending counsel. */
  readonly signedBy: string | null;
  /** CLK-1. The domain formats CST and CDT only, so the pack accepts America/Chicago only. */
  readonly timeZone: "America/Chicago";
  /** CLK-3: elapsed hours from each trigger. */
  readonly sdElapsedHours: bigint;
  /** CLK-3: the two separate triggers; there is no universal timer. */
  readonly sdTriggers: readonly ["executed_at", "insurer_denial"];
  /** CLK-4: business days after the transaction day. */
  readonly ftcBusinessDays: bigint;
  /** CLK-4: Saturday counts. */
  readonly saturdayCounts: true;
  readonly ftcEnds: "midnight ending the last business day";
  /** CLK-5: the holiday table and its coverage; a day outside it is unknown. */
  readonly holidays: {
    readonly coversFrom: IsoDay;
    readonly coversThrough: IsoDay;
    readonly countObserved: boolean;
    readonly actual: readonly Holiday[];
    readonly observed: readonly Holiday[];
  };
  /** CLK-6: mail grace added to the hold; null while unset (only a synthetic test pack may set it). */
  readonly mailGraceHours: bigint | null;
  /** CLK-8: refund business days after the cancellation is received. */
  readonly refundBusinessDays: bigint;
  /** CLK-8 counts on the CLK-4 calendar. */
  readonly refundCalendar: "CLK-4";
}

/** The prefix of a test-only pack. The server refuses one in production (the D9 pattern). */
export const SYNTHETIC_PACK_PREFIX = "synthetic-";

const fail = (path: string, what: string): never => {
  throw new TypeError(`rules pack ${path}: ${what}`);
};

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function exact(v: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(v)) return fail(path, "not an object");
  for (const k of Object.keys(v)) if (!keys.includes(k)) fail(`${path}.${k}`, "unexpected key");
  for (const k of keys) if (!(k in v)) fail(`${path}.${k}`, "missing");
  return v;
}

const WHOLE = /^[1-9]\d{0,3}$/;

/** A whole number from 1 to 9999, written as text on the constants page. */
function whole(v: unknown, path: string): bigint {
  if (typeof v !== "string" || !WHOLE.test(v)) return fail(path, "not a whole number from 1, written as text");
  return BigInt(v);
}

function text(v: unknown, path: string): string {
  if (typeof v !== "string" || v.trim() === "" || v !== v.trim()) return fail(path, "not text");
  return v;
}

function literal<T extends string | boolean>(v: unknown, path: string, expected: T): T {
  if (v !== expected) fail(path, `must be ${JSON.stringify(expected)}`);
  return expected;
}

function day(v: unknown, path: string): IsoDay {
  if (!isIsoDay(v)) return fail(path, "not a day (YYYY-MM-DD)");
  return v;
}

function holidays(v: unknown, path: string, from: IsoDay, through: IsoDay): readonly Holiday[] {
  if (!Array.isArray(v)) return fail(path, "not a list");
  let previous = "";
  return v.map((h: unknown, i) => {
    const r = exact(h, `${path}[${i}]`, ["day", "name"]);
    const d = day(r.day, `${path}[${i}].day`);
    if (d < from || d > through) fail(`${path}[${i}].day`, `${d} is outside the coverage ${from} to ${through}`);
    if (d <= previous) fail(`${path}[${i}].day`, "days must be in order, each once");
    previous = d;
    return { day: d, name: text(r.name, `${path}[${i}].name`) };
  });
}

/**
 * Decodes the rules-pack data strictly: exact keys, every day real and inside the coverage, in order. A version
 * starting "synthetic-" is a test pack and is refused unless `allowSynthetic`; a set CLK-6 (mail grace) is
 * refused on any pack that is not synthetic, because CLK-6 is unset on the constants page and only Carson and
 * counsel set it (fail closed until its line is signed and this rule changes).
 */
export function rulesPackFromData(data: unknown, opts: { readonly allowSynthetic: boolean }): RulesPack {
  const r = exact(data, "", ["version", "counsel", "signedBy", "CLK-1", "CLK-3", "CLK-4", "CLK-5", "CLK-6", "CLK-8"]);
  const version = text(r.version, "version");
  const synthetic = version.startsWith(SYNTHETIC_PACK_PREFIX);
  if (synthetic && !opts.allowSynthetic) fail("version", `${version} is a synthetic test pack`);

  const counsel = r.counsel;
  if (counsel !== "pending counsel" && counsel !== "signed") return fail("counsel", 'must be "pending counsel" or "signed"');
  const signedBy = r.signedBy === null ? null : text(r.signedBy, "signedBy");
  if ((counsel === "signed") !== (signedBy !== null)) fail("signedBy", "names the signer exactly when counsel has signed");

  const clk1 = exact(r["CLK-1"], "CLK-1", ["timeZone"]);
  const clk3 = exact(r["CLK-3"], "CLK-3", ["elapsedHours", "triggers"]);
  if (JSON.stringify(clk3.triggers) !== '["executed_at","insurer_denial"]') fail("CLK-3.triggers", 'must be ["executed_at", "insurer_denial"]');
  const clk4 = exact(r["CLK-4"], "CLK-4", ["businessDays", "saturdayCounts", "ends"]);
  const clk5 = exact(r["CLK-5"], "CLK-5", ["coversFrom", "coversThrough", "countObserved", "actual", "observed"]);
  const from = day(clk5.coversFrom, "CLK-5.coversFrom");
  const through = day(clk5.coversThrough, "CLK-5.coversThrough");
  if (through < from) fail("CLK-5.coversThrough", "is before coversFrom");
  if (typeof clk5.countObserved !== "boolean") fail("CLK-5.countObserved", "not true or false");
  const actual = holidays(clk5.actual, "CLK-5.actual", from, through);
  const observed = holidays(clk5.observed, "CLK-5.observed", from, through);
  for (const o of observed) if (actual.some((a) => a.day === o.day)) fail("CLK-5.observed", `${o.day} is also an actual holiday`);

  let mailGraceHours: bigint | null = null;
  if (r["CLK-6"] !== null) {
    if (!synthetic) fail("CLK-6", "mail grace is unset on the constants page; only a synthetic test pack sets it");
    mailGraceHours = whole(exact(r["CLK-6"], "CLK-6", ["graceHours"]).graceHours, "CLK-6.graceHours");
  }
  const clk8 = exact(r["CLK-8"], "CLK-8", ["businessDays", "calendar"]);

  return {
    version,
    counsel,
    signedBy,
    timeZone: literal(clk1.timeZone, "CLK-1.timeZone", "America/Chicago"),
    sdElapsedHours: whole(clk3.elapsedHours, "CLK-3.elapsedHours"),
    sdTriggers: ["executed_at", "insurer_denial"],
    ftcBusinessDays: whole(clk4.businessDays, "CLK-4.businessDays"),
    saturdayCounts: literal(clk4.saturdayCounts, "CLK-4.saturdayCounts", true),
    ftcEnds: literal(clk4.ends, "CLK-4.ends", "midnight ending the last business day"),
    holidays: { coversFrom: from, coversThrough: through, countObserved: clk5.countObserved as boolean, actual, observed },
    mailGraceHours,
    refundBusinessDays: whole(clk8.businessDays, "CLK-8.businessDays"),
    refundCalendar: literal(clk8.calendar, "CLK-8.calendar", "CLK-4"),
  };
}

/** The pack's canonical text: the input to the SHA-256 each Agreement stores. */
export function rulesPackCanonical(pack: RulesPack): string {
  return canonicalJson(pack);
}
