import { describe, expect, it } from "vitest";

import { authOptionsFromEnv, ownerOnlyFromEnv } from "../../server/auth";

// Owner-only mode (ROOFTEC_OWNER_ONLY): unset means on, so a forgotten setting fails closed.
describe("ROOFTEC_OWNER_ONLY", () => {
  it("is on when unset or empty, and when set to on", () => {
    expect(ownerOnlyFromEnv(undefined)).toBe(true);
    expect(ownerOnlyFromEnv("")).toBe(true);
    expect(ownerOnlyFromEnv("on")).toBe(true);
    expect(ownerOnlyFromEnv(" ON ")).toBe(true);
  });
  it("is off only when set to off", () => {
    expect(ownerOnlyFromEnv("off")).toBe(false);
    expect(ownerOnlyFromEnv("Off")).toBe(false);
  });
  it("stops the start on any other value", () => {
    for (const bad of ["0", "false", "no", "of", "1"]) expect(() => ownerOnlyFromEnv(bad)).toThrow(/on or off/);
  });
  it("reaches authOptionsFromEnv", () => {
    const base = { BETTER_AUTH_SECRET: "x".repeat(32) };
    expect(authOptionsFromEnv(base).ownerOnly).toBe(true);
    expect(authOptionsFromEnv({ ...base, ROOFTEC_OWNER_ONLY: "off" }).ownerOnly).toBe(false);
  });
});
