import { describe, expect, it } from "vitest";

import { type RecheckInput, deliveryRecheck, versionIsSuperseded } from "../src/delivery";

// The domain twin of SQL version_is_superseded (T15): a change order does not supersede the contract it amends.

const v = (id: string, state: "accepted" | "approved" | "draft" | "issued", amendsId: string | null) => ({ id, state, amendsId });
const s = (supersedesId: string, amendsId: string | null) => ({ supersedesId, amendsId });

describe("versionIsSuperseded", () => {
  it("is false with no successors", () => expect(versionIsSuperseded(v("v1", "accepted", null), [])).toBe(false));
  it("is false with no successors for a version that is not accepted", () => {
    for (const state of ["draft", "approved", "issued"] as const) {
      expect(versionIsSuperseded(v("v1", state, null), [])).toBe(false);
      expect(versionIsSuperseded(v("v2", state, "v1"), [s("other", null)])).toBe(false);
    }
  });
  it("is false for an accepted root whose successor is its change order", () =>
    expect(versionIsSuperseded(v("v1", "accepted", null), [s("v1", "v1")])).toBe(false));
  it("is true for an accepted version with a non-change successor", () =>
    expect(versionIsSuperseded(v("v1", "accepted", null), [s("v1", null)])).toBe(true));
  it("is true when one of several successors is not a change", () =>
    expect(versionIsSuperseded(v("v1", "accepted", null), [s("v1", "v1"), s("v1", null)])).toBe(true));
  it("is true for a version that is not accepted", () =>
    expect(versionIsSuperseded(v("v1", "approved", null), [s("v1", "v1")])).toBe(true));
  it("is false for an accepted change order whose successor amends the same root", () =>
    expect(versionIsSuperseded(v("v2", "accepted", "v1"), [s("v2", "v1")])).toBe(false));
  it("is true when the successor amends the wrong root", () =>
    expect(versionIsSuperseded(v("v2", "accepted", "v1"), [s("v2", "v2")])).toBe(true));
  it("ignores successors of other versions", () =>
    expect(versionIsSuperseded(v("v1", "accepted", null), [s("other", null)])).toBe(false));
});

describe("deliveryRecheck (unchanged)", () => {
  const base: RecheckInput = {
    purpose: "quote",
    channel: "in_person",
    version: { state: "accepted", superseded: false, validUntil: null, today: "2026-11-08" },
    agreement: null,
    approverActive: true,
    files: [],
    boundFiles: [],
    contactOnProject: true,
    recipient: { snapshot: "x", current: "x" },
    channelConsent: true,
    optedOut: false,
    eRecordsConsent: true,
  };
  it("still suppresses a superseded version", () => {
    expect(deliveryRecheck(base).ok).toBe(true);
    expect(deliveryRecheck({ ...base, version: { ...base.version, superseded: true } })).toEqual({ ok: false, reason: "superseded" });
  });
});
