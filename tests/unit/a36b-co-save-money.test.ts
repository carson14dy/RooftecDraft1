import { afterEach, describe, expect, it, vi } from "vitest";

import { centsToDollars, runCoSave, signedCents } from "../../app/pages/project/production/co-save";
import { LOADING, type PageData } from "../../app/pages/project/production/data";
import type { ChangeOrdersBody, ChangeRequestView } from "../../app/pages/project/production/co-data";
import type { SaveEnv } from "../../app/pages/project/production/save";
import { NO_UI, type UiState } from "../../app/pages/project/production/ui";

// A36b PG-PR: the money arithmetic of the price sheet (signedCents, centsToDollars and the new total = the contract's total plus the typed line amounts), in whole cents with no float.
// Synthetic numbers only: a 9,250.00 contract and typed lines with cents and a credit.
const JOB = "11111111-1111-1111-1111-111111111111";
const AT = "2026-12-10T18:00:00.000Z";
const line = (text: string) => ({ text, quantity: null, unit: null, costCents: null });
const req = (n: number): ChangeRequestView => ({
  id: "r1", kind: "scope", reason: "Soft decking found.", midInstall: true, status: "open", price: "unknown", costsWithheld: false,
  lines: Array.from({ length: n }, (_, i) => line(`Line ${i + 1} work`)), returnReason: null, createdBy: "u-gc", createdByName: "Gray Contractor", createdAt: AT,
});
const orders = (contractTotal: string): ChangeOrdersBody => ({ root: { versionId: "v2", number: 2, total: contractTotal }, contractVersionId: "v2", contractTotal, changes: [] });
const data = (n: number, contractTotal = "925000"): PageData => ({
  ...LOADING, readAt: new Date("2026-12-12T17:40:00Z"), changes: { changeRequests: [req(n)] }, changeOrders: orders(contractTotal),
} as PageData);
const env = (n: number, f: Record<string, string>, contractTotal?: string, ui: Partial<UiState> = {}): SaveEnv =>
  ({ jobId: JOB, ui: { ...NO_UI, sheet: "price", entId: "r1", f, ...ui }, data: data(n, contractTotal), today: "2026-12-11", key: "key-12345678", role: "owner_admin", me: { userId: "u-owner", name: "Wren Tester" } });

