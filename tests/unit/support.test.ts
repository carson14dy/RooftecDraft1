import { describe, expect, it } from "vitest";

import { cleanSupportText, parseSupportContact, parseSupportMessage } from "../../server/support";

describe("A20c: a support message", () => {
  it("takes the three topics only", () => {
    for (const topic of ["question", "broken", "idea"]) expect(parseSupportMessage({ topic, text: "Hello" })).toEqual({ topic, text: "Hello" });
    for (const topic of ["", "Question", "other", undefined, 3, null]) expect(() => parseSupportMessage({ topic, text: "Hello" })).toThrow();
  });
  it("trims, keeps line breaks and tabs, and strips control characters (NUL included) before checking", () => {
    expect(cleanSupportText("  a\u0000b\u0007c\r\nd\te  ")).toEqual({ ok: true, text: "abc\nd\te" });
    expect(cleanSupportText("\u0000\u0001  \u007f")).toMatchObject({ ok: false });
    expect(cleanSupportText("   ")).toMatchObject({ ok: false });
    expect(cleanSupportText(7)).toMatchObject({ ok: false });
  });
  it("is 1 to 2,000 characters after cleaning", () => {
    expect(cleanSupportText("x".repeat(2000))).toMatchObject({ ok: true });
    expect(cleanSupportText("x".repeat(2001))).toMatchObject({ ok: false });
    expect(cleanSupportText(`${"x".repeat(2000)}\u0000\u0000  `)).toMatchObject({ ok: true });
  });
});

describe("A20c: the support contact", () => {
  it("takes an email or a phone, or null to clear", () => {
    expect(parseSupportContact("supportEmail", " help@example.test ")).toBe("help@example.test");
    expect(parseSupportContact("supportPhone", "(605) 555-0100")).toBe("(605) 555-0100");
    expect(parseSupportContact("supportPhone", "+1 605 555 0100")).toBe("+1 605 555 0100");
    expect(parseSupportContact("supportEmail", null)).toBeNull();
  });
  it("refuses what is not one", () => {
    for (const v of ["", "help", "help@", "a b@example.test", "help@example", 5, undefined]) expect(() => parseSupportContact("supportEmail", v)).toThrow();
    for (const v of ["", "555", "call me", "1234567890123456", 5]) expect(() => parseSupportContact("supportPhone", v)).toThrow();
  });
});
