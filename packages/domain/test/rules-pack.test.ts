import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { RULES_PACK, RULES_PACK_DATA, SYNTHETIC_PACK_PREFIX, rulesPackCanonical, rulesPackFromData, rulesPackLine } from "../src/server";
import { fixture } from "./fixture-input";

// The rules pack (N18-5): CLK-1 to CLK-8 as data on the constants page. These tests hold the pack to the CLK
// rows of the constants table (a drift test), the holiday table to an independent reading of 5 U.S.C. 6103, and
// the decoder to its strict rules: CLK-6 stays unset on any real pack, and a synthetic pack is for tests only.

const page = readFileSync(new URL("../../../docs/spec/constants.md", import.meta.url), "utf8");

/** The Value and Status cells of a CLK row in the "Time and clocks" table. */
function row(id: string): { value: string; status: string } {
  const line = page.split("\n").find((l) => l.startsWith(`| ${id} |`));
  if (line === undefined) throw new Error(`no ${id} row`);
  const cells = line.split("|").map((c) => c.trim());
  return { value: cells[3] ?? "", status: cells[4] ?? "" };
}

const WORDS: Readonly<Record<string, bigint>> = { first: 1n, second: 2n, third: 3n, fourth: 4n, fifth: 5n };

type Data = Record<string, unknown>;
const data = (): Data => structuredClone(RULES_PACK_DATA) as unknown as Data;
const clk5 = (d: Data) => d["CLK-5"] as { actual: { day: string; name: string }[]; observed: { day: string; name: string }[]; coversThrough: string };

describe("the rules pack matches the CLK rows of the constants table (drift test)", () => {
  it("CLK-1: the time zone", () => {
    expect(row("CLK-1").value).toBe(RULES_PACK.timeZone);
  });

  it("CLK-3: 72 elapsed hours from either of two separate triggers", () => {
    const v = row("CLK-3").value;
    expect(v).toContain(`${RULES_PACK.sdElapsedHours.toString()} elapsed hours`);
    expect(v).toContain("`executed_at`");
    expect(v).toContain("insurer's denial");
    expect(v).toContain("two separate triggers");
    expect(RULES_PACK.sdTriggers).toEqual(["executed_at", "insurer_denial"]);
  });

  it("CLK-4: midnight of the third business day; Saturday counts", () => {
    const v = row("CLK-4").value;
    const word = /midnight of the (\w+) business day/.exec(v)?.[1] ?? "";
    expect(WORDS[word]).toBe(RULES_PACK.ftcBusinessDays);
    expect(v).toContain("Saturday counts");
    expect(RULES_PACK.saturdayCounts).toBe(true);
    expect(v).toContain("Sundays and federal holidays don't");
  });

  it("CLK-5: every current federal holiday, Juneteenth included, as rules-pack data", () => {
    expect(row("CLK-5").value).toContain("Juneteenth included");
    expect(row("CLK-5").value).toContain("Rules pack");
    expect(RULES_PACK.holidays.actual.filter((h) => h.name.startsWith("Juneteenth")).map((h) => h.day)).toEqual(["2026-06-19", "2027-06-19", "2028-06-19"]);
  });

  it("CLK-6: unset, so the pack's mail grace is null", () => {
    expect(row("CLK-6")).toEqual({ value: "—", status: "Unset" });
    expect(RULES_PACK.mailGraceHours).toBeNull();
  });

  it("CLK-8: 10 business days", () => {
    expect(row("CLK-8").value).toContain(`${RULES_PACK.refundBusinessDays.toString()} business days`);
    expect(RULES_PACK.refundCalendar).toBe("CLK-4");
  });

  it("is version 0.1, pending counsel, with no signer", () => {
    expect([RULES_PACK.version, RULES_PACK.counsel, RULES_PACK.signedBy]).toEqual(["0.1", "pending counsel", null]);
    expect(rulesPackLine(RULES_PACK)).toBe("Rules pack v0.1 - pending counsel");
  });
});

