import { readFileSync, readdirSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { modeCellText, NO_ACTIONS, NO_PREP, NO_UI, quoteBag, type QuoteInput, type UiState } from "../../app/pages/project/quote/bag";
import {
  acceptMethod, acceptVersion, approveVersion, LOADING, prepareVersion, type JobHead, type QuoteData, type QuoteDetail, type QuotePageBody, type QuoteVersionHead, type SectionBody, type DeliveryView,
  typedDay, typedDollars, typedFinalPrice, headTypedLines, notInclLines, prepLinesFrom, prepLinesGate, typedPriceFromHead, uploadSignedCopy, withdrawVersion, returnVersion, voidVersion, declineVersion, warningsOf,
} from "../../app/pages/project/quote/data";
import { ADJ_KEY, FLOOR_KEY, HOLE_KEYS, SHOW_KEYS, WARRANTY_KEY } from "../../app/pages/project/quote/repin-keys";
import { wordKey } from "../../app/pages/project/quote/words";

// A31a P1: the Quote page's bag. The keys come from the generated page itself (PageBody and PageAfter, the project frame it draws first, and the
// approve sheet's wrapper and block in the shell's Sheets), so a key the page adds is caught here. Synthetic data only. The en/es word files are
// P2's: this test lists the words still to be added there and does not read them.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Survey2-Quote.tsx");
const sheets = read("app/ui/generated/_shell/Sheets.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const pairsOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)\?\.([A-Za-z0-9_$]+)/g)].map((m) => `${m[1]}.${m[2]}`))].sort();
const body = page.slice(page.indexOf("export function PageBody("));
const frame = read("app/ui/generated/_shell/ProjectFrame.tsx");
const sheetWrap = sheets.slice(sheets.indexOf("{(v.kitSheetS) ? <>"), sheets.indexOf("{(v.kitStale) ? <>"));
const sheetAp = sheets.slice(sheets.indexOf("{(v.kitAp?.on) ? <>"), sheets.indexOf("{(v.kitOn?.P60) ? <>"));
const TOP = [...new Set([...keysOf(body), ...keysOf(frame), ...keysOf(sheetWrap), ...keysOf(sheetAp)])];
const PAIRS = [...new Set([...pairsOf(body), ...pairsOf(frame), ...pairsOf(sheetWrap), ...pairsOf(sheetAp)])];

const JOB = "11111111-1111-1111-1111-111111111111";
const V1 = "aaaaaaaa-0000-0000-0000-000000000001";
const V2 = "aaaaaaaa-0000-0000-0000-000000000002";
const SHA = "ab".repeat(32);
const DOC = "cd".repeat(32);
const head: JobHead = { id: JOB, jobNumber: "P-1001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const person = (name: string, userId = "u1", at = "2026-12-08T15:00:00.000Z") => ({ userId, name, at });
const ver = (over: Partial<QuoteVersionHead>): QuoteVersionHead => ({
  id: V1, optionId: "o1", optionPosition: 1, optionName: "Option 1", number: 1, supersedesId: null, amendsId: null, state: "draft", stateReason: null, withdrawn: false, superseded: false,
  expired: { known: false, reason: "set when Owner/Admin approves" }, pricing: { mode: "direct-rate", basis: "cash" }, total: { known: true, value: "7550.00" },
  validUntil: { known: false, reason: "set when Owner/Admin approves" }, documentSha256: null, snapshotSha256: SHA, prepared: person("Wren Tester"), approved: null, issued: null, closed: null, accepted: null, revision: 1, ...over,
});
const CAN = { prepare: true, priceFinal: true, approve: true, accept: true, costs: true, send: true };
const quote = (versions: QuoteVersionHead[], over: Partial<QuotePageBody> = {}): QuotePageBody => ({
  project: { id: JOB, propertyId: "p1", addressLine: "700 Dash Test Ave", unit: null, city: "Sioux Falls" }, can: CAN, options: [{ id: "o1", position: 1, name: "Option 1", createdAt: "2026-12-01T00:00:00.000Z" }], versions, ...over,
});
const section = (over: Partial<SectionBody> = {}): SectionBody => ({
  id: "s1", name: "Main roof", scope: { kind: "in-scope" }, pitch: { kind: "exact", rise: "6.00" }, area: { squares: { known: true, value: "14.60" } },
  customer: { cash: { total: { known: true, value: "7300.00" } } }, labor: { known: true, value: "3100.00" }, ...over,
});
const detailOf = (version: QuoteVersionHead, over: Partial<QuoteDetail> = {}): QuoteDetail => ({
  version,
  changedPrices: [{ id: "PRC-1", what: "Base price per square, cash", default: { known: true, value: "$500.00" }, value: "$520.00", by: "Wren Tester", at: "2026-12-07T15:00:00.000Z", isCost: false, amountHidden: false }],
  view: {
    pricing: { mode: "direct-rate", basis: "cash" }, base: { known: true, value: "7300.00" }, extras: [{ description: "Gutter wrap", amount: "250.00" }], total: { known: true, value: "7550.00" },
    approvable: { ok: true, reasons: [] }, warnings: [{ code: "floor-not-checked", constant: "PRC-7", message: "margin floor not checked" } as never],
    draft: { sections: [section(), section({ id: "s2", name: "Garage", area: { squares: { known: false, reason: "not measured" } }, pitch: { kind: "unknown" }, customer: null, labor: null })], laborSquares: { knownPart: "14.60", total: { known: false, reason: "garage not measured" } }, directRate: { cash: { baseKnownPart: "7300.00" } }, labor: { knownTotal: "3100.00", total: { known: true, value: "3100.00" }, complete: true } },
    internal: { laborOverrides: [{ sectionId: "s1", amount: "3200.00", reason: "steep access" }], steepAddOns: [] },
  },
  warnings: [{ code: "floor-not-checked", constant: "PRC-7", message: "margin floor not checked" } as never],
  approvable: { ok: true, reasons: [] },
  customerPreview: { fromStoredDocument: false, lines: [{ text: "Total: $7,550.00" }, { text: "Main roof: 14.60 squares, pitch 6.00/12" }], unprintable: [], advice: [] },
  signedCopy: { attached: false },
  ...over,
});
const delivery = (over: Partial<DeliveryView> = {}): DeliveryView =>
  ({ id: "d1", purpose: "quote", channel: "email_carson_mailbox", channelText: "Email from my mailbox", mode: "manual", simulated: false, projectContactId: "c1", contactName: "Sam Example", recipient: "s***@example.test", versionId: V1, agreementId: null, files: [], status: "sent", suppressedReason: null, failedReason: null, message: null, link: null, created: null, approved: null, handed: null, sentAt: "2026-12-08T16:00:00.000Z", outcome: null, revision: 2, ...over }) as DeliveryView;

const v1 = ver({ state: "approved", number: 1, superseded: true, approved: person("Owner Tester", "u9"), documentSha256: DOC, validUntil: { known: true, value: "2026-12-30" }, expired: { known: true, value: false } });
const v2 = ver({ id: V2, number: 2, supersedesId: V1 });
const data = (over: Partial<QuoteData> = {}): QuoteData => ({
  head, overview: "unavailable", quote: quote([v1, v2]), detail: detailOf(v2), deliveries: { deliveries: [delivery()] }, draft: null, model: null, levels: null, assignedToMe: null, compare: null, ...over,
});
const input = (over: Partial<QuoteInput> = {}): QuoteInput => ({ jobId: JOB, role: "owner_admin", userId: "u1", data: data(), now: new Date("2026-12-10T16:00:00Z"), offline: false, ui: NO_UI, act: NO_ACTIONS, ...over });
const bag = (over: Partial<QuoteInput> = {}) => quoteBag(input(over));
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));
const ui = (over: Partial<UiState> = {}): UiState => ({ ...NO_UI, ...over });

describe("the Quote bag's keys", () => {
  it("holds every key PageBody, PageAfter, the project frame and the approve sheet read, each defined", () => {
    expect(TOP.length).toBeGreaterThan(150);
    const b = bag({ ui: ui({ sheet: "ap" }) });
    expect(TOP.filter((k) => !(k in b))).toEqual([]);
    expect(TOP.filter((k) => b[k] === undefined)).toEqual([]);
  });

  it("holds every second-level key too (pgV.rows, kitChips.PRC3, pgTp.price, kitAp.total, shp.PGACC and the rest)", () => {
    expect(PAIRS.length).toBeGreaterThan(150);
    for (const b of [bag({ ui: ui({ sheet: "ap" }) }), bag({ role: "general_contractor" })]) {
      const missing = PAIRS.filter((p) => {
        const [a, k] = p.split(".") as [string, string];
        const o = b[a] as Record<string, unknown> | undefined;
        return !o || typeof o !== "object" || !(k in o);
      });
      expect(missing).toEqual([]);
    }
  });

  it("holds every key in the loading, denied, missing, unavailable, withheld, no-version and Crew states too", () => {
    const states = [
      LOADING, data({ head: "denied" }), data({ quote: "missing" }), data({ head: "unavailable" }), data({ detail: "unavailable" }), data({ quote: quote([]), detail: null }),
      data({ quote: quote([v1, v2], { amountsWithheld: true }), detail: null }),
    ];
    for (const d of states) {
      const b = bag({ data: d });
      expect(TOP.filter((k) => !(k in b)), JSON.stringify(Object.keys(d))).toEqual([]);
    }
    expect(TOP.filter((k) => !(k in bag({ role: "crew" })))).toEqual([]);
  });

  it("draws nothing while loading, and a permission panel for a job that cannot be opened", () => {
    expect(bag({ data: LOADING })).toMatchObject({ shPageOk: false, shPageDenied: false, kitFrOn: false, pgFull: false });
    expect(bag({ data: data({ head: "denied" }) })).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "Permission needed", shPermHref: "/pipeline" });
    expect(bag({ data: data({ quote: "missing" }) })).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bag({ data: data({ quote: "unavailable" }) })).toMatchObject({ shPageDenied: true, shPermTitle: "Could not load the job" });
    expect(bag({ role: "crew" })).toMatchObject({ shPageDenied: true });
  });

  it("uses the live branch: pgFull on, pgOther off, every drawn-sample show key false, nothing but the data-driven cards", () => {
    expect(SHOW_KEYS).toHaveLength(5);
    expect(SHOW_KEYS).toContain("pgShowPlan");
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as const) {
      const b = bag({ role });
      expect(b).toMatchObject({ pgFull: true, pgOther: false, pgEmpty: false, pgNotOwn: false, shPageOk: true, kitFrOn: true, kitStale: false });
      for (const k of SHOW_KEYS) expect(b[k], `${role} ${k}`).toBe(false);
      expect((b.kitFrTabsList as Array<{ label: string; cur: string | null }>).find((x) => x.cur === "page")?.label).toBe("Quote");
    }
    const none = bag({ data: data({ quote: quote([]), detail: null }) });
    expect(none).toMatchObject({ pgFull: true, pgPrepShow: true, pgVerList: [] });
    expect((none.pgT as Record<string, string>).prepBtn).toBe("Prepare version 1…");
  });
});

