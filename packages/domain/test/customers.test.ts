import { describe, expect, it } from "vitest";

import { handoverWindow, isSuppressed, type SuppressionSignals, suppressionReason } from "../src/customers";

const all = { call: true, text: true, email: true } as const;
const signals = (over: Partial<SuppressionSignals> = {}): SuppressionSignals => ({ optedOut: false, consent: all, ...over });

describe("A45: the hand-over window", () => {
  it("allows 8:00 through 20:59 and refuses 7:59 and 21:00", () => {
    expect(handoverWindow({ hour: 7, minute: 59 })).toBe(false);
    expect(handoverWindow({ hour: 8, minute: 0 })).toBe(true);
    expect(handoverWindow({ hour: 12, minute: 30 })).toBe(true);
    expect(handoverWindow({ hour: 20, minute: 59 })).toBe(true);
    expect(handoverWindow({ hour: 21, minute: 0 })).toBe(false);
    expect(handoverWindow({ hour: 0, minute: 0 })).toBe(false);
    expect(handoverWindow({ hour: 23, minute: 59 })).toBe(false);
  });
  it("refuses a time that is not a clock time", () => {
    expect(() => handoverWindow({ hour: 24, minute: 0 })).toThrow(RangeError);
    expect(() => handoverWindow({ hour: 8, minute: 60 })).toThrow(RangeError);
    expect(() => handoverWindow({ hour: 8.5, minute: 0 })).toThrow(RangeError);
  });
});

describe("A45: suppression over the existing signals", () => {
  it("is not suppressed with consent on every channel and no opt-out", () => {
    for (const ch of ["call", "text", "email", "in_person"] as const) expect(isSuppressed(signals(), ch), ch).toBe(false);
  });
  it("an opt_out outcome stops every channel, in person included, and comes first", () => {
    for (const ch of ["call", "text", "email", "in_person"] as const) expect(suppressionReason(signals({ optedOut: true }), ch), ch).toBe("opted_out");
    expect(suppressionReason(signals({ optedOut: true, consent: { call: false, text: false, email: false } }), "text")).toBe("opted_out");
  });
  it("consent is per channel: a cleared channel is suppressed, the others are not", () => {
    const s = signals({ consent: { call: true, text: false, email: true } });
    expect(suppressionReason(s, "text")).toBe("no_channel_consent");
    expect(isSuppressed(s, "call")).toBe(false);
    expect(isSuppressed(s, "email")).toBe(false);
    expect(isSuppressed(s, "in_person")).toBe(false);
  });
  it("unknown consent (no contact point) is not consent; in person needs none", () => {
    const s = signals({ consent: { call: null, text: null, email: null } });
    expect(suppressionReason(s, "call")).toBe("no_channel_consent");
    expect(isSuppressed(s, "in_person")).toBe(false);
  });
});