describe("the holiday table (CLK-5) equals an independent reading of 5 U.S.C. 6103", () => {
  const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
  const isoOf = (t: Date) => t.toISOString().slice(0, 10);
  /** The n-th `weekday` (0 = Sunday) of a month, or the last one when n is -1. */
  function nth(y: number, m: number, weekday: number, n: number): Date {
    if (n === -1) {
      const last = utc(y, m + 1, 0);
      return utc(y, m, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7));
    }
    const first = utc(y, m, 1);
    return utc(y, m, 1 + ((weekday - first.getUTCDay() + 7) % 7) + 7 * (n - 1));
  }
  const statutory = (y: number): string[] =>
    [
      utc(y, 1, 1),
      nth(y, 1, 1, 3), // Martin Luther King, Jr.: third Monday of January
      nth(y, 2, 1, 3), // Washington's Birthday: third Monday of February
      nth(y, 5, 1, -1), // Memorial Day: last Monday of May
      utc(y, 6, 19), // Juneteenth
      utc(y, 7, 4),
      nth(y, 9, 1, 1), // Labor Day: first Monday of September
      nth(y, 10, 1, 2), // Columbus Day: second Monday of October
      utc(y, 11, 11),
      nth(y, 11, 4, 4), // Thanksgiving: fourth Thursday of November
      utc(y, 12, 25),
    ].map(isoOf);

  it("holds the 11 holidays of each year from 2026 to 2028: 33 dates, Juneteenth included", () => {
    const expected = [2026, 2027, 2028].flatMap(statutory);
    expect(RULES_PACK.holidays.actual.map((h) => h.day)).toEqual(expected);
    expect(expected).toHaveLength(33);
    expect([RULES_PACK.holidays.coversFrom, RULES_PACK.holidays.coversThrough]).toEqual(["2026-01-01", "2028-12-31"]);
  });

  it("lists the weekday each Saturday or Sunday holiday is observed on, and counts them (pack 0.1, pending counsel)", () => {
    const observed: string[] = [];
    for (const y of [2026, 2027, 2028, 2029]) {
      for (const day of statutory(y)) {
        const t = new Date(`${day}T00:00:00Z`);
        const shift = t.getUTCDay() === 6 ? -1 : t.getUTCDay() === 0 ? 1 : 0;
        if (shift === 0) continue;
        const o = isoOf(utc(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate() + shift));
        if (o >= "2026-01-01" && o <= "2028-12-31") observed.push(o);
      }
    }
    observed.sort();
    expect(observed).toEqual(["2026-07-03", "2027-06-18", "2027-07-05", "2027-12-24", "2027-12-31", "2028-11-10"]);
    expect(RULES_PACK.holidays.observed.map((h) => h.day)).toEqual(observed);
    expect(RULES_PACK.holidays.countObserved).toBe(true);
  });
});