describe("the version being read", () => {
  it("lists the versions newest first, states in the design's words, and marks the one shown", () => {
    const b = bag();
    const list = b.pgVerList as Array<{ vl: string; word: string; pressed: string }>;
    expect(list.map((x) => [x.vl, x.word, x.pressed])).toEqual([["v2", "Sent for approval", "true"], ["v1", "Superseded", "false"]]);
    expect(b.pgV).toMatchObject({ v: 2, old: false, modeText: "Direct rate, cash", totalKnown: true, totalText: "$7,550.00", bigText: "$7,550.00", ready: true, apActs: true, apOff: false });
    expect(b.pgT).toMatchObject({ qh: "Quote, version 2", prepBtn: "Prepare version 3…" });
  });

  it("shows the engine's total and each section's price and says unknown, with the engine's reason, where it is unknown", () => {
    const b = bag();
    const rows = (b.pgV as { rows: Array<Record<string, unknown>> }).rows;
    expect(rows[0]).toMatchObject({ label: "Main roof", sq: "14.60", pitch: "6.00/12", known: true, priceT: "$7,300.00", laborT: "$3,100.00" });
    expect(rows[1]).toMatchObject({ label: "Garage", sq: "not measured", pitch: "not measured", known: false, priceT: "", nmO: true });
    const unknownTotal = bag({ data: data({ quote: quote([v1, ver({ id: V2, number: 2, total: { known: false, reason: "garage not measured" } })]), detail: detailOf(ver({ id: V2, number: 2, total: { known: false, reason: "garage not measured" } }), { approvable: { ok: false, reasons: ["The garage is not measured."] } }) }) });
    expect(unknownTotal.pgV).toMatchObject({ totalKnown: false, totalBare: true, bigText: "Unknown", knownLine: true, knownText: "$7,300.00", apOff: false, ready: false, showBlk: true, blkText: "Blocked, 1 reason" });
    expect((unknownTotal.pgV as { blocks: Array<{ text: string }> }).blocks).toEqual([{ pitch: true, text: " The garage is not measured." }]);
    expect(text(unknownTotal)).not.toContain('"totalText":"$0');
  });

  it("says a version is out of date when the flag reads true, to every role but the General contractor, and only then", () => {
    const LINE = "Measurements or prices changed after version 2 was prepared. Prepare version 3 to price the change.";
    const flagged = (value: boolean) => ver({ id: V2, number: 2, supersedesId: V1, state: "approved", outOfDate: { known: true, value, reasons: value ? ["measurements"] : [] } });
    const withFlag = (value: boolean, role: QuoteInput["role"] = "owner_admin") => {
      const v = flagged(value);
      return bag({ role, data: data({ quote: quote([v1, v]), detail: detailOf(v) }) }).pgV as { noteLine: string };
    };
    expect(withFlag(true).noteLine).toBe(LINE);
    expect(withFlag(false).noteLine).toBe("");
    expect(withFlag(true, "general_contractor").noteLine).toBe("");
    expect((bag().pgV as { noteLine: string }).noteLine).toBe("");
    const none = ver({ id: V2, number: 2, supersedesId: V1, state: "accepted", outOfDate: null });
    expect((bag({ data: data({ quote: quote([v1, none]), detail: detailOf(none) }) }).pgV as { noteLine: string }).noteLine).toBe("");
  });

  it("reads an older version as it was, and offers Back to the newest", () => {
    const b = bag({ data: data({ detail: detailOf(v1) }) });
    expect(b.pgV).toMatchObject({ v: 1, old: true, apActs: false, endLine: "", supLine: "Superseded by version 2. It can no longer be approved or accepted.", lineNote: "· superseded by v2" });
    expect(b.pgT).toMatchObject({ qh: "Quote, version 1", back: "Back to version 2" });
    expect((b.pgCv as { cap: string; link: boolean; href: string })).toMatchObject({ link: true, href: `/api/quote-versions/${V1}/document.pdf` });
    expect((b.pgCv as { cap: string }).cap).toBe("Stored copy. Fingerprint cdcd…cdcd is bound to version 1.");
  });

  it("offers Approve on a superseded draft, which the server answers with a warning (2026-12-16); an approved superseded version has none", () => {
    const draft = ver({ id: V1, number: 1, state: "draft", superseded: true });
    const b = bag({ data: data({ quote: quote([draft, ver({ id: V2, number: 2 })]), detail: detailOf(draft) }) });
    expect(b.pgV).toMatchObject({ v: 1, old: true, apActs: true, apOff: false, apWhy: "Version 1 has a newer version. Approving it asks you to acknowledge that.", supLine: "Superseded by version 2. Approving it asks you to acknowledge that, and it can no longer be accepted." });
    expect(bag({ ui: ui({ sheet: "ap" }), data: data({ quote: quote([draft, ver({ id: V2, number: 2 })]), detail: detailOf(draft) }) }).kitAp).toMatchObject({ on: true, off: false });
    expect(bag({ role: "estimator", data: data({ quote: quote([draft, ver({ id: V2, number: 2 })], { can: { ...CAN, approve: false } }), detail: detailOf(draft) }) }).pgV).toMatchObject({ apActs: false });
    expect(bag({ data: data({ detail: detailOf(v1) }) }).pgV).toMatchObject({ apActs: false });
  });

  it("offers Record acceptance with no valid-until date and says it asks for an Acknowledge (2026-12-16)", () => {
    const approved = ver({ id: V2, number: 2, state: "approved", approved: person("Owner Tester", "u9"), documentSha256: DOC, validUntil: { known: false, reason: "unset (CLK-10)" }, expired: { known: false, reason: "unset (CLK-10)" } });
    const b = bag({ data: data({ quote: quote([approved]), detail: detailOf(approved) }) });
    expect(b).toMatchObject({ pgAccShow: true, pgAccOff: false, pgAccWhy: "This version has no valid-until date. Recording its acceptance asks you to acknowledge that." });
    expect((b.pgHold as { text: string }).text).toBe("This version has no valid-until date. Recording its acceptance asks you to acknowledge that.");
    expect(bag({ offline: true, data: data({ quote: quote([approved]), detail: detailOf(approved) }) })).toMatchObject({ pgAccOff: true });
  });

  it("builds the approve sheet P-40 on the shell's generic sheet, with the changed-price list and the date field", () => {
    const closed = bag();
    expect(closed).toMatchObject({ kitSheetS: false, kitOn: {} });
    const b = bag({ ui: ui({ sheet: "ap", ap: { until: "Dec 30, 2026", err: "", msg: "" } }) });
    expect(b).toMatchObject({ kitSheetS: true, kitSheetId: "P-40", kitSheetTitle: "Approve quote v2, P-1001?", kitSheetW: "width:440px", kitStale: false, kitF: { until: "Dec 30, 2026" } });
    expect(b.kitAp).toMatchObject({ on: true, isCo: false, version: "Quote v2 · P-1001", total: "$7,550.00", unknown: false, hasChg: true, off: false, label: "Approve" });
    expect((b.kitAp as { chg: Array<{ t: string }> }).chg[0]!.t).toContain("Base price per square, cash (PRC-1): default $500.00, used $520.00");
    expect(bag({ ui: ui({ sheet: "ap", ap: { until: "x", err: "Enter a date like Nov 30, 2026.", msg: "" } }) })).toMatchObject({ kitBad: { until: "true" }, kitErr: { until: "Enter a date like Nov 30, 2026." } });
    // An unknown total no longer switches the sheet's button off (2026-12-16): the server asks for an Acknowledge instead.
    const unknown = bag({ ui: ui({ sheet: "ap" }), data: data({ detail: detailOf(ver({ id: V2, number: 2, total: { known: false, reason: "unknown" } }), { approvable: { ok: false, reasons: ["unknown"] } }) }) });
    expect(unknown.kitAp).toMatchObject({ unknown: true, off: false, total: "unknown" });
  });

  it("asks for a typed date when the price-hold days are unset, and offers the typed price to the Owner only", () => {
    const unset = ver({ id: V2, number: 2, validUntil: { known: false, reason: "unset (CLK-10)" } });
    const b = bag({ data: data({ quote: quote([v1, unset]), detail: detailOf(unset) }) });
    expect(b).toMatchObject({ pgHoldShow: true, pgOwner: true, pgUntilHelp: "Required, because the price-hold days are not set (CLK-10)." });
    expect(bag({ role: "project_manager" }).pgOwner).toBe(false);
  });

  it("walks the typed price through its check, its confirm sheet and its label", () => {
    const b = bag({ ui: ui({ sheet: "tp", fold: true, tpOk: { price: "8950.00", until: "2026-12-30", why: "Customer asked" }, tp: { price: "8,950.00", until: "Dec 30, 2026", why: "Customer asked" } }) });
    expect(b).toMatchObject({ pgFold: true, shp: expect.objectContaining({ PGTP: true }), pgTpLabel: "Approve" });
    expect(b.pgTpOk).toMatchObject({ vText: "Quote version 2 · P-1001", priceT: "$8,950.00", costT: "$3,100.00" });
    expect(b.pgTp).toEqual({ price: "8,950.00", until: "Dec 30, 2026", why: "Customer asked" });
  });
});

