import { describe, expect, it } from "vitest";

import { approvalNoteText, BACK_SOLVED_BASIS, customerText, dollarsText, FLOOR_BASIS, labelled, quoteFinding, type VersionDetailData, type VersionHeader } from "../../app/components/quote/view";

// The Quote screen's text (T12): the leading finding, the client's refusal of text the customer PDF cannot print
// (W3: a phone's curly quotes and dashes print), and the floor named by its own test beside the back-solved margin.

const head = (over: Partial<VersionHeader> = {}): VersionHeader => ({
  id: "v1",
  optionId: "o1",
  optionPosition: 1,
  optionName: "Option 1",
  number: 1,
  supersedesId: null,
  state: "draft",
  stateReason: null,
  superseded: false,
  expired: { known: false, reason: "unset (CLK-10)" },
  pricing: { mode: "final-entered", basis: null },
  total: { known: true, value: "12500.00" },
  validUntil: { known: false, reason: "unset (CLK-10)" },
  documentSha256: null,
  snapshotSha256: "0".repeat(64),
  constantsVersion: "0.6",
  pricedAt: "2026-11-07T15:00:00.000Z",
  prepared: null,
  approved: null,
  issued: null,
  closed: null,
  accepted: null,
  revision: 1,
  ...over,
});

const detailOf = (version: VersionHeader, advice: string[]): VersionDetailData =>
  ({
    version,
    approvable: { ok: true, reasons: [] },
    customerPreview: { fromStoredDocument: false, lines: [], unprintable: advice.length > 0 ? ["sections[0].name"] : [], advice },
  }) as unknown as VersionDetailData;

describe("the Quote page's leading finding", () => {
  const advice = ['Roof section 1 ("House, A ? main") holds "→" (U+2192): correct the structure or section name on Measurements, then prepare a new version.'];

  it("says a draft with a known total cannot be approved while its PDF cannot print some text, and why", () => {
    const v = head();
    expect(quoteFinding(v, detailOf(v, advice))).toEqual({ text: `Version 1 cannot be approved yet. ${advice[0]}`, tone: "warn" });
  });

  it("awaits approval when everything prints, and reads only the head version's detail", () => {
    const v = head();
    expect(quoteFinding(v, detailOf(v, []))).toEqual({ text: "Version 1 awaits Owner/Admin approval.", tone: "plain" });
    expect(quoteFinding(v, detailOf(head({ id: "v0", number: 0 }), advice))).toEqual({ text: "Version 1 awaits Owner/Admin approval.", tone: "plain" });
    expect(quoteFinding(v, null)).toEqual({ text: "Version 1 awaits Owner/Admin approval.", tone: "plain" });
  });
});

describe("text typed for the customer PDF, checked before it is sent", () => {
  it("passes a phone's curly quotes, dashes and ellipsis, composed (NFC)", () => {
    expect(customerText("Owner’s gutters – “front”…", "Work-not-included line 1")).toBe("Owner’s gutters – “front”…");
    expect(customerText("José", "Extra line 1")).toBe("José");
  });

  it("refuses what the PDF cannot print, naming the character", () => {
    expect(() => customerText("Gutters → north", "Work-not-included line 1")).toThrow(
      'Work-not-included line 1 holds "→" (U+2192), which the customer PDF cannot print. Use letters, digits and ordinary punctuation.',
    );
  });
});

