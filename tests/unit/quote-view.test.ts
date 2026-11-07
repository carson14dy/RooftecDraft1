import { describe, expect, it } from "vitest";

import { approvalNoteText, BACK_SOLVED_BASIS, customerText, FLOOR_BASIS, quoteFinding, type VersionDetailData, type VersionHeader } from "../../app/components/quote/view";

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
  constantsVersion: "0.5",
  pricedAt: "2026-11-07T15:00:00.000Z",
  prepared: null,
  approved: null,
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