describe("the price sheet's money arithmetic", () => {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllGlobals();
  });
  const answer = () =>
    vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: string }) => {
      calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : {} });
      return { ok: true, status: 201, text: async () => JSON.stringify({ version: {} }) };
    });
  const pricing = () => calls[0]!.body.pricing as { mode: string; total: string };
  const amounts = () => ((calls[0]!.body.changeOrder as { lines: Array<{ amount: string }> }).lines).map((l) => l.amount);

  it("reads a typed price with cents or a sign as whole cents, and a bare minus or a zero as no price", () => {
    expect(signedCents("450.37")).toEqual({ ok: true, cents: 45037n });
    expect(signedCents("-180.05")).toEqual({ ok: true, cents: -18005n });
    expect(signedCents("−180.05")).toEqual({ ok: true, cents: -18005n });
    expect(signedCents("-$180.05")).toEqual({ ok: true, cents: -18005n });
    expect(signedCents("$450.37")).toEqual({ ok: true, cents: 45037n });
    expect(signedCents(" 450.37 ")).toEqual({ ok: true, cents: 45037n });
    expect(signedCents("0.05")).toEqual({ ok: true, cents: 5n });
    expect(signedCents("-0.05")).toEqual({ ok: true, cents: -5n });
    // One decimal digit is tenths of a dollar, never hundredths: "1,200.5" is 1,200.50.
    expect(signedCents("1,200.5")).toEqual({ ok: true, cents: 120050n });
    expect(signedCents("-1,200.5")).toEqual({ ok: true, cents: -120050n });
    expect(signedCents("1200")).toEqual({ ok: true, cents: 120000n });
    for (const zero of ["0", "0.00", "-0", "-0.00", "$0", "-$0.00", "−0.00", "00.00"]) {
      const r = signedCents(zero);
      expect(r.ok, zero).toBe(false);
      expect(r, zero).toMatchObject({ blank: false, err: "Enter an amount above zero." });
    }
    // Blank is not typed yet (the sheet asks for it); a lone sign is blank too; neither is read as 0.
    expect(signedCents("")).toEqual({ ok: false, err: "", blank: true });
    expect(signedCents("   ")).toEqual({ ok: false, err: "", blank: true });
    expect(signedCents("-")).toEqual({ ok: false, err: "", blank: true });
    for (const bad of ["abc", "1.234", "1,20", "--5", "+5", "1.2.3", "450,37"]) expect(signedCents(bad).ok, bad).toBe(false);
  });

  it("writes whole cents as the plain dollar text the prepare route takes, with the sign first", () => {
    expect(centsToDollars(0n)).toBe("0.00");
    expect(centsToDollars(5n)).toBe("0.05");
    expect(centsToDollars(-5n)).toBe("-0.05");
    expect(centsToDollars(99n)).toBe("0.99");
    expect(centsToDollars(100n)).toBe("1.00");
    expect(centsToDollars(45037n)).toBe("450.37");
    expect(centsToDollars(-18005n)).toBe("-180.05");
    expect(centsToDollars(952032n)).toBe("9520.32");
    expect(centsToDollars(1_000_000_000_000n)).toBe("10000000000.00");
    // The text carries no thousands comma (the route takes plain dollars), and reads back to the same cents.
    for (const c of [1n, 12n, 123n, 123456n, -123456n, 987654321n]) expect(signedCents(centsToDollars(c))).toEqual({ ok: true, cents: c });
  });

  it("sets the new total as the contract's total plus the typed lines, a credit taking away: 9,250.00 + 450.37 - 180.05 = 9,520.32", async () => {
    answer();
    const o = await runCoSave(env(2, { p0: "450.37", p1: "-180.05" }));
    expect(o).toEqual({ done: true, notice: "Customer price set. Approve it next." });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe(`/api/projects/${JOB}/quote-versions`);
    expect(pricing()).toEqual({ mode: "final-entered", total: "9520.32" });
    expect(amounts()).toEqual(["450.37", "-180.05"]);
    // The lines add up to the change the server checks: total - contract = sum of the lines, to the cent.
    const change = BigInt(pricing().total.replace(".", "")) - 925000n;
    expect(change).toBe(45037n - 18005n);
    expect(calls[0]!.body.changeOrder).toMatchObject({ kind: "scope", midInstall: true, changeRequestId: "r1" });
  });

  it("adds cents without a float: ten lines of 0.10 move the total by exactly 1.00", async () => {
    answer();
    const f = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`p${i}`, "0.10"]));
    expect(await runCoSave(env(10, f))).toMatchObject({ done: true });
    expect(pricing().total).toBe("9251.00");
    expect(amounts()).toEqual(Array(10).fill("0.10"));
  });

  it("reads '1,200.5' as 1,200.50 and sends it as 1200.50, and a lowest credit that leaves one cent is allowed", async () => {
    answer();
    expect(await runCoSave(env(1, { p0: "1,200.5" }))).toMatchObject({ done: true });
    expect(pricing().total).toBe("10450.50");
    expect(amounts()).toEqual(["1200.50"]);
    calls.length = 0;
    expect(await runCoSave(env(1, { p0: "-9249.99" }))).toMatchObject({ done: true });
    expect(pricing().total).toBe("0.01");
    expect(amounts()).toEqual(["-9249.99"]);
  });

  it("refuses a zero or a negative-zero price under its line, before any call", async () => {
    answer();
    for (const zero of ["0", "-0.00"]) {
      expect(await runCoSave(env(2, { p0: zero, p1: "5" })), zero).toEqual({ done: false, err: { p0: "1", prices: "Line 1: the price is not valid. Enter an amount above zero." } });
      expect(await runCoSave(env(2, { p0: "5", p1: zero })), zero).toEqual({ done: false, err: { p1: "1", prices: "Line 2: the price is not valid. Enter an amount above zero." } });
    }
    expect(calls).toEqual([]);
  });

  it("refuses a total that would be $0.00 or less, and a contract total that was not read, before any call", async () => {
    answer();
    const nothing = { done: false, err: { prices: "The new contract would not be above $0.00." } };
    expect(await runCoSave(env(1, { p0: "-9250.00" }))).toEqual(nothing);
    expect(await runCoSave(env(2, { p0: "-9000.00", p1: "-250.00" }))).toEqual(nothing);
    expect(await runCoSave(env(1, { p0: "-9250.01" }))).toEqual(nothing);
    expect(await runCoSave(env(2, { p0: "450.37", p1: "-9700.37" }))).toEqual(nothing);
    expect(await runCoSave(env(1, { p0: "1" }, null as never))).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
  });
});
