import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PERMIT_EXPIRY_UNSET, PERMIT_NOT_ISSUED, PERMIT_STATES, PERMIT_WARNING_UNSET, permitDefaultByAddress, permitExpiry, permitSourceLine } from "../src/permit";
import { known, unknown } from "../src/unknown";

describe("the permit's Required default by address (1.4g)", () => {
  it("is Yes with the City for a Sioux Falls address", () => {
    const want = { required: "yes", authority: "City of Sioux Falls" };
    expect(permitDefaultByAddress({ city: "Sioux Falls", state: "SD" })).toEqual(want);
    expect(permitDefaultByAddress({ city: "  sioux   falls ", state: null })).toEqual(want);
    expect(permitDefaultByAddress({ city: "Sioux Falls", state: "South Dakota" })).toEqual(want);
  });
  it("is Unknown with no authority anywhere else, and when the city is missing", () => {
    const want = { required: "unknown", authority: null };
    expect(permitDefaultByAddress({ city: "Brandon", state: "SD" })).toEqual(want);
    expect(permitDefaultByAddress({ city: "Sioux Falls", state: "IA" })).toEqual(want);
    expect(permitDefaultByAddress({ city: null, state: "SD" })).toEqual(want);
    expect(permitDefaultByAddress({ city: "Sioux Falls Heights", state: "SD" })).toEqual(want);
  });
  it("has the six signed states and no homeowner choice", () => {
    expect(PERMIT_STATES).toEqual(["drafted", "applied", "pulled", "posted", "inspection_scheduled", "completed"]);
    expect(PERMIT_STATES.join(" ")).not.toMatch(/homeowner/);
  });
});

describe("where a value came from", () => {
  it("reads From the City with the date and who confirmed it", () => {
    expect(permitSourceLine({ on: "2026-11-20", confirmedBy: "Pat Example" })).toBe("From the City, 2026-11-20, confirmed by Pat Example");
    expect(() => permitSourceLine({ on: "2026-13-40", confirmedBy: "Pat" })).toThrow(RangeError);
    expect(() => permitSourceLine({ on: "2026-11-20", confirmedBy: "  " })).toThrow(RangeError);
  });
});

describe("the expiry clock (PRM-1, PRM-2)", () => {
  it("reads unknown while PRM-1 is unset: never a date and never zero", () => {
    const r = permitExpiry({ issuedOn: "2027-05-01", expiryDays: null, warningDays: null });
    expect(r.expires).toEqual(unknown(PERMIT_EXPIRY_UNSET));
    expect(r.warnFrom).toEqual(unknown(PERMIT_EXPIRY_UNSET));
    expect(permitExpiry({ issuedOn: "2027-05-01", expiryDays: null, warningDays: 30n }).expires.known).toBe(false);
    expect(permitExpiry({ issuedOn: null, expiryDays: null, warningDays: null }).expires.known).toBe(false);
  });
  it("is unknown for a permit that is not issued, even with PRM-1 set", () => {
    expect(permitExpiry({ issuedOn: null, expiryDays: 180n, warningDays: 30n }).expires).toEqual(unknown(PERMIT_NOT_ISSUED));
  });
  it("counts calendar days from the issued day once the constants are set, with the warning before it", () => {
    expect(permitExpiry({ issuedOn: "2027-05-01", expiryDays: 180n, warningDays: 30n })).toEqual({ expires: known("2027-10-28"), warnFrom: known("2027-09-28") });
    expect(permitExpiry({ issuedOn: "2027-05-01", expiryDays: 180n, warningDays: null }).warnFrom).toEqual(unknown(PERMIT_WARNING_UNSET));
  });
  it("refuses a zero or negative constant and a bad day", () => {
    expect(() => permitExpiry({ issuedOn: "2027-05-01", expiryDays: 0n, warningDays: null })).toThrow(RangeError);
    expect(() => permitExpiry({ issuedOn: "2027-05-01", expiryDays: 10n, warningDays: -1n })).toThrow(RangeError);
    expect(() => permitExpiry({ issuedOn: "May 1", expiryDays: 10n, warningDays: null })).toThrow(RangeError);
  });
  it("reads no clock", () => {
    expect(readFileSync(new URL("../src/permit.ts", import.meta.url), "utf8")).not.toMatch(/\bDate\b|\bMath\./);
  });
});