describe("the compare view's pricing mode", () => {
  it("says the mode in the words the page uses, never the stored code", () => {
    expect(modeCellText("direct-rate (cash)")).toBe("Direct rate, cash");
    expect(modeCellText("direct-rate (insurance)")).toBe("Direct rate, insurance");
    expect(modeCellText("cost-derived")).toBe("Cost-derived");
    expect(modeCellText("final-entered")).toBe("Typed final price");
    expect(modeCellText("unknown (not set)")).toBe("unknown (not set)");
    const compare = { a: { number: 1, state: "approved", withdrawn: false }, b: { number: 2, state: "approved", withdrawn: false }, changedRows: 1, rows: [
      { group: "pricing", key: "pricing", label: "Pricing mode", diff: "changed", a: { known: true, text: "direct-rate (cash)" }, b: { known: true, text: "final-entered" } },
    ] };
    const b = bag({ data: data({ compare } as never) });
    expect((b.pgCmp as { rows: Array<{ a: string; b: string }> }).rows).toMatchObject([{ a: "Direct rate, cash", b: "Typed final price" }]);
    expect(JSON.stringify((b.pgCmp as { what: unknown }).what)).not.toMatch(/direct-rate|final-entered/);
  });
});

describe("what each role is offered", () => {
  it("gives the Owner approve, return, void, the hand-over and acceptance in their states, and Sales and the Project manager no hand-over", () => {
    const approved = ver({ id: V2, number: 2, state: "approved", approved: person("Owner Tester", "u9"), documentSha256: DOC, validUntil: { known: true, value: "2026-12-30" }, expired: { known: true, value: false } });
    const d = data({ quote: quote([approved]), detail: detailOf(approved) });
    const owner = bag({ data: d });
    expect(owner).toMatchObject({ pgAccShow: true, pgAccOff: false, pgMoreShow: true, pgSignShow: true });
    expect(owner.pgSend).toMatchObject({ show: true, wait: false });
    expect((owner.pgMore as Array<{ label: string }>).map((m) => m.label)).toEqual(["Void version 2…", "Mark declined…"]);
    for (const role of ["project_manager", "estimator"] as const) {
      const b = bag({ role, data: data({ quote: quote([approved], { can: { ...CAN, send: false, accept: false, priceFinal: false } }), detail: detailOf(approved) }) });
      expect(b.pgSend).toMatchObject({ show: false }); // E2 is blocked: the hand-over is off
      expect(b).toMatchObject({ pgAccShow: false, pgMoreShow: false, pgSignShow: false, pgOwner: false });
      // Even if the server's flags said otherwise, the role keeps it off.
      expect(bag({ role, data: d }).pgSend).toMatchObject({ show: false });
      expect(bag({ role, data: d }).pgSignShow).toBe(false);
    }
  });

  it("shows Sales their own waiting draft as waiting, with Withdraw and no submit-with-a-note", () => {
    const mine = bag({ role: "estimator", userId: "u1", data: data({ quote: quote([v1, v2], { can: { ...CAN, approve: false, accept: false, priceFinal: false, costs: false, send: false } }) }) });
    expect(mine.pgV).toMatchObject({ salesActs: true, subNot: false, subYes: true, apActs: false });
    expect(mine).toMatchObject({ pgPrepOff: true, pgPrepWhy: "Withdraw the request to change the quote.", pgCosts: false });
    expect(((mine.pgV as { pills: Array<{ text: string }> }).pills[1]!.text)).toMatch(/^Sent for approval/);
    expect((bag({ role: "estimator", userId: "other" }).pgV as { salesActs: boolean }).salesActs).toBe(false);
  });

  it("keys off the prepare controls that have no engine behind them", () => {
    const b = bag({ ui: ui({ sheet: "prep" }) });
    expect(b).toMatchObject({ pgPrWarr: [], pgPrDisc: [], shp: expect.objectContaining({ PGPREP: true, PGOFF: false }) });
    expect((b.pgPrModes as Array<{ label: string }>).map((m) => m.label)).toEqual(["Direct rate, cash", "Direct rate, insurance", "Cost-derived", "Typed final price"]);
    expect((bag({ role: "estimator", data: data({ quote: quote([v1, v2], { can: { ...CAN, priceFinal: false, costs: false } }) }) }).pgPrModes as unknown[]).length).toBe(2);
    expect((b.pgV as { rows: Array<{ canBack: boolean }> }).rows.every((r) => !r.canBack)).toBe(true);
  });

  it("wires acceptance: the four ways, and a note that is the person's", () => {
    const b = bag({ ui: ui({ sheet: "acc", acc: { how: "Email reply", note: "yes by email" } }) });
    expect((b.pgAccHow as Array<{ label: string; pressed: string }>).map((h) => [h.label, h.pressed])).toEqual([["Signed paper", "false"], ["Email reply", "true"], ["Text reply", "false"], ["In person", "false"]]);
    expect(b.pgAcc).toMatchObject({ v: 2, note: "yes by email" });
  });
});