describe("the decoder is strict", () => {
  const decode = (d: unknown, allowSynthetic = false) => rulesPackFromData(d, { allowSynthetic });

  it("decodes the constants page's data, and the generated file is that data", () => {
    expect(decode(RULES_PACK_DATA)).toEqual(RULES_PACK);
    const block = page.split("\n## Rules pack")[1]?.match(/```json\n([\s\S]*?)\n```/)?.[1];
    expect(JSON.parse(block ?? "null")).toEqual(RULES_PACK_DATA);
  });

  it("refuses a set CLK-6 on any pack that is not synthetic", () => {
    expect(() => decode({ ...data(), "CLK-6": { graceHours: "48" } })).toThrow(/CLK-6/);
    expect(() => decode({ ...data(), "CLK-6": { graceHours: "48" } }, true)).toThrow(/CLK-6/);
    const synthetic = decode({ ...data(), version: "synthetic-t13", "CLK-6": { graceHours: "48" } }, true);
    expect(synthetic.mailGraceHours).toBe(48n);
  });

  it("refuses a synthetic pack unless the caller allows one (tests only)", () => {
    expect(SYNTHETIC_PACK_PREFIX).toBe("synthetic-");
    expect(() => decode({ ...data(), version: "synthetic-t13" })).toThrow(/synthetic/);
  });

  it("refuses extra or missing keys, at every level", () => {
    expect(() => decode({ ...data(), extra: 1 })).toThrow(/unexpected key/);
    const { "CLK-8": _gone, ...missing } = data();
    expect(() => decode(missing)).toThrow(/missing/);
    const d = data();
    (d["CLK-4"] as Data).extra = true;
    expect(() => decode(d)).toThrow(/CLK-4.extra: unexpected key/);
    const h = data();
    clk5(h).actual[0] = { ...clk5(h).actual[0]!, note: "x" } as never;
    expect(() => decode(h)).toThrow(/unexpected key/);
  });

  it("refuses a day outside the coverage, a day out of order, a repeated day and a day that is not real", () => {
    const outside = data();
    clk5(outside).actual.push({ day: "2029-01-01", name: "New Year's Day" });
    expect(() => decode(outside)).toThrow(/outside the coverage/);
    const order = data();
    clk5(order).actual.reverse();
    expect(() => decode(order)).toThrow(/in order/);
    const twice = data();
    clk5(twice).actual.splice(1, 0, clk5(twice).actual[0]!);
    expect(() => decode(twice)).toThrow(/in order/);
    const fake = data();
    clk5(fake).observed[0] = { day: "2027-02-30", name: "x" };
    expect(() => decode(fake)).toThrow(/not a day/);
    const both = data();
    clk5(both).observed.push({ day: "2028-12-25", name: "x" });
    expect(() => decode(both)).toThrow(/also an actual holiday/);
  });

  // Review F44: a string "false" is truthy, so without this check an observed holiday would be skipped although the
  // page says it is not.
  it("refuses a CLK-5.countObserved that is not true or false, and a coverage that ends before it starts", () => {
    const clk = (d: Data) => d["CLK-5"] as Record<string, unknown>;
    for (const value of ["false", "true", 1, 0, null]) {
      const d = data();
      clk(d).countObserved = value;
      expect(() => decode(d), JSON.stringify(value)).toThrow(/CLK-5\.countObserved: not true or false/);
    }
    const off = data();
    clk(off).countObserved = false;
    expect(decode(off).holidays.countObserved).toBe(false);
    const backwards = data();
    clk(backwards).coversThrough = "2025-12-31";
    expect(() => decode(backwards)).toThrow(/CLK-5\.coversThrough: is before coversFrom/);
  });

  it("refuses another time zone, other triggers, a non-text number, and a signer without counsel's signature", () => {
    expect(() => decode({ ...data(), "CLK-1": { timeZone: "America/Denver" } })).toThrow(/America\/Chicago/);
    expect(() => decode({ ...data(), "CLK-3": { elapsedHours: "72", triggers: ["executed_at"] } })).toThrow(/triggers/);
    expect(() => decode({ ...data(), "CLK-3": { elapsedHours: 72, triggers: ["executed_at", "insurer_denial"] } })).toThrow(/whole number/);
    expect(() => decode({ ...data(), "CLK-8": { businessDays: "0", calendar: "CLK-4" } })).toThrow(/whole number/);
    expect(() => decode({ ...data(), signedBy: "Counsel" })).toThrow(/signedBy/);
    expect(() => decode({ ...data(), counsel: "signed" })).toThrow(/signedBy/);
    expect(decode({ ...data(), counsel: "signed", signedBy: "Synthetic Counsel" }).signedBy).toBe("Synthetic Counsel");
  });
});

describe("the pack's canonical text and SHA-256 (each Agreement stores both version and hash)", () => {
  it("is stable, and equals the hash computed independently for the S31 fixture", () => {
    const sha = createHash("sha256").update(rulesPackCanonical(RULES_PACK), "utf8").digest("hex");
    expect(sha).toBe(fixture<{ rulesPack: { sha256: string } }>("s31-holiday-clocks.json").rulesPack.sha256);
    expect(rulesPackCanonical(rulesPackFromData(RULES_PACK_DATA, { allowSynthetic: false }))).toBe(rulesPackCanonical(RULES_PACK));
  });

  it("changes with any rule or holiday", () => {
    const base = rulesPackCanonical(RULES_PACK);
    const d = data();
    clk5(d).actual = clk5(d).actual.filter((h) => h.day !== "2027-05-31");
    expect(rulesPackCanonical(rulesPackFromData({ ...d, version: "synthetic-n1" }, { allowSynthetic: true }))).not.toBe(base);
    expect(rulesPackCanonical(rulesPackFromData({ ...data(), version: "synthetic-x" }, { allowSynthetic: true }))).not.toBe(base);
  });
});