describe("the margin floor beside the back-solved margin (A5, open item 10)", () => {
  it("names each figure's own test, so a floor met on gross margin is not read as the back-solved margin", () => {
    expect(FLOOR_BASIS).toBe("gross margin, (S - D) / S, before overhead");
    expect(BACK_SOLVED_BASIS).toBe("(S - D(1 + h)) / S");
    // D $10,000, h 10%, PRC-7 15%, a typed $12,222.22: gross margin 18.18% meets the floor; the back-solved margin is 10%.
    expect(approvalNoteText({ floorCheck: { known: true, value: "at or above floor" }, impliedMargin: { known: true, value: "10.0000" } })).toBe(
      "Margin floor, on gross margin, (S - D) / S, before overhead: at or above the floor. Back-solved margin, (S - D(1 + h)) / S: 10.0000%. A note, never a block.",
    );
    expect(approvalNoteText({ floorCheck: { known: false, reason: "the price is unknown" }, impliedMargin: { known: false, reason: "overhead unset (PRC-5)" } })).toBe(
      "Margin floor, on gross margin, (S - D) / S, before overhead: unknown (the price is unknown). Back-solved margin, (S - D(1 + h)) / S: unknown (overhead unset (PRC-5)). A note, never a block.",
    );
  });
});

describe("dollars typed on the Prepare form (review F6: money is never re-read)", () => {
  it("drops the dollar sign, spaces and thousands separators, and nothing else", () => {
    expect(dollarsText("$12,500.00", "Typed final price")).toBe("12500.00");
    expect(dollarsText("12,500", "Typed final price")).toBe("12500");
    expect(dollarsText("1,234,567.89", "Extra line 1, dollars")).toBe("1234567.89");
    expect(dollarsText(" 12500.00 ", "Typed final price")).toBe("12500.00");
    expect(dollarsText("350", "Extra line 1, dollars")).toBe("350");
    expect(dollarsText("", "Extra line 1, dollars")).toBe("");
    // Anything else goes to the server as typed, which refuses it (400) rather than reading it as another amount.
    expect(dollarsText("12.345", "Typed final price")).toBe("12.345");
  });

  it("refuses a decimal comma, naming the field, instead of reading 125,00 as 12500", () => {
    for (const typed of ["125,00", "12500,00", "2,75", "350,50", "1,2,3,4", "12,50.00", "$1,0000"]) {
      expect(() => dollarsText(typed, "Typed final price"), typed).toThrow(
        `Typed final price: "${typed}" has a comma that is not a thousands separator. Use a period for cents, for example 12,500.00.`,
      );
    }
  });
});

describe("a 400 named in the form's words (review F31)", () => {
  const labels = { "extras[0].amount": "The amount on extra line 2", "extras[0].description": "The description on extra line 2", "laborOverrides[0].reason": "The LAB-6 reason for House, B rear" };

  it("replaces the API path at the start of the message with the form's label", () => {
    expect(labelled("extras[0].amount is dollars with at most 2 decimals; it is never rounded.", labels)).toBe(
      "The amount on extra line 2 is dollars with at most 2 decimals; it is never rounded.",
    );
    expect(labelled("laborOverrides[0].reason is text of 1 to 500 characters.", labels)).toBe("The LAB-6 reason for House, B rear is text of 1 to 500 characters.");
  });

  it("leaves other messages as they are", () => {
    expect(labelled("extras[1].amount is too large.", labels)).toBe("extras[1].amount is too large.");
    expect(labelled("A newer version of this option exists; reload and prepare from it.", labels)).toBe("A newer version of this option exists; reload and prepare from it.");
  });
});

describe("issued and declined versions (T13)", () => {
  it("an issued version is with the customer; acceptance still waits on CLK-10, and sending is never acceptance", () => {
    expect(quoteFinding(head({ state: "issued" }), null)).toEqual({ text: "Version 1 is with the customer. Acceptance waits on price-hold days (CLK-10).", tone: "warn" });
    const valid = head({ state: "issued", validUntil: { known: true, value: "2026-12-07" }, expired: { known: true, value: false } });
    expect(quoteFinding(valid, null)).toEqual({ text: "Version 1 is with the customer; the price is valid until December 7, 2026. Sending is never acceptance.", tone: "ok" });
  });

  it("a declined version names the customer's reason", () => {
    expect(quoteFinding(head({ state: "declined", stateReason: "Synthetic: chose to wait" }), null)).toEqual({
      text: "Version 1 is declined: Synthetic: chose to wait. Prepare a new version.",
      tone: "warn",
    });
  });
});