describe("the General contractor's bag", () => {
  // The fixture is the full, unstripped body with every flag true: the bag's own role gate is what is tested, not what the server left out.
  const gcBag = bag({ role: "general_contractor", data: data({ assignedToMe: true, deliveries: "denied" }) });

  it("holds versions, states, each section's area, pitch and scope line, and no price, total, preview, fold, margin warning or action", () => {
    const rows = (gcBag.pgV as { rows: Array<Record<string, unknown>> }).rows;
    expect(rows.map((r) => [r.label, r.sq, r.pitch, r.gcText, r.priceT, r.known, r.laborT])).toEqual([["Main roof", "14.60", "6.00/12", "In scope", "", false, "unknown"], ["Garage", "not measured", "not measured", "In scope, not measured", "", false, "unknown"]]);
    expect((gcBag.pgVerList as unknown[]).length).toBe(2);
    expect(gcBag).toMatchObject({ pgGc: true, pgNoGc: false, pgAmt: false, pgCosts: false, pgMargin: false, pgOwner: false, pgFold: false, pgCv0: false, pgHoldShow: false, pgAccShow: false, pgSignShow: false, pgMoreShow: false, pgPrepShow: false, pgPrSecs: [] });
    expect(gcBag.pgV).toMatchObject({ totalKnown: false, totalText: "", totalBare: false, totalLink: false, bigText: "", knownLine: false, knownText: "", lines: [], adj: [], hasAdj: false, laborText: "", apActs: false, salesActs: false, showBlk: false, untilLine: false, hasRate: false });
    expect(gcBag.pgSend).toMatchObject({ show: false, hasRec: false, wait: false });
    expect(gcBag.pgCv).toMatchObject({ lines: [], bad: [], link: false, href: "" });
    expect(gcBag.pgSigned).toEqual([]);
    expect(gcBag.kitAp).toMatchObject({ on: false });
    // Every action the page could call is off or absent: the buttons these keys gate are not drawn for him.
    const b = gcBag as Record<string, unknown>;
    for (const k of ["pgApOpen", "pgReturn", "pgSubmit"]) expect(typeof b[k]).toBe("function");
    expect(b.pgPrepShow).toBe(false);
  });

  it("carries no dollar figure, no preview line and no version total anywhere in its output", () => {
    const t = text(gcBag);
    expect(t).not.toMatch(/\$\s?\d/);
    expect(t).not.toMatch(/7550|7300|3100|7,550|7,300/);
    expect(t).not.toContain("Total:");
    expect(t).not.toContain("margin floor");
    expect(t).not.toContain("Gutter wrap");
    expect(t).not.toMatch(/PRC-\d|CLK-\d|LAB-\d|MAT-\d/);
  });

  it("shows the Sent history read only, and an empty one where the server refuses the read", () => {
    expect(gcBag).toMatchObject({ pgShReady: true, pgShUnavail: false, pgDelNone: true });
    const withRows = bag({ role: "general_contractor", data: data({ assignedToMe: true }) });
    const rows = withRows.kitDelRowsJob as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: "Quote v1, P-1001 to Sam Example", status: "Sent", step1: false, step2: false, canWithdraw: false });
    expect(text(withRows)).not.toMatch(/\$\s?\d/);
  });
});

describe("the General contractor's body as the server sends it (amountsWithheld set)", () => {
  // The server strips amounts for his role and sets amountsWithheld: that is not the "another rep's job" panel, he reads versions and states.
  const stripped = bag({ role: "general_contractor", data: data({ quote: { ...quote([v1, v2]), amountsWithheld: true as const }, assignedToMe: true }) });
  it("survives the keys the server strips (a section's labor squares total, directRate, labor)", () => {
    const d = detailOf(v2);
    const { total: _t, ...squares } = d.view!.draft!.laborSquares!;
    const { directRate: _d, labor: _l, ...rest } = d.view!.draft!;
    const body = detailOf(v2, { view: { ...d.view, draft: { ...rest, laborSquares: squares } } });
    const b = bag({ role: "general_contractor", data: data({ quote: { ...quote([v1, v2]), amountsWithheld: true as const }, detail: body, assignedToMe: true }) });
    expect(b).toMatchObject({ pgFull: true, pgNotOwn: false });
    expect((b.pgV as { sqLine: string }).sqLine).toBe("");
  });
  it("takes the read-only version branch, not the other-rep panel", () => {
    expect(stripped).toMatchObject({ pgFull: true, pgNotOwn: false, pgGc: true, pgAmt: false, pgCv0: false, pgFold: false, pgMargin: false });
    expect((stripped.pgVerList as unknown[]).length).toBe(2);
    expect((stripped.pgV as { rows: Array<{ label: string; sq: string }> }).rows.map((r) => [r.label, r.sq])).toEqual([["Main roof", "14.60"], ["Garage", "not measured"]]);
    expect(text(stripped)).not.toMatch(/\$\s?\d|7550|7300/);
  });
});

