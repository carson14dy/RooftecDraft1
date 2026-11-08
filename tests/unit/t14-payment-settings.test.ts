import { readFileSync } from "node:fs";

import { paymentSettingsFromConstants } from "@rooftec/domain/server";
import { describe, expect, it } from "vitest";

import { resolvePaymentSettings } from "../../server/payment-ledger";

// T14 (D9): the payment-settings test seam, closed the way the engine-settings seam is: only "synthetic-" versions,
// never under NODE_ENV=production. And the plan's section 8 code search: no collected figure reads payment_document.

const synthetic = () => ({ ...paymentSettingsFromConstants(), version: "synthetic-x", depositRule: { cap: "off" as const }, lienDays: 120n });

describe("T14: resolvePaymentSettings", () => {
  it("1. no given settings reads the constants, with MNY-7 and CLK-9 unset", () => {
    const s = resolvePaymentSettings(undefined, { NODE_ENV: "production" });
    expect(s).toEqual(paymentSettingsFromConstants());
    expect(s.depositRule).toBeNull();
    expect(s.lienDays).toBeNull();
  });
  it("2. synthetic settings are returned outside production", () => {
    const given = synthetic();
    expect(resolvePaymentSettings(given, { NODE_ENV: "test" })).toBe(given);
  });
  it("3. synthetic settings are refused under production, a synthetic deposit rule and a synthetic lien days alike", () => {
    const base = { ...paymentSettingsFromConstants(), version: "synthetic-x" };
    expect(() => resolvePaymentSettings({ ...base, depositRule: { cap: "off" } }, { NODE_ENV: "production" })).toThrow(/test seam/);
    expect(() => resolvePaymentSettings({ ...base, lienDays: 120n }, { NODE_ENV: "production" })).toThrow(/test seam/);
  });
  it("4. a version without the synthetic- prefix is refused", () => {
    expect(() => resolvePaymentSettings({ ...synthetic(), version: "v1" }, { NODE_ENV: "test" })).toThrow(/synthetic-/);
  });
});

describe("T14: collected never reads payment_document (plan section 8)", () => {
  it("5. money_collected's SQL does not name payment_document, and the domain ledger does not import it", () => {
    const sql = readFileSync("db/migrations/017_payment_ledger.sql", "utf8");
    const from = sql.indexOf("create function money_collected");
    expect(from).toBeGreaterThan(-1);
    const body = sql.slice(from, sql.indexOf("revoke", from));
    expect(body.length).toBeGreaterThan(50);
    expect(body).not.toContain("payment_document");
    const ts = readFileSync("packages/domain/src/payments.ts", "utf8");
    expect(ts).not.toMatch(/from\s+["']\.\/payment-document["']/);
  });
});