describe("Sales on another rep's job (amountsWithheld)", () => {
  const withheld = quote([ver({ total: undefined }), ver({ id: V2, number: 2, total: undefined })], { amountsWithheld: true });
  it("draws the design's panel and no amount, even from a body that still carries them", () => {
    for (const q of [withheld, { ...quote([v1, v2]), amountsWithheld: true as const }]) {
      const b = bag({ role: "estimator", data: data({ quote: q, detail: detailOf(v2) }) });
      expect(b).toMatchObject({ pgFull: false, pgNotOwn: true, shPageOk: true, pgOther: false });
      expect((b.pgT as { noH: string; noP: string }).noH).toBe("This quote is on another person’s job");
      expect(text(b)).not.toMatch(/\$\s?\d|7550|7300/);
      expect(b.pgVerList).toEqual([]);
      for (const k of SHOW_KEYS) expect(b[k]).toBe(false);
    }
  });
});

describe("a sample job's totals say SAMPLE prices (sample 2c); a real job's do not", () => {
  const sampleHead = { ...head, sample: true } as JobHead;
  const parts = (b: Record<string, unknown>) => JSON.stringify([(b.pgV as { totalText?: string; bigText?: string } | undefined)?.totalText, (b.pgV as { bigText?: string } | undefined)?.bigText, (b.kitAp as { totalLabel: string }).totalLabel]);
  it("adds the words beside the page total, the big total and the approve sheet's total", () => {
    const s = bag({ data: data({ head: sampleHead }), ui: ui({ sheet: "ap", ap: { until: "Dec 30, 2026", err: "", msg: "" } }) });
    expect(JSON.stringify(s, (_k, v) => (typeof v === "function" ? undefined : v))).toContain("$7,550.00 (SAMPLE prices)");
    expect((s.kitAp as { totalLabel: string }).totalLabel).toBe("Total (SAMPLE prices)");
  });
  it("adds nothing for a real job, or one whose head does not say sample", () => {
    for (const h of [head, { ...head, sample: false } as JobHead]) {
      const r = bag({ data: data({ head: h }), ui: ui({ sheet: "ap", ap: { until: "Dec 30, 2026", err: "", msg: "" } }) });
      expect(JSON.stringify(r, (_k, v) => (typeof v === "function" ? undefined : v))).not.toContain("SAMPLE");
      expect((r.kitAp as { totalLabel: string }).totalLabel).toBe("Total");
      expect(parts(r)).not.toContain("SAMPLE");
    }
  });
});

describe("no design sample text reaches the bag", () => {
  it("holds no sample name, job number or design address in any role, state or sheet", () => {
    const states: Array<Partial<QuoteInput>> = [];
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as const) {
      for (const sheet of ["", "ap", "prep", "tp", "acc", "cmp", "hist", "more"] as const) states.push({ role, ui: ui({ sheet }) });
    }
    states.push({ data: LOADING }, { data: data({ quote: quote([]), detail: null }) }, { data: data({ quote: quote([v1, v2], { amountsWithheld: true }), detail: null }), role: "estimator" });
    for (const s of states) {
      const t = text(bag(s));
      expect(t, JSON.stringify(s.role)).not.toMatch(/P-1041|P-1043|P-1039|Morgan Tate|Larkspur|Carson|Gabe|Allen|Eli |Jaran|\.dc\.html|#job=/);
    }
  });
});

// A31a R: the re-pin's holes and gates. The design's logic returns the sample's old strings; the live bag returns the job's own words and addresses, or
// nothing where the branch is not drawn.
describe("the re-pin's holes and gates", () => {
  it("names every hole and gate the generated page reads, each defined, and gates the warranty fieldset off", () => {
    for (const k of [...HOLE_KEYS, WARRANTY_KEY, ADJ_KEY, FLOOR_KEY]) expect(TOP, k).toContain(k);
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as const) {
      const b = bag({ role });
      for (const k of HOLE_KEYS) expect(typeof b[k], `${role} ${k}`).toBe("string");
      expect(b[WARRANTY_KEY], role).toBe(false);
      expect(b[ADJ_KEY], `${role} the engine-less adjustments fieldset is off`).toBe(false);
    }
  });

  it("words the prepare sheet's steep add-on label from the chosen section's own pitch, and the typed-price fold and floor row from the engine", () => {
    const draft = { sections: [section({ id: "s1", name: "Back", pitch: { kind: "exact", rise: "8.50" } }), section({ id: "s2", name: "Garage", pitch: { kind: "unknown" } })], workNotIncluded: [] } as never;
    const b = bag({ data: data({ draft }) });
    expect(b.pgPrStLab).toBe("Steep add-on for the 8.50/12 section, dollars");
    expect(bag({ data: data({ draft }), ui: ui({ prep: { ...NO_PREP, labSec: "s2" } }) }).pgPrStLab).toBe("Steep add-on for the chosen section, dollars");
    expect(b.pgPrStLab).not.toContain("7.00");
    expect(b.pgFoldText).toBe("The typed price replaces the computed total.");
    expect(b).toMatchObject({ pgTpFloorShow: true, pgTpFloorText: "not checked · PRC-7" });
    const none = bag({ data: data({ detail: detailOf(v2, { warnings: [] }) }) });
    expect(none).toMatchObject({ pgTpFloorShow: false, pgTpFloorText: "" });
    // Not by cost.read: Sales and the Project manager read the margin-floor warning whether or not they read costs; the General contractor never does (c-asphalt.md:51).
    for (const role of ["estimator", "project_manager", "owner_admin"] as const) {
      expect(bag({ role, data: data({ quote: quote([v1, v2], { can: { ...CAN, costs: false } }) }) }), `${role} without costs`).toMatchObject({ pgTpFloorShow: true, pgTpFloorText: "not checked · PRC-7" });
    }
    expect(bag({ role: "general_contractor", data: data({ quote: quote([v1, v2], { can: { ...CAN, costs: true } }) }) })).toMatchObject({ pgTpFloorShow: false, pgTpFloorText: "" });
  });

  it("shows the margin-floor warning at approval to the Owner, the Project manager and Sales, with or without cost.read, and never to the General contractor", () => {
    for (const role of ["owner_admin", "project_manager", "estimator"] as const) {
      for (const costs of [true, false]) {
        expect(bag({ role, data: data({ quote: quote([v1, v2], { can: { ...CAN, costs } }) }) }), `${role} costs=${costs}`).toMatchObject({ pgMargin: true });
      }
    }
    // The warning's own list is drawn on an approvable draft even when nothing blocks.
    expect(bag({ role: "project_manager", data: data({ quote: quote([v1, v2], { can: { ...CAN, costs: false } }) }) }).pgV).toMatchObject({ showBlocks: true, blocks: [] });
    expect(bag({ role: "project_manager", data: data({ detail: detailOf(v2, { warnings: [] }) }) })).toMatchObject({ pgMargin: false });
    expect(bag({ role: "project_manager", data: data({ detail: detailOf(v2, { warnings: [] }) }) }).pgV).toMatchObject({ showBlocks: false });
    expect(bag({ role: "general_contractor", data: data({ quote: quote([v1, v2], { can: { ...CAN, costs: true } }) }) })).toMatchObject({ pgMargin: false });
  });

  it("fills the links with the job's own address, never the sample job's", () => {
    const b = bag();
    expect(b).toMatchObject({
      pgHrefAgr: `/projects/${JOB}/agreement`, pgHrefCo: `/projects/${JOB}/production`, pgHrefGar: `/projects/${JOB}/measure`, pgHrefMeas: `/projects/${JOB}/measure`, pgHrefChk: `/projects/${JOB}/measure`,
      pgHrefTotal: "#pg-tot-h",
    });
    const viaOffice = bag({ office: { $link: (file: string, hash: string) => `/x/${file}${hash}` } as never });
    expect(viaOffice).toMatchObject({ pgHrefGar: `/x/Project-Measure#job=${JOB}&s=garage`, pgHrefChk: `/x/Project-Measure#job=${JOB}&s=checklist` });
  });

  it("words the return button, the sent-for-approval line and the version line from the version", () => {
    const b = bag();
    expect(b).toMatchObject({ pgReturnLabel: "Return to Wren Tester…", pgAccVer: "Quote v2 · P-1001" });
    expect(bag({ data: data({ quote: quote([v1, ver({ id: V2, number: 2, supersedesId: V1, prepared: { userId: "u1", name: null as never, at: "2026-12-08T15:00:00.000Z" } })]), detail: null }) }).pgReturnLabel).toBe("Return to the estimator…");
    expect(String(b.pgSubSentText)).toMatch(/^Sent for approval · /);
    expect(String(b.pgSubSentText)).toContain("Dec");
    expect(bag({ data: data({ quote: quote([]), detail: null }) }).pgSubSentText).toBe("Sent for approval");
  });

  it("shows the overhead chip for the roles that see cost settings, and nothing for the General contractor", () => {
    expect(String(bag().pgOhChip)).toContain("PRC-8");
    expect(bag({ role: "general_contractor" }).pgOhChip).toBe("");
  });

  it("draws the as-of line only offline and only when the time the data was read is known", () => {
    const at = new Date("2026-12-10T16:05:00Z");
    expect(bag({ offline: true, fetchedAt: at })).toMatchObject({ pgAsOf: true, pgAsOfText: "As of 10:05 am" });
    expect(bag({ offline: true })).toMatchObject({ pgAsOf: false, pgAsOfText: "" });
    expect(bag({ offline: false, fetchedAt: at })).toMatchObject({ pgAsOf: false, pgAsOfText: "" });
  });

  it("leaves the gated cards' own texts and the Sales note placeholders empty", () => {
    const b = bag();
    for (const k of ["pgPlanStreet", "pgAskWho", "pgInspLink", "pgHoldRepText", "pgSubNotePh", "pgOffWhyPh"]) expect(b[k], k).toBe("");
  });
});

describe("the words", () => {
  it("makes one word-file key per fixed sentence, none shared by two sentences, and lists them for P2", () => {
    const dir = new URL("../../app/pages/project/quote/", import.meta.url);
    const found = new Map<string, string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && n !== "words.ts")) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const m of src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"\)|\btp\("((?:[^"\\]|\\.)*)"/g)) {
        const sentence = JSON.parse(`"${m[1] ?? m[2]}"`) as string;
        const key = wordKey(sentence);
        expect(key.startsWith("app.")).toBe(true);
        const same = (a: string) => a.replace(/[….]+$/, "");
        expect(same(found.get(key) ?? sentence), key).toBe(same(sentence));
        found.set(key, sentence);
      }
    }
    expect(found.size).toBeGreaterThan(100);
  });
});

describe("the calls", () => {
  const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const prepared = (id = V2) => detailOf(ver({ id, number: 2, snapshotSha256: SHA, revision: 1 }));

  it("prepares a typed final price and approves it; when approve fails the draft stays, and a retry only approves", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url.endsWith("/quote-versions")) return ok(prepared(), 201);
      return calls.filter((c) => c.url.endsWith("/approve")).length === 1 ? ok({ error: "stale_revision", message: "This record changed." }, 409) : ok({ version: {}, documentSha256: DOC });
    }) as unknown as typeof fetch;
    const first = await typedFinalPrice({ projectId: JOB, headId: V1, total: "8950.00", validUntil: "2026-12-30", key: "key-12345678", workNotIncluded: [] }, f);
    expect(first.done.ok).toBe(false);
    expect(first.prepared).toEqual({ id: V2, revision: 1, snapshotSha256: SHA });
    expect(calls.map((c) => c.url)).toEqual([`/api/projects/${JOB}/quote-versions`, `/api/quote-versions/${V2}/approve`]);
    expect(calls[0]!.body).toMatchObject({ idempotencyKey: "key-12345678", expectedHeadVersionId: V1, pricing: { mode: "final-entered", total: "8950.00" } });
    expect(typeof calls[0]!.body.pricing.total).toBe("string");
    expect(calls[1]!.body).toEqual({ revision: 1, snapshotSha256: SHA, validUntil: "2026-12-30" });
    const retry = await typedFinalPrice({ projectId: JOB, headId: V1, total: "8950.00", validUntil: "2026-12-30", key: "key-12345678", workNotIncluded: [], prepared: first.prepared }, f);
    expect(retry.done.ok).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([`/api/projects/${JOB}/quote-versions`, `/api/quote-versions/${V2}/approve`, `/api/quote-versions/${V2}/approve`]);
  });

  it("a typed final price keeps the newest version's typed work-not-included lines in the body it sends", async () => {
    const bodies: any[] = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/quote-versions")) bodies.push(JSON.parse(String(init?.body)));
      return url.endsWith("/quote-versions") ? ok(prepared(), 201) : ok({ version: {}, documentSha256: DOC });
    }) as unknown as typeof fetch;
    await typedFinalPrice({ projectId: JOB, headId: V1, total: "8950.00", validUntil: null, key: "key-12345678", workNotIncluded: ["Gutters and downspouts"] }, f);
    expect(bodies[0]).toMatchObject({ pricing: { mode: "final-entered", total: "8950.00" }, extras: [], workNotIncluded: ["Gutters and downspouts"] });
  });

  it("reads the newest version's typed lines: from the page's own read when it is the head, else from the head, and refuses to go on when unread", async () => {
    const withLines = detailOf(ver({ id: V1 }), { view: { ...detailOf(ver({})).view!, workNotIncluded: { excluded: [], typed: ["Gutters and downspouts"] } } });
    const never = vi.fn() as unknown as typeof fetch;
    expect(await headTypedLines(V1, withLines, never)).toEqual({ ok: true, body: ["Gutters and downspouts"] });
    expect(never).not.toHaveBeenCalled();
    const urls: string[] = [];
    const read = vi.fn(async (url: string) => { urls.push(url); return ok(withLines); }) as unknown as typeof fetch;
    expect(await headTypedLines(V1, detailOf(ver({ id: V2 })), read)).toEqual({ ok: true, body: ["Gutters and downspouts"] });
    expect(urls).toEqual([`/api/quote-versions/${V1}`]);
    expect(await headTypedLines(null, null, never)).toEqual({ ok: true, body: [] });
    const down = vi.fn(async () => { throw new TypeError("network"); }) as unknown as typeof fetch;
    expect(await headTypedLines(V1, null, down)).toMatchObject({ ok: false });
  });

  describe("the Prepare sheet waits for the head's typed lines", () => {
    const lines = detailOf(ver({ id: V1 }), { view: { ...detailOf(ver({})).view!, workNotIncluded: { excluded: [], typed: ["Gutters and downspouts", "Fence"] } } });
    const never = vi.fn() as unknown as typeof fetch;

    it("fills the box from the head's typed lines, and keeps a box the person already typed in", async () => {
      const r = await headTypedLines(V1, lines, never);
      expect(prepLinesFrom(r, "")).toEqual({ state: "read", box: "Gutters and downspouts\nFence", error: "" });
      expect(prepLinesFrom(r, "My own line")).toMatchObject({ state: "read", box: "My own line" });
    });

    it("refuses while the lines are pending or unread, so no request is sent from a blank box", async () => {
      const send = vi.fn() as unknown as typeof fetch;
      const down = vi.fn(async () => { throw new TypeError("network"); }) as unknown as typeof fetch;
      const failed = prepLinesFrom(await headTypedLines(V1, null, down), "");
      expect(failed).toMatchObject({ state: "unread", box: "" });
      expect(failed.error).toMatch(/could not be read/);
      for (const state of ["pending", "unread", failed.state] as const) {
        expect(prepLinesGate(state)).toMatch(/Reload the page/);
      }
      // prepGo sends only when the gate is open: with it shut, prepareVersion is never called.
      if (prepLinesGate(failed.state) === null) await prepareVersion(JOB, { idempotencyKey: "key-12345678", expectedHeadVersionId: V1, pricing: { mode: "cost-derived" }, extras: [], workNotIncluded: notInclLines(failed.box), laborOverrides: [], steepAddOns: [] }, send);
      expect(send).not.toHaveBeenCalled();
    });

    it("after a good read, a box the person clears sends an empty list", async () => {
      const read = prepLinesFrom(await headTypedLines(V1, lines, never), "");
      expect(prepLinesGate(read.state)).toBeNull();
      expect(notInclLines(read.box)).toEqual(["Gutters and downspouts", "Fence"]);
      expect(notInclLines("")).toEqual([]);
      expect(notInclLines("  \n \n")).toEqual([]);
    });
  });

  it("the typed price reads the lines and sends the prepare from the one head it was given", async () => {
    const calls: Array<{ url: string; method: string; body: any }> = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === `/api/quote-versions/${V1}`) return ok(detailOf(ver({ id: V1 }), { view: { ...detailOf(ver({})).view!, workNotIncluded: { excluded: [], typed: ["Gutters and downspouts"] } } }));
      return url.endsWith("/quote-versions") ? ok(prepared(), 201) : ok({ version: {}, documentSha256: DOC });
    }) as unknown as typeof fetch;
    const r = await typedPriceFromHead({ projectId: JOB, head: V1, shown: detailOf(ver({ id: V2 })), total: "8950.00", validUntil: null, key: "key-12345678" }, f);
    expect(r.done.ok).toBe(true);
    expect(calls[0]).toMatchObject({ url: `/api/quote-versions/${V1}`, method: "GET" });
    expect(calls[1]!.body).toMatchObject({ expectedHeadVersionId: V1, workNotIncluded: ["Gutters and downspouts"] });
    // an unread head stops it: nothing is prepared
    const down = vi.fn(async () => { throw new TypeError("network"); }) as unknown as typeof fetch;
    const stopped = await typedPriceFromHead({ projectId: JOB, head: V1, shown: null, total: "8950.00", validUntil: null, key: "key-12345678" }, down);
    expect(stopped).toMatchObject({ prepared: null, done: { ok: false } });
    expect(down).toHaveBeenCalledTimes(1);
  });

  it("a prepare whose answer was lost does not say nothing was saved, and the retry reuses its key", async () => {
    const f = vi.fn(async () => { throw new TypeError("network"); }) as unknown as typeof fetch;
    const input = { idempotencyKey: "key-12345678", expectedHeadVersionId: V1, pricing: { mode: "direct-rate" as const, basis: "cash" as const }, extras: [], workNotIncluded: [], laborOverrides: [], steepAddOns: [] };
    for (const r of [await prepareVersion(JOB, input, f), (await typedFinalPrice({ projectId: JOB, headId: V1, total: "8950.00", validUntil: null, key: "key-12345678", workNotIncluded: [] }, f)).done]) {
      expect(r).toMatchObject({ ok: false, code: "offline" });
      const m = (r as { message: string }).message;
      expect(m).not.toMatch(/nothing was saved/i);
      expect(m).toMatch(/did not arrive/i);
      expect(m).toMatch(/reload/i);
    }
  });

  it("does not approve when prepare itself fails", async () => {
    const f = vi.fn(async () => ok({ error: "head_moved", message: "A newer version exists." }, 409)) as unknown as typeof fetch;
    const r = await typedFinalPrice({ projectId: JOB, headId: V1, total: "8950.00", validUntil: null, key: "key-12345678", workNotIncluded: [] }, f);
    expect(r.prepared).toBeNull();
    expect(r.done).toMatchObject({ ok: false, status: 409, code: "head_moved" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("approves with the date typed, the revision and the snapshot hash, and leaves the date out when none is typed", async () => {
    const f = vi.fn(async () => ok({ version: {}, documentSha256: DOC })) as unknown as typeof fetch;
    await approveVersion({ id: V2, revision: 4, snapshotSha256: SHA }, "2026-12-30", f);
    await approveVersion({ id: V2, revision: 4, snapshotSha256: SHA }, null, f);
    const bodies = (f as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls.map((c) => JSON.parse(String(c[1].body)));
    expect(bodies).toEqual([{ revision: 4, snapshotSha256: SHA, validUntil: "2026-12-30" }, { revision: 4, snapshotSha256: SHA }]);
  });

  it("sends the acknowledged fingerprints on approve, and reads the warnings of an acknowledge_required answer (2026-12-16)", async () => {
    const warnings = [{ key: "quote.approve_total_unknown", text: "Rule: x", values: {}, fingerprint: "f".repeat(64), acknowledged: null }];
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "acknowledge_required", message: "Rule: x", warnings }), { status: 409 })) as unknown as typeof fetch;
    const refused = await approveVersion({ id: V2, revision: 4, snapshotSha256: SHA }, null, f);
    expect(warningsOf(refused)).toEqual(warnings);
    await approveVersion({ id: V2, revision: 4, snapshotSha256: SHA }, "2026-12-30", f, ["f".repeat(64)]);
    const bodies = (f as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls.map((c) => JSON.parse(String(c[1].body)));
    expect(bodies[1]).toEqual({ revision: 4, snapshotSha256: SHA, validUntil: "2026-12-30", acknowledge: ["f".repeat(64)] });
    const other = vi.fn(async () => new Response(JSON.stringify({ error: "stale_revision", message: "m" }), { status: 409 })) as unknown as typeof fetch;
    expect(warningsOf(await approveVersion({ id: V2, revision: 4, snapshotSha256: SHA }, null, other))).toBeNull();
  });

  it("sends the acknowledged fingerprints on prepare, accept and the signed copy, and leaves the bodies as they were without any (2026-12-16)", async () => {
    const f = vi.fn(async () => ok({ version: { number: 3 }, file: {} })) as unknown as typeof fetch;
    const input = { idempotencyKey: "key-12345678", expectedHeadVersionId: V1, pricing: { mode: "cost-derived" as const }, extras: [], workNotIncluded: [], laborOverrides: [], steepAddOns: [] };
    await prepareVersion(JOB, input, f);
    await prepareVersion(JOB, { ...input, acknowledge: ["a".repeat(64)] }, f);
    const ref = { id: V2, revision: 4, snapshotSha256: SHA, documentSha256: DOC };
    const how = { way: "Signed paper", note: "n", signed: { attached: false as const }, key: "key-12345678" };
    await acceptVersion(ref, how, f);
    await acceptVersion(ref, { ...how, acknowledged: ["b".repeat(64), "c".repeat(64)] }, f);
    const file = { name: "s.pdf", type: "application/pdf", arrayBuffer: async () => new ArrayBuffer(4) };
    await uploadSignedCopy(V2, file, "paper_in_person", "key-12345678", f);
    await uploadSignedCopy(V2, file, "paper_in_person", "key-12345678", f, ["d".repeat(64), "e".repeat(64)]);
    const calls = (f as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls;
    const body = (i: number) => JSON.parse(String(calls[i]![1].body));
    expect("acknowledge" in body(0)).toBe(false);
    expect(body(1).acknowledge).toEqual(["a".repeat(64)]);
    expect("acknowledge" in body(2)).toBe(false);
    expect(body(3).acknowledge).toEqual(["b".repeat(64), "c".repeat(64)]);
    expect((calls[4]![1].headers as Record<string, string>)["x-rooftec-acknowledge"]).toBeUndefined();
    expect((calls[5]![1].headers as Record<string, string>)["x-rooftec-acknowledge"]).toBe(`${"d".repeat(64)},${"e".repeat(64)}`);
  });

  it("sends return, void, decline and withdraw with their reasons and the revision read", async () => {
    const f = vi.fn(async () => ok({ version: {} })) as unknown as typeof fetch;
    await returnVersion({ id: V2, revision: 2 }, "price too low", f);
    await voidVersion({ id: V2, revision: 2 }, "wrong job", f);
    await declineVersion({ id: V2, revision: 2 }, "went elsewhere", f);
    await withdrawVersion(V2, f);
    const calls = (f as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls.map((c) => [c[0], JSON.parse(String(c[1].body))]);
    expect(calls).toEqual([
      [`/api/quote-versions/${V2}/return`, { reason: "price too low", revision: 2 }], [`/api/quote-versions/${V2}/void`, { reason: "wrong job", revision: 2 }],
      [`/api/quote-versions/${V2}/decline`, { reason: "went elsewhere", revision: 2 }], [`/api/quote-versions/${V2}/withdraw`, {}],
    ]);
  });

  it("maps the design's four ways of accepting onto the engine's three methods", async () => {
    const none = { attached: false as const };
    const pdf = { attached: true as const, id: "c1", method: "pdf_returned", mediaType: "application/pdf", byteSize: 10, sha256: SHA, by: { userId: "u1", name: "Wren Tester" }, at: "2026-12-09T00:00:00.000Z" };
    expect(acceptMethod("Signed paper", "", none)).toEqual({ method: "signed_paper", note: "Signed paper" });
    expect(acceptMethod("Signed paper", "in the mail", { ...pdf, mediaType: "image/jpeg" })).toEqual({ method: "signed_paper", note: "in the mail" });
    expect(acceptMethod("Signed paper", "", pdf)).toEqual({ method: "signed_pdf_returned", note: "Signed paper" });
    expect(acceptMethod("Email reply", "", none)).toEqual({ method: "other", note: "Email reply" });
    expect(acceptMethod("Text reply", "said yes", pdf)).toEqual({ method: "other", note: "Text reply: said yes" });
    expect(acceptMethod("In person", "", none)).toEqual({ method: "other", note: "In person" });
    // The route holds the note to 500 characters, the way's prefix included.
    const long = "x".repeat(900);
    expect(acceptMethod("Text reply", long, none).note).toHaveLength(500);
    expect(acceptMethod("Text reply", long, none).note.startsWith("Text reply: x")).toBe(true);
    expect(acceptMethod("Signed paper", long, none).note).toHaveLength(500);
    expect(acceptMethod("Email reply", "y".repeat(488), none).note).toBe(`Email reply: ${"y".repeat(487)}`);
    const f = vi.fn(async () => ok({ version: {}, evidenceId: "e1" })) as unknown as typeof fetch;
    await acceptVersion({ id: V1, revision: 3, snapshotSha256: SHA, documentSha256: DOC }, { way: "Email reply", note: "", signed: none, key: "key-accept-1" }, f);
    const sent = JSON.parse(String((f as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0]![1].body));
    expect(sent).toEqual({ revision: 3, idempotencyKey: "key-accept-1", documentSha256: DOC, method: "other", note: "Email reply" });
  });

  it("uploads a signed copy as the bytes with the method, the hash and the key in headers, and refuses another type before any call", async () => {
    const f = vi.fn(async () => ok({ file: {} }, 201)) as unknown as typeof fetch;
    const bytes = new TextEncoder().encode("%PDF-1.4 test").buffer;
    const r = await uploadSignedCopy(V1, { name: "signed.pdf", type: "application/pdf", arrayBuffer: async () => bytes }, "pdf_returned", "key-upload-12", f);
    expect(r.ok).toBe(true);
    const init = (f as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0]![1];
    expect(init.headers).toMatchObject({ "content-type": "application/pdf", "x-rooftec-method": "pdf_returned", "x-rooftec-idempotency-key": "key-upload-12" });
    expect((init.headers as Record<string, string>)["x-rooftec-sha256"]).toMatch(/^[0-9a-f]{64}$/);
    const bad = await uploadSignedCopy(V1, { name: "a.txt", type: "text/plain", arrayBuffer: async () => bytes }, "pdf_returned", "key-upload-12", f);
    expect(bad).toMatchObject({ ok: false, status: 400 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reads the typed price and day as text, never a number", () => {
    expect(typedDollars("8,950.00")).toEqual({ ok: true, text: "8950.00" });
    expect(typedDollars("$8950")).toEqual({ ok: true, text: "8950" });
    expect(typedDollars("8.950,00")).toMatchObject({ ok: false });
    expect(typedDollars("0.00")).toMatchObject({ ok: false });
    expect(typedDollars("")).toMatchObject({ ok: false });
    expect(typedDay("Nov 30, 2026")).toBe("2026-11-30");
    expect(typedDay("Mon Nov 30, 2026")).toBe("2026-11-30");
    expect(typedDay("2026-02-30")).toBeNull();
    expect(typedDay("Feb 30, 2026")).toBeNull();
    expect(typedDay("soon")).toBeNull();
  });

  // The route module is a React component with no unit harness; these two wirings are guarded in its source.
  it("passes the read time to the bag, and keeps a 409's refusal on the status line when the re-read closes P-40", () => {
    const src = read("app/pages/project/quote/Quote.tsx");
    expect(src).toMatch(/quoteBag\(\{[^}]*\bfetchedAt\b/);
    expect(src).toMatch(/approveVersion\([^]*?if \(r\.status === 409\) \{\s*say\(r\.message\);\s*hold\(det\.version\.id\);/);
  });
});
