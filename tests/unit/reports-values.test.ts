// A48b T1: the Reports values builder (app/pages/reports/values.ts) from fixture data: the sections by level, money and "unknown", the totals rows,
// the unpaid-by-age counts, the margin rows, the two timers, per-section failure, and Page(v) and PageAfter(v) drawn from the bags with none of the
// design's sample rows. Synthetic data only.
import { readFileSync } from "node:fs";

import { BASELINE_FIELDS, LEAD_SOURCES, PILOT_LIMITS, REVIEW_FIGURE_LABELS, REVIEW_FIGURES, RETIREMENT_REASONS, SIGNED_DOCUMENT_KINDS } from "@rooftec/domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { makeWords } from "../../app/lib/words";
import {
  AGES_DOWN_LINE, attemptAfter, attemptFor, baselineBody, baselineLine, COUNT_PARTS, countHidden, countStatuses, DENIED_LINK, DENIED_TEXT, DENIED_TITLE, DOWN_LINE, fixBody, fixNeeds, fixRow, FIX_NEEDS, JOBS_DOWN, LINES, LIST_NAMES, LOADING, LOADING_LINE, medianOf, moneyText,
  needsLine, NO_JOB_DOCS, NO_SHEET, NOT_PASSED, OWNER_ONLY, PART_DOWN, PART_OWNER, PASSED, personRows, PILOT_PARTS, pilotHidden, pilotStatuses, REPORTS_UNDRAWN, REV_NEEDS, reportsValues, reviewBody, reviewEvent, reviewNeeds, reviewValue, SAVE_LINES,
  secFromHash, sheetRefusal, sourceHref, statusOf, whenText,
  type AgesBody, type BaselineBody, type DraftBody, type FixesBody, type ReviewsBody, type SheetState, type Level, type Load, type MarginBody, type Maybe, type PaperworkBody, type QuotesBody, type ReceivablesBody, type ReportsInput, type RetiredBody, type Sec, type SourcesBody, type TimersBody,
} from "../../app/pages/reports/values";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Reports";
import type { Bag } from "../../app/ui/runtime";
import { attr, parseHtml, selectAll, type MEl } from "../support/mini-select";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const sales = viewerFrom({ ...record, role: "estimator", isOwner: undefined });

const known = (cents: string): Maybe => ({ known: true, cents });
const unknown = (reason: string): Maybe => ({ known: false, cents: null, reason });
const ready = <T,>(data: T): Load<T> => ({ state: "ready", data });

const paperwork: PaperworkBody = {
  rows: [
    { kind: "sd_signing", jobId: "j1", jobNumber: "P-1061", label: "SD signing window ends", dueAt: "2026-12-14T20:47:00.000Z", dueDay: "2026-12-14", href: "/projects/j1/agreement" },
    { kind: "ftc", jobId: "j1", jobNumber: "P-1061", label: "FTC cancellation window ends", dueAt: null, dueDay: "2026-12-16", href: "/projects/j1/agreement" },
    { kind: "lien", jobId: "j2", jobNumber: "P-1062", label: "Lien deadline (provisional)", dueAt: null, dueDay: "2027-04-10", href: "/projects/j2/payments" },
    { kind: "valid_until", jobId: "j3", jobNumber: "P-1063", label: "Quote valid until", dueAt: null, dueDay: null, unknownReason: "unset (CLK-10)", href: "/projects/j3/quote" },
  ],
};
const receivables: ReceivablesBody = {
  jobs: [
    { jobId: "j1", jobNumber: "P-1061", receivable: known("300000") },
    { jobId: "j2", jobNumber: "P-1062", receivable: unknown("ledger cannot be read") },
  ],
};
const withTotal: ReceivablesBody = { ...receivables, outstandingTotal: unknown("a job's total is unknown") };
const ages: AgesBody = { buckets: [{ key: "0-30", label: "0 to 30 days", count: 2 }, { key: "31-60", label: "31 to 60 days", count: 0 }, { key: "61-90", label: "61 to 90 days", count: 1 }, { key: "91+", label: "91 days or more", count: 0 }] };
const margin: MarginBody = {
  jobs: [
    { jobId: "j1", jobNumber: "P-1061", contract: known("1000000"), direct: known("380000"), excise: unknown("excise factor not set"), overhead: unknown("overhead percent not set"), margin: unknown("excise factor not set") },
    { jobId: "j2", jobNumber: "P-1062", contract: unknown("no price"), direct: unknown("a cost is unknown"), excise: unknown("x"), overhead: unknown("y"), margin: unknown("a cost is unknown") },
  ],
};
const timers: TimersBody = {
  rows: [
    { jobId: "j1", jobNumber: "P-1061", firstContact: { recorded: true, minutes: 12 }, arrivalToApproval: { recorded: true, minutes: 90 } },
    { jobId: "j2", jobNumber: "P-1062", firstContact: { recorded: true, minutes: 20 }, arrivalToApproval: { recorded: false, label: "not recorded" } },
    { jobId: "j3", jobNumber: "P-1063", firstContact: { recorded: false, label: "not recorded" }, arrivalToApproval: { recorded: false, label: "not recorded" } },
  ],
};

const sourcesBody: SourcesBody = {
  all: { leads: 6, jobs: 2 },
  rows: [
    { source: "phone_call", name: "Phone call", leads: 3, jobs: 1 }, { source: "referral", name: "Referral", leads: 1, jobs: 1 },
    { source: "ad", name: "Ad", leads: 2, jobs: 0 }, { source: "other", name: "Other", leads: 0, jobs: 0 },
  ],
};
const quotesBody: QuotesBody = {
  all: { name: "All approved quotes", approved: 4, accepted: 3, share: "75%" },
  byPerson: [{ name: "Ann Seller", approved: 3, accepted: 3, share: "100%" }, { name: "Bo Estimator", approved: 0, accepted: 0, share: "unknown: no approved quote" }, { name: "No seller recorded", approved: 1, accepted: 0, share: "0%" }],
  bySource: [{ source: "phone_call", name: "Phone call", approved: 4, accepted: 3, share: "75%" }],
};
const retiredBody: RetiredBody = { all: { count: 3 }, rows: [{ reason: "lost_to_competitor", name: "Lost to a competitor", count: 2 }, { reason: "other", name: "Other", count: 1 }] };
const counts = { sources: ready(sourcesBody), quotes: ready(quotesBody), retired: ready(retiredBody), draft: ready<DraftBody>({ jobs: [] }) };

const fixesBody: FixesBody = {
  count: 1, minutes: 12,
  lines: [{ id: "f1", jobId: "j1", jobNumber: 1061, document: { kind: "quote", id: "d1", label: "Quote" }, what: "quote re-issued to add two flashing kits", minutes: 12, loggedBy: "Ann Seller", loggedAt: "2026-12-10T15:30:00.000Z" }],
};
const baselineBodyIn: BaselineBody = { current: { id: "b1", fixes: 2, arriveMinutes: 240, roofMinutes: 300, officeMinutes: 90, photosDocuments: 40, recordedBy: "Bo Estimator", recordedAt: "2026-12-11T16:05:00.000Z" } };
const wipe = { id: "r1", figure: "wipe", result: "passed", checkedOn: "2026-12-09", checkedBy: "Bo Estimator", note: "all 40 photos found", recordedBy: "Ann Seller", recordedAt: "2026-12-09T20:00:00.000Z" };
const reviewsBody: ReviewsBody = {
  figures: REVIEW_FIGURES.map((figure) => ({ figure, label: REVIEW_FIGURE_LABELS[figure], current: figure === "wipe" ? wipe : null })),
  history: [wipe, { ...wipe, id: "r0", result: "not_passed", note: null }],
};
const pilot = { fixes: ready(fixesBody), baseline: ready(baselineBodyIn), reviews: ready(reviewsBody) };

const input = (over: Partial<ReportsInput> = {}): ReportsInput => ({
  viewer: owner, level: "full", sec: "dates", today: "2026-12-12",
  paperwork: ready(paperwork), receivables: ready(receivables), ages: ready(ages), margin: ready(margin), timers: ready(timers), ...over,
});
const build = (over: Partial<ReportsInput> = {}) => reportsValues(input(over));
const html = (over: Partial<ReportsInput> = {}, popups = false) => {
  const v = build(over);
  const after = popups ? { ...v, shp: { PGFIG: true, PGFIX: true, PGBASE: true, PGREV: true, P121: true, PGPERIOD: true } } : v;
  return renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(after)));
};
const tableText = (e: MEl): string => (e.nodeName === "#text" ? (e as unknown as { value: string }).value : (e.childNodes ?? []).map(tableText).join(" "));

describe("money, hashes and medians", () => {
  it("moneyText draws cents as dollars and an unknown as unknown with its reason, never $0", () => {
    expect(moneyText(known("300000"))).toBe("$3,000.00");
    expect(moneyText(known("123456789"))).toBe("$1,234,567.89");
    expect(moneyText(known("5"))).toBe("$0.05");
    expect(moneyText(known("-2500"))).toBe("-$25.00");
    expect(moneyText(known("0"))).toBe("$0.00");
    expect(moneyText(unknown("ledger cannot be read"))).toBe("unknown: ledger cannot be read");
    expect(moneyText({ known: false, cents: null })).toBe("unknown");
    expect(moneyText(null)).toBe("unknown");
    expect(moneyText(undefined)).toBe("unknown");
  });
  it("secFromHash reads the section, and Canvass (no source) and anything else read as the first", () => {
    expect(secFromHash("#receivables")).toBe("receivables");
    expect(secFromHash("#quality&fig=first-contact")).toBe("quality");
    expect(secFromHash("#exports")).toBe("exports");
    for (const h of ["", "#", "#canvass", "#nope"]) expect(secFromHash(h), h).toBe("dates");
  });
  it("medianOf is null for none and never 0", () => {
    expect(medianOf([])).toBeNull();
    expect(medianOf([5])).toBe(5);
    expect(medianOf([12, 20])).toBe(16);
    expect(medianOf([1, 2])).toBe(1.5);
  });
  it("whenText words an instant with its time, a day alone, the FTC end at 11:59 pm and an unknown with its reason", () => {
    const [sd, ftc, lien, valid] = [0, 1, 2, 3].map((n) => paperwork.rows[n]!) as [PaperworkBody["rows"][number], PaperworkBody["rows"][number], PaperworkBody["rows"][number], PaperworkBody["rows"][number]];
    expect(whenText(sd, "America/Chicago")).toBe("Mon Dec 14, 2:47 pm");
    expect(whenText(ftc, "America/Chicago")).toBe("Wed Dec 16, 11:59 pm");
    expect(whenText(lien, "America/Chicago")).toBe("Sat Apr 10");
    expect(whenText(valid, "America/Chicago")).toBe("unknown: unset (CLK-10)");
  });
});

describe("the section by level", () => {
  it("the Owner's board: Full draws the owner flags for the section on show", () => {
    const v = build({ sec: "receivables" });
    expect(v).toMatchObject({ pgOwner: true, pgDeny: false, pgSales: false, shPageOk: true, shPageDenied: false, pgIs: { receivables: true, dates: false } });
    expect(v.pgTabs.map((t: Bag) => t.label)).toEqual(["Paperwork dates", "Receivables by job", "Margin by job", "Speed and quality", "Exports"]);
    expect(v.pgTabs.filter((t: Bag) => t.cur === "page").map((t: Bag) => t.href)).toEqual(["#receivables"]);
  });
  it("Read (a stored Reports Read) is the Sales board: the dates draw, every other section says Owner only", () => {
    expect(build({ level: "read", viewer: sales, sec: "dates" })).toMatchObject({ pgOwner: false, pgDeny: false, pgDatesAny: true });
    for (const sec of ["receivables", "margin", "exports"] as Sec[]) expect(build({ level: "read", viewer: sales, sec }), sec).toMatchObject({ pgOwner: false, pgDeny: true, pgRec: [], pgMar: [], pgAgeTot: [], pgRecTot: [] });
    const q = build({ level: "read", viewer: sales, sec: "quality" });
    expect(q).toMatchObject({ pgOwner: false, pgSales: true, pgDeny: false, pgQReady: false, pgMine: { title: OWNER_ONLY, rows: [] } });
  });
  it("None is the permission panel and draws no section", () => {
    const v = build({ level: "none", viewer: sales });
    expect(v).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: DENIED_TITLE, shPermText: DENIED_TEXT, shPermLink: DENIED_LINK, shPermHref: "/", pgDates: [] });
    expect(statusOf(input({ level: "none" }))).toBeNull();
  });
  it("while the level is out or could not be read, nothing of the board is drawn and the status says so (never none)", () => {
    expect(build({ level: "loading" })).toMatchObject({ shPageOk: false, shPageDenied: false });
    expect(build({ level: "unavailable" })).toMatchObject({ shPageOk: false, shPageDenied: false });
    expect(statusOf(input({ level: "loading" }))).toEqual({ kind: "loading", text: LOADING_LINE, retry: false });
    expect(statusOf(input({ level: "unavailable" }))).toEqual({ kind: "unavailable", text: DOWN_LINE, retry: true });
  });
  it("a section whose own route answered 403 says Owner only, whatever the level", () => {
    for (const sec of ["receivables", "margin"] as const) {
      const v = build({ sec, [sec]: { state: "denied" } });
      expect(v, sec).toMatchObject({ pgOwner: false, pgDeny: true });
    }
    expect(build({ sec: "quality", timers: { state: "denied" } })).toMatchObject({ pgOwner: false, pgSales: true, pgDeny: false });
  });
  it("a read that failed or is out draws no rows and says so in the status line, per section", () => {
    for (const [sec, key] of [["dates", "paperwork"], ["receivables", "receivables"], ["margin", "margin"], ["quality", "timers"]] as const) {
      const failed = build({ sec, [key]: { state: "unavailable" } });
      expect(failed, sec).toMatchObject({ pgOwner: false, pgDatesAny: false, pgDatesNone: false, pgRec: [], pgMar: [], pgAgeAny: false, pgAgeNone: false, pgQReady: false });
      expect(statusOf(input({ sec, [key]: { state: "unavailable" } })), sec).toEqual({ kind: "unavailable", text: DOWN_LINE, retry: true });
      expect(statusOf(input({ sec, [key]: LOADING })), sec).toEqual({ kind: "loading", text: LOADING_LINE, retry: false });
    }
    expect(statusOf(input({ sec: "dates", paperwork: { state: "denied" } }))).toEqual({ kind: "denied", text: OWNER_ONLY, retry: false });
    expect(statusOf(input({ sec: "exports" }))).toBeNull();
    expect(statusOf(input({ sec: "receivables", ages: { state: "unavailable" } }))).toEqual({ kind: "unavailable", text: AGES_DOWN_LINE, retry: true });
    // The age read refused (403) while by-job answered: said the same way, and no age block draws.
    expect(statusOf(input({ sec: "receivables", ages: { state: "denied" } }))).toEqual({ kind: "unavailable", text: AGES_DOWN_LINE, retry: true });
    expect(build({ sec: "receivables", ages: { state: "denied" } })).toMatchObject({ pgAgeAny: false, pgAgeNone: false, pgAgeTot: [] });
    expect(statusOf(input({ sec: "dates" }))).toBeNull();
    // A Sales board on a non-dates section has no status: the section says Owner only in its own place.
    expect(statusOf(input({ level: "read", sec: "margin" }))).toBeNull();
  });
});

describe("Paperwork dates", () => {
  it("lists the server's rows in its order with the date, the source and no button or chip", () => {
    const v = build();
    expect(v.pgDates.map((r: Bag) => [r.job, r.what, r.when, r.srcLabel, r.src])).toEqual([
      ["P-1061", "SD signing window ends", "Mon Dec 14, 2:47 pm", "Agreement", "/projects/j1/agreement"],
      ["P-1061", "FTC cancellation window ends", "Wed Dec 16, 11:59 pm", "Agreement", "/projects/j1/agreement"],
      ["P-1062", "Lien deadline (provisional)", "Sat Apr 10", "Payments", "/projects/j2/payments"],
      ["P-1063", "Quote valid until", "unknown: unset (CLK-10)", "Quote", "/projects/j3/quote"],
    ]);
    expect(v.pgDates.every((r: Bag) => r.isBtn === false && r.hasChip === false && r.isText === true)).toBe(true);
    expect(v).toMatchObject({ pgDatesAny: true, pgDatesNone: false, pgDAll: "true", pgDSoon: "false", pgAsOf: false });
  });
  it("Next 7 days keeps the dated rows from today to the seventh day, and an unknown date is not soon", () => {
    const v = build({ ui: { soon: true } });
    expect(v.pgDates.map((r: Bag) => r.job + " " + r.what)).toEqual(["P-1061 SD signing window ends", "P-1061 FTC cancellation window ends"]);
    expect(v).toMatchObject({ pgDAll: "false", pgDSoon: "true", pgDatesAny: true });
    const none = build({ ui: { soon: true }, today: "2026-12-01" });
    expect(none).toMatchObject({ pgDatesAny: false, pgDatesNone: true });
    expect(build({ paperwork: ready({ rows: [] }) })).toMatchObject({ pgDatesAny: false, pgDatesNone: true });
  });
});

describe("Receivables, unpaid invoices by age and Margin", () => {
  it("draws a job's receivable only: dollars, or unknown with its reason, never $0; no company total without outstandingTotal", () => {
    const v = build({ sec: "receivables" });
    expect(v.pgRec.map((r: Bag) => [r.id, r.outstanding, r.href])).toEqual([["P-1061", "$3,000.00", "/projects/j1/payments"], ["P-1062", "unknown: ledger cannot be read", "/projects/j2/payments"]]);
    expect(v.pgRecTot).toEqual([]);
    expect(v.pgRecOff).toBe(true);
    // Nothing else is computed: the other money keys carry no figure.
    for (const r of v.pgRec) for (const k of ["contract", "invoiced", "collected", "pending", "held", "left"]) expect(r[k], k).toBe("");
  });
  it("the total row draws only from outstandingTotal in the answer, and an unknown total is unknown, not a sum", () => {
    const v = build({ sec: "receivables", receivables: ready(withTotal) });
    expect(v.pgRecTot).toHaveLength(1);
    expect(v.pgRecTot[0]).toMatchObject({ label: "All jobs", outstanding: "unknown: a job's total is unknown" });
    expect(v.pgRecOff).toBe(false);
    const on = build({ sec: "receivables", receivables: ready({ ...receivables, outstandingTotal: known("300000") }) });
    expect(on.pgRecTot[0].outstanding).toBe("$3,000.00");
    // The client never adds the rows up: the same rows with the total left out have no total row.
    expect(build({ sec: "receivables", receivables: ready({ jobs: [{ jobId: "j1", jobNumber: "P-1061", receivable: known("300000") }] }) }).pgRecTot).toEqual([]);
  });
  it("unpaid invoices by age: counts only, one total row that is the buckets' counts", () => {
    const v = build({ sec: "receivables" });
    expect(v).toMatchObject({ pgAge: [], pgAgeAny: true, pgAgeNone: false });
    expect(v.pgAgeTot).toEqual([{ label: "All jobs", b1: "2 invoices", b2: "none", b3: "1 invoice", b4: "none" }]);
    expect(JSON.stringify(v.pgAgeTot)).not.toMatch(/\$/);
    const zero = build({ sec: "receivables", ages: ready({ buckets: ages.buckets.map((b) => ({ ...b, count: 0 })) }) });
    expect(zero).toMatchObject({ pgAgeAny: false, pgAgeNone: true, pgAgeTot: [] });
    expect(build({ sec: "receivables", ages: { state: "unavailable" } })).toMatchObject({ pgAgeAny: false, pgAgeNone: false, pgAgeTot: [] });
  });
  it("margin: the contract, the direct cost and the realized margin as the server answered, unknown with its reason, and no total", () => {
    const v = build({ sec: "margin" });
    expect(v.pgMar.map((r: Bag) => [r.id, r.contract, r.addr, r.href])).toEqual([
      ["P-1061", "$10,000.00", "Direct cost $3,800.00 · Margin unknown: excise factor not set", "/projects/j1"],
      ["P-1062", "unknown: no price", "Direct cost unknown: a cost is unknown · Margin unknown: a cost is unknown", "/projects/j2"],
    ]);
    expect(v.pgMar.every((r: Bag) => r.matKnown === false && r.matChip === false)).toBe(true);
    expect("pgMarTot" in v).toBe(false);
    expect(JSON.stringify(v.pgMar)).not.toContain("$0");
  });
});

describe("Speed and quality: the two timers", () => {
  it("draws the median of the recorded times and never 0 for one not recorded", () => {
    const v = build({ sec: "quality" });
    expect(v.pgQReady).toBe(true);
    expect(v.pgFigGroups.map((g: Bag) => [g.name, g.rows.map((r: Bag) => [r.id, r.value])])).toEqual([
      ["Speed to lead", [["first-contact", "16 min (2 leads)"]]],
      ["Quote", [["arrival-pdf", "90 min (1 quote)"], ["sections-pdf", "unknown: no events yet"]]],
      ["Field", [["draft-measured", "unknown: no events yet"]]],
    ]);
    const none = build({ sec: "quality", timers: ready({ rows: [timers.rows[2]!] }) });
    expect(none.pgFigGroups.flatMap((g: Bag) => g.rows.map((r: Bag) => r.value))).toEqual(Array(4).fill("unknown: no events yet"));
    expect(build({ sec: "quality", timers: ready({ rows: [] }) }).pgFigGroups.flatMap((g: Bag) => g.rows.map((r: Bag) => r.value))).toEqual(Array(4).fill("unknown: no events yet"));
  });
  it("the first contact is shown, not graded; the arrival is unknown against a baseline that is not entered", () => {
    const rows = build({ sec: "quality" }).pgFigGroups.flatMap((g: Bag) => g.rows);
    expect(rows.map((r: Bag) => [r.id, r.grade, r.isFree, r.isUnk])).toEqual([["first-contact", "shown, not graded", true, false], ["arrival-pdf", "unknown", false, true], ["sections-pdf", "unknown", false, true], ["draft-measured", "shown, not graded", true, false]]);
  });
  it("a figure opens its own how-it-is-counted and nothing from the sample", () => {
    const v = build({ sec: "quality", ui: { fig: "arrival-pdf" } });
    expect(v.pgFd).toMatchObject({ figure: "Arrival on site to approved document", hasEv: false, noEv: true });
    expect(build({ sec: "quality" }).pgFd).toMatchObject({ figure: "", noEv: true });
  });
});

describe("Speed and quality: sections to PDF and draft against measured (A48a part 3)", () => {
  const med = (minutes: number, jobs: number) => ({ medians: { sectionsToApproval: { recorded: true as const, minutes, jobs } } });
  const sec = (over: Partial<ReportsInput> = {}) => build({ sec: "quality", ...over }).pgFigGroups.flatMap((g: Bag) => g.rows).find((r: Bag) => r.id === "sections-pdf");
  it("is met at 5 minutes or less, not met above, and unknown with no median (never 0)", () => {
    const at = (m: number, jobs = 4) => sec({ timers: ready({ ...timers, ...med(m, jobs) }) });
    expect(at(5)).toMatchObject({ value: "5 min (4 quotes): Met", pass: "5 min or less", grade: "Met", isMet: true, isNot: false, isUnk: false });
    expect(at(3.5, 1)).toMatchObject({ value: "3.5 min (1 quote): Met", isMet: true });
    expect(at(6)).toMatchObject({ value: "6 min (4 quotes): Not met", grade: "Not met", isMet: false, isNot: true });
    const none = sec({ timers: ready({ ...timers, medians: { sectionsToApproval: { recorded: false, label: "not recorded" } } }) });
    expect(none).toMatchObject({ value: "unknown: no events yet", grade: "unknown", isUnk: true, isMet: false, isNot: false });
    expect(sec()).toMatchObject({ value: "unknown: no events yet", isUnk: true });
  });
  it("leaves the first-contact and arrival figures as they were (the board's own medians of the rows)", () => {
    const rows = build({ sec: "quality", timers: ready({ ...timers, ...med(4, 2) }) }).pgFigGroups.flatMap((g: Bag) => g.rows);
    expect(rows.map((r: Bag) => [r.id, r.value])).toEqual([["first-contact", "16 min (2 leads)"], ["arrival-pdf", "90 min (1 quote)"], ["sections-pdf", "4 min (2 quotes): Met"], ["draft-measured", "unknown: no events yet"]]);
  });
  const roof = (name: string, d: string | null, m: string | null, diff: string | null, excluded = false) => ({ sectionId: name, name, excluded, draft: { roofAreaSqFt: d, label: "draft", pitch: null }, measured: { roofAreaSqFt: m, label: "measured" }, differenceSqFt: diff, differencePercent: null });
  const drafts: DraftBody = { jobs: [
    { jobId: "j1", jobNumber: "P-1061", roofs: [roof("House", "2340.00", "2280.00", "-60.00"), roof("Garage", "250.00", null, null), roof("Shed", "100.00", "90.00", "-10.00", true)] },
    { jobId: "j2", jobNumber: "P-1062", roofs: [roof("Main", "2000.00", "2010.00", "10.00")] },
  ] };
  const dm = (over: Partial<ReportsInput> = {}) => build({ sec: "quality", ...counts, draft: ready(drafts), ...over });
  it("counts the roofs with both areas as N of M logged, set-aside roofs left out, and claims no accuracy", () => {
    const row = dm().pgFigGroups.flatMap((g: Bag) => g.rows).find((r: Bag) => r.id === "draft-measured");
    expect(row).toMatchObject({ value: "2 of 3 logged", isFree: true, grade: "shown, not graded", isMet: false, isNot: false });
    expect(row.pass).not.toMatch(/within|accura(te|cy) of|%/);
    expect(dm({ draft: ready({ jobs: [] }) }).pgFigGroups.flatMap((g: Bag) => g.rows).find((r: Bag) => r.id === "draft-measured").value).toBe("unknown: no events yet");
  });
  it("fills the table: one row per roof in scope, a roof not measured says so, never 0", () => {
    expect(dm().pgDraft).toEqual([
      { id: "P-1061", part: "House", href: "/projects/j1/measure", draft: "2340.00 sq ft", meas: "2280.00 sq ft", diff: "\u221260.00" },
      { id: "P-1061", part: "Garage", href: "/projects/j1/measure", draft: "250.00 sq ft", meas: "not measured", diff: "not measured" },
      { id: "P-1062", part: "Main", href: "/projects/j2/measure", draft: "2000.00 sq ft", meas: "2010.00 sq ft", diff: "+10.00" },
    ]);
    expect(build({ sec: "dates", draft: ready(drafts) }).pgDraft).toEqual([]);
  });
  it("the difference cell: not measured only when the measured area is null; unknown when measured is known but the difference is not; zero prints 0.00", () => {
    const one = (d: string | null, m: string | null, diff: string | null) => build({ sec: "quality", ...counts, draft: ready({ jobs: [{ jobId: "j9", jobNumber: "P-9", roofs: [roof("R", d, m, diff)] }] }) }).pgDraft[0];
    expect(one(null, "2500.00", null)).toMatchObject({ draft: "unknown", meas: "2500.00 sq ft", diff: "unknown" });
    expect(one("250.00", null, null)).toMatchObject({ meas: "not measured", diff: "not measured" });
    expect(one(null, null, null)).toMatchObject({ draft: "unknown", meas: "not measured", diff: "not measured" });
    expect(one("100.00", "100.00", "0.00").diff).toBe("0.00");
    expect(one("100.00", "100.00", "-0.00").diff).toBe("0.00");
    expect(one("100.00", "100.00", "0.00").diff).not.toMatch(/^[+−]/);
  });
  it("its figure opens its roofs as the evidence", () => {
    expect(dm({ ui: { fig: "draft-measured" } }).pgFd).toMatchObject({ figure: "Draft against measured", hasEv: true, noEv: false });
    expect(dm({ ui: { fig: "draft-measured" } }).pgFd.ev[1]).toMatchObject({ t: "P-1061 Garage: draft 250.00 sq ft, not measured", href: "/projects/j1/measure" });
  });
  it("a refused read says so on the row and in the part's line; a failed one is never none", () => {
    const row = (draft: Load<DraftBody>) => build({ sec: "quality", ...counts, draft }).pgFigGroups.flatMap((g: Bag) => g.rows).find((r: Bag) => r.id === "draft-measured");
    expect(row({ state: "denied" }).value).toBe(OWNER_ONLY);
    expect(row({ state: "unavailable" }).value).toBe(PART_DOWN.replace("{1}", "Draft against measured"));
    expect(build({ sec: "quality", draft: { state: "denied" } }).pgDraft).toEqual([]);
    expect(countStatuses(input({ sec: "quality", ...counts, draft: { state: "denied" } })).map((l) => l.text)).toEqual([PART_OWNER.replace("{1}", "Draft against measured")]);
    expect(countStatuses(input({ sec: "quality", ...counts, draft: { state: "unavailable" } })).map((l) => l.kind)).toEqual(["unavailable"]);
    expect(countHidden(input({ sec: "quality", ...counts, draft: { state: "denied" } }))).toContain('[data-s="quality"] > .pg-sub2:nth-child(9)');
    expect(countHidden(input({ sec: "quality", ...counts, draft: ready(drafts) }))).toEqual([]);
  });
  it("draws the table in the pinned markup and coverage stays undrawn", () => {
    const h = html({ sec: "quality", ...counts, draft: ready(drafts) });
    const rows = selectAll(parseHtml(h), '[data-s="quality"] > .pg-sub2:nth-child(9) tbody tr').map(tableText);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain("Garage");
    expect(REPORTS_UNDRAWN as readonly string[]).toContain('[data-s="quality"] > .pg-sub2:nth-child(8)');
    expect(REPORTS_UNDRAWN as readonly string[]).not.toContain('[data-s="quality"] > .pg-sub2:nth-child(9)');
  });
});

describe("the W8 counts (leads by source, quotes accepted of approved, retired jobs by reason)", () => {
  const q = (over: Partial<ReportsInput> = {}) => build({ sec: "quality", ...counts, ...over });
  it("draws the server's rows in its order, leads only, with the server's words and numbers", () => {
    const v = q();
    expect(v.pgSources.map((r: Bag) => [r.name, r.n])).toEqual([["Phone call", "3"], ["Referral", "1"], ["Ad", "2"], ["Other", "0"]]);
    expect(v.pgSourcesN).toBe("6");
    expect(v.pgAcc.map((g: Bag) => g.name)).toEqual(["By person", "By lead source"]);
    expect(v.pgAcc[0].rows).toEqual([
      { name: "Ann Seller", appr: "3", acc: "3", share: "100%" }, { name: "Bo Estimator", appr: "0", acc: "0", share: "unknown: no approved quote" }, { name: "No seller recorded", appr: "1", acc: "0", share: "0%" },
    ]);
    expect(v.pgAcc[1].rows).toEqual([{ name: "Phone call", appr: "4", acc: "3", share: "75%" }]);
    expect(v.pgAccAll).toEqual({ name: "All approved quotes", appr: "4", acc: "3", share: "75%" });
    expect(v.pgRet).toEqual([{ r: "Lost to a competitor", n: "2" }, { r: "Other", n: "1" }]);
    expect(v.pgRetN).toBe("3");
    expect(Object.keys(v.pgSources[0]).sort()).toEqual(["aria", "href", "n", "name"]);
  });
  it("a source links to the Index list with its stored source; Other (typed text) has no link", () => {
    expect(sourceHref("phone_call")).toBe("/index#tab=jobs&source=phone_call");
    expect(sourceHref("other")).toBeUndefined();
    const rows = q().pgSources as Bag[];
    expect(rows[0]).toMatchObject({ href: "/index#tab=jobs&source=phone_call", aria: "Phone call, 3 leads. Open the jobs from this source" });
    expect(rows[1]).toMatchObject({ aria: "Referral, 1 lead. Open the jobs from this source" });
    expect(rows[3]).toMatchObject({ href: undefined, aria: undefined });
  });
  it("draws nothing for a part until its own read answered, and nothing at all below the full level or off the section", () => {
    const empty = { pgSources: [], pgSourcesN: "0", pgAcc: [], pgAccAll: {}, pgRet: [], pgRetN: "0" };
    expect(q({ sources: LOADING, quotes: { state: "unavailable" }, retired: { state: "denied" } })).toMatchObject(empty);
    expect(q({ sources: undefined, quotes: undefined, retired: undefined })).toMatchObject(empty);
    expect(build({ sec: "dates", ...counts })).toMatchObject(empty);
    expect(q({ level: "read", viewer: sales })).toMatchObject(empty);
    expect(q({ level: "none", viewer: sales })).toMatchObject(empty);
    const one = q({ quotes: { state: "unavailable" } });
    expect(one.pgSources).toHaveLength(4);
    expect(one.pgRet).toHaveLength(2);
    expect(one.pgAcc).toEqual([]);
  });
  it("a failed or refused read is said in its own part, a running one is loading, and the table of a part that has not answered is hidden by place", () => {
    expect(countStatuses(input({ sec: "quality", sources: { state: "unavailable" }, quotes: { state: "denied" }, retired: LOADING }))).toEqual([
      { part: "Leads by source", kind: "unavailable", text: PART_DOWN.replace("{1}", "Leads by source"), retry: true },
      { part: "Quotes accepted of quotes approved", kind: "denied", text: PART_OWNER.replace("{1}", "Quotes accepted of quotes approved"), retry: false },
      { part: "Retired jobs by reason", kind: "loading", text: LOADING_LINE, retry: false },
      { part: "Draft against measured", kind: "loading", text: LOADING_LINE, retry: false },
    ]);
    expect(countHidden(input({ sec: "quality", sources: { state: "unavailable" }, quotes: { state: "denied" }, retired: LOADING }))).toEqual([
      '[data-s="sources"] > .pg-tw', '[data-s="accepted"] > .pg-tw', '[data-s="accepted"] > p.kit-p', '[data-s="retired"] > .pg-tw', '[data-s="quality"] > .pg-sub2:nth-child(9)',
    ]);
    expect(countStatuses(input({ sec: "quality", ...counts }))).toEqual([]);
    expect(countHidden(input({ sec: "quality", ...counts }))).toEqual([]);
    // Not the full level, not this section, or the figures themselves not read: no count line (the figures' own line stands).
    expect(countStatuses(input({ sec: "quality", level: "read", viewer: sales }))).toEqual([]);
    expect(countStatuses(input({ sec: "margin" }))).toEqual([]);
    expect(countStatuses(input({ sec: "quality", timers: { state: "unavailable" } }))).toEqual([]);
    expect(COUNT_PARTS.map((p) => p.key)).toEqual(["sources", "quotes", "retired", "draft"]);
  });
  it("a person's name is user text; the server's own words (No seller recorded, Unnamed member) are not", () => {
    expect(personRows(ready(quotesBody))).toEqual([true, true, false]);
    expect(personRows({ state: "unavailable" })).toEqual([]);
    expect(personRows(undefined)).toEqual([]);
  });
  it("draws in the markup: the three parts' tables, with no sample row", () => {
    const root = parseHtml(html({ sec: "quality", ...counts }));
    const cell = (s: string) => selectAll(root, s).map(tableText).map((t) => t.replace(/\s+/g, " ").trim());
    expect(cell('[data-s="sources"] tbody th')).toEqual(["Phone call", "Referral", "Ad", "Other"]);
    expect(cell('[data-s="sources"] tfoot td')).toEqual(["6"]);
    expect(cell('[data-s="accepted"] tbody th.pg-ghl, [data-s="accepted"] tbody .pg-ghl')).toEqual(["By person", "By lead source"]);
    expect(cell('[data-s="accepted"] tfoot td')).toEqual(["4", "3", "75%"]);
    expect(cell('[data-s="retired"] tbody th')).toEqual(["Lost to a competitor", "Other"]);
    expect(cell('[data-s="retired"] tfoot td')).toEqual(["3"]);
    expect(selectAll(root, '[data-s="sources"] tbody th a.pg-lk').length).toBe(4);
  });
});

describe("the pilot records (paperwork fix log, baseline, review results)", () => {
  const q = (over: Partial<ReportsInput> = {}) => build({ sec: "quality", ...pilot, ...over });
  it("a fix row is the job (linked), the words with the document, and the day, minutes and who logged it", () => {
    expect(fixRow(fixesBody.lines[0]!, "America/Chicago")).toEqual({
      job: "P-1061", href: "/projects/j1", text: "Quote re-issued to add two flashing kits (Quote)", meta: "Dec 10 · 12 min · Ann Seller",
    });
    expect(q().pgFixRows).toEqual([fixRow(fixesBody.lines[0]!, "America/Chicago")]);
    expect(Object.keys(q().pgFixRows[0]).sort()).toEqual(["href", "job", "meta", "text"]);
  });
  it("the baseline line names who entered it, when, and the five numbers; none says every comparison is unknown", () => {
    expect(q().pgBaseLine).toBe("Baseline entered by Bo Estimator, Dec 11, 10:05 am: 2 fixes, 240 min arrival to approved quote, 300 min on the roof, 90 office min, 40 photos and documents per job.");
    expect(q().pgBaseLabel).toBe("Enter a new baseline…");
    const none = q({ baseline: ready({ current: null }) });
    expect(none.pgBaseLine).toBe(baselineLine(null, "America/Chicago"));
    expect(none.pgBaseLine).toContain("Baseline not entered.");
    expect(none.pgBaseLine).toContain("unknown: baseline not entered");
    expect(none.pgBaseLabel).toBe("Enter baseline…");
  });
  it("the review results are the figures' own rows, in the sheet's order, with the server's labels; a figure with no result is unknown, never passed", () => {
    const g = (q().pgFigGroups as Bag[]).find((x) => x.name === "Review results")!;
    expect(g.rows.map((r: Bag) => r.id)).toEqual([...REVIEW_FIGURES]);
    expect(g.rows.map((r: Bag) => r.figure)).toEqual(REVIEW_FIGURES.map((f) => REVIEW_FIGURE_LABELS[f]));
    const [w, ...rest] = g.rows as Bag[];
    expect(w).toMatchObject({ value: "Passed, checked by Bo Estimator, Dec 9, 2026", grade: "Met", isMet: true, isNot: false, isUnk: false, evText: "2 results recorded" });
    for (const r of rest) expect(r).toMatchObject({ value: "unknown: no events yet", grade: "unknown", isUnk: true, isMet: false, isNot: false, evText: "none" });
    const failed = q({ reviews: ready({ ...reviewsBody, figures: reviewsBody.figures.map((f) => ({ ...f, current: f.figure === "restore" ? { ...wipe, figure: "restore", result: "not_passed" } : f.current })) }) });
    expect((failed.pgFigGroups as Bag[]).find((x) => x.name === "Review results")!.rows[1]).toMatchObject({ value: "Did not pass, checked by Bo Estimator, Dec 9, 2026", grade: "Not met", isNot: true, gradeCls: "pg-grade is-not" });
    // the row opens the figure popup with the history behind it, newest first
    const open = q({ ui: { fig: "wipe" } });
    expect(open.pgFd).toMatchObject({ figure: "Photo durability", value: "Passed, checked by Bo Estimator, Dec 9, 2026", hasEv: true, noEv: false });
    expect(open.pgFd.ev.map((e: Bag) => e.t)).toEqual(["Passed, checked by Bo Estimator, Dec 9, 2026: all 40 photos found", "Did not pass, checked by Bo Estimator, Dec 9, 2026"]);
    expect(reviewEvent(wipe)).toBe("Passed, checked by Bo Estimator, Dec 9, 2026: all 40 photos found");
    expect(reviewValue(wipe)).toBe("Passed, checked by Bo Estimator, Dec 9, 2026");
    expect(q({ ui: { fig: "teachback" } }).pgFd).toMatchObject({ figure: "Job summary teach-back", noEv: true });
  });
  it("draws nothing for a part until its own read answered, and nothing below the full level or off the section", () => {
    const none = { pgFixRows: [], pgBaseLine: "" };
    expect(q({ fixes: LOADING, baseline: { state: "unavailable" }, reviews: { state: "denied" } })).toMatchObject(none);
    const f = q({ reviews: { state: "unavailable" } });
    expect((f.pgFigGroups as Bag[]).map((x) => x.name)).not.toContain("Review results");
    expect(q({ fixes: undefined, baseline: undefined, reviews: undefined })).toMatchObject(none);
    expect(build({ sec: "dates", ...pilot })).toMatchObject(none);
    expect(q({ level: "read", viewer: sales })).toMatchObject(none);
    expect(q({ level: "none", viewer: sales })).toMatchObject(none);
    expect(((q({ level: "read", viewer: sales }).pgFigGroups) as Bag[]).map((x) => x.name)).not.toContain("Review results");
  });
  it("a failed or refused read is said in its own part and its list and button are hidden by place; a running one is loading", () => {
    const bad = input({ sec: "quality", fixes: { state: "unavailable" }, baseline: { state: "denied" }, reviews: LOADING });
    expect(pilotStatuses(bad)).toEqual([
      { part: "Paperwork fix log", kind: "unavailable", text: PART_DOWN.replace("{1}", "Paperwork fix log"), retry: true },
      { part: "Baseline", kind: "denied", text: PART_OWNER.replace("{1}", "Baseline"), retry: false },
      { part: "Review results", kind: "loading", text: LOADING_LINE, retry: false },
    ]);
    expect(pilotHidden(bad)).toEqual(PILOT_PARTS.flatMap((p) => [...p.hide]));
    expect(pilotStatuses(input({ sec: "quality", ...pilot }))).toEqual([]);
    expect(pilotHidden(input({ sec: "quality", ...pilot }))).toEqual([]);
    expect(pilotStatuses(input({ sec: "quality", ...pilot, level: "read", viewer: sales }))).toEqual([]);
    expect(pilotStatuses(input({ sec: "margin" }))).toEqual([]);
    expect(pilotStatuses(input({ sec: "quality", timers: { state: "unavailable" } }))).toEqual([]);
    expect(PILOT_PARTS.map((p) => p.key)).toEqual(["fixes", "baseline", "reviews"]);
  });
  it("draws in the markup: the log rows and the baseline line, with the design's sample rows nowhere", () => {
    const root = parseHtml(html({ sec: "quality", ...pilot }));
    const text = (sel: string) => selectAll(root, sel).map(tableText).map((t) => t.replace(/\s+/g, " ").trim());
    expect(text('[data-s="quality"] > .pg-sub2:nth-child(7) ul.pg-log > li')).toEqual(["P-1061 Quote re-issued to add two flashing kits (Quote) Dec 10 · 12 min · Ann Seller"]);
    expect(selectAll(root, '[data-s="quality"] > .pg-sub2:nth-child(7) a.pg-lk').map((a) => attr(a, "href"))).toEqual(["/projects/j1"]);
    expect(text('[data-s="quality"] .pg-qbar > p.kit-p')[0]).toContain("Baseline entered by Bo Estimator");
    expect(text('tr[data-fig="wipe"]')[0]).toContain("Passed, checked by Bo Estimator, Dec 9, 2026");
  });
  it("the sheets: choices of the review figures with the server's labels, the five baseline fields in the server's order, the result buttons", () => {
    const v = q();
    expect(v.pgRevFigs).toEqual(REVIEW_FIGURES.map((id) => ({ id, label: REVIEW_FIGURE_LABELS[id] })));
    expect(v.pgBaseFields.map((f: Bag) => f.fid)).toEqual(BASELINE_FIELDS.map((k) => `pg-f-${k}`));
    expect(v.pgBaseFields.map((f: Bag) => f.label)).toEqual(["Paperwork fixes per job", "Minutes from arrival to approved quote", "Minutes on the roof", "Office minutes per job", "Photos and documents per job"]);
    expect(v.pgResults.map((r: Bag) => r.label)).toEqual([PASSED, NOT_PASSED]);
    expect(v.pgResults.map((r: Bag) => r.pressed)).toEqual(["false", "false"]);
    const picked: Array<[string, string]> = [];
    const w = q({ sheet: { ...NO_SHEET, F: { res: "not_passed" } }, actions: { field: (k, x) => picked.push([k, x]) } });
    expect(w.pgResults.map((r: Bag) => r.pressed)).toEqual(["false", "true"]);
    w.pgResults[0].pick();
    w.pgIn.what({ target: { value: "typed" } });
    w.pgBaseFields[1].input({ target: { value: "240" } });
    expect(picked).toEqual([["res", "passed"], ["what", "typed"], ["arriveMinutes", "240"]]);
  });
  it("the sheet shows the server's 400 on its field and above, disables Save while saving, and holds it offline", () => {
    const refused = sheetRefusal("minutes", "minutes is a whole number, 1 to 999.");
    expect(refused).toEqual({ E: { min: "minutes is a whole number, 1 to 999." }, msg: "Nothing was saved. minutes is a whole number, 1 to 999." });
    expect(sheetRefusal("checkedOn", "checkedOn is not after today.").E).toEqual({ date: "checkedOn is not after today." });
    expect(sheetRefusal("documentId", "x").E).toEqual({ doc: "x" });
    expect(sheetRefusal("officeMinutes", "x").E).toEqual({ officeMinutes: "x" });
    expect(sheetRefusal(undefined, "Not found.")).toEqual({ E: {}, msg: "Nothing was saved. Not found." });
    expect(sheetRefusal("unheard", "x").E).toEqual({});
    const v = q({ sheet: { ...NO_SHEET, F: { what: "w", min: "0", arriveMinutes: "x" }, E: { ...refused.E, arriveMinutes: "bad" }, msg: refused.msg } });
    expect(v.pgMsg).toBe(refused.msg);
    expect(v.pgErr.min).toBe("minutes is a whole number, 1 to 999.");
    expect(v.pgBad).toMatchObject({ min: "true", what: "false" });
    expect(v.pgBaseFields[1]).toMatchObject({ err: "bad", bad: "true", value: "x" });
    expect(v.pgHold).toBe(false);
    expect(v.pgSaveLabel).toBe("Save");
    expect(q({ sheet: { ...NO_SHEET, busy: true } })).toMatchObject({ pgHold: true, pgSaveLabel: "Saving…" });
    expect(q({ ui: { offline: true } })).toMatchObject({ pgHold: true, pgOffline: true });
    expect(q().pgOffline).toBe(false);
    // The markup: the message above the field, the error under it, Save held while saving.
    const out = html({ sec: "quality", ...pilot, sheet: { ...NO_SHEET, F: {}, E: refused.E, msg: refused.msg, busy: true } }, true);
    expect(out).toContain("Nothing was saved. minutes is a whole number, 1 to 999.");
    expect(out).toContain('id="pg-e-min"');
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*><span class="sc-interp">Saving…<\/span><\/button>/);
  });
  it("the choices are checked before the ask: the job and its signed document, the figure and the result; the typed values are the server's to check", () => {
    expect(fixNeeds({})).toEqual({ job: "Choose the job.", doc: "Choose the job first, then its signed document." });
    expect(fixNeeds({ job: "j1" })).toEqual({ doc: "Choose the signed document." });
    expect(fixNeeds({ job: "j1", doc: "d1" })).toEqual({});
    expect(reviewNeeds({})).toEqual({ fig: "Choose the figure.", res: "Choose Passed or Did not pass." });
    expect(reviewNeeds({ fig: "wipe", res: "passed" })).toEqual({});
    expect(fixBody({ what: " w ", job: "j1", doc: "d1", min: " 12 " })).toEqual({ projectId: "j1", documentId: "d1", what: " w ", minutes: "12" });
    expect(baselineBody({ fixes: "2", arriveMinutes: " 240", roofMinutes: "", officeMinutes: "9", photosDocuments: "0" })).toEqual({ fixes: "2", arriveMinutes: "240", roofMinutes: "", officeMinutes: "9", photosDocuments: "0" });
    expect(reviewBody({ fig: "wipe", res: "passed", date: "2026-12-12", who: "Bo", note: "  " })).toEqual({ figure: "wipe", result: "passed", checkedOn: "2026-12-12", checkedBy: "Bo" });
    expect(reviewBody({ fig: "wipe", res: "passed", date: "2026-12-12", who: "Bo", note: "n" })).toMatchObject({ note: "n" });
    expect(PILOT_LIMITS.minutesMax).toBe(999);
  });
  it("the fix sheet's job list, the job's signed documents and what the document list says", () => {
    const sh = (over: Partial<SheetState>): SheetState => ({ ...NO_SHEET, ...over });
    const jobs = ready([{ id: "j1", label: "P-1061 · 1 Example Rd" }]);
    expect(q({ sheet: sh({ jobs }) })).toMatchObject({ pgFixJobs: [{ id: "j1", label: "P-1061 · 1 Example Rd" }], pgNoDocs: true, pgDocPrompt: NO_JOB_DOCS.none, pgFixDocs: [] });
    expect(q({ sheet: sh({ jobs, F: { job: "j1" }, docs: LOADING }) })).toMatchObject({ pgNoDocs: true, pgDocPrompt: NO_JOB_DOCS.loading });
    expect(q({ sheet: sh({ jobs, F: { job: "j1" }, docs: { state: "unavailable" } }) })).toMatchObject({ pgNoDocs: true, pgDocPrompt: NO_JOB_DOCS.down });
    expect(q({ sheet: sh({ jobs, F: { job: "j1" }, docs: ready([]) }) })).toMatchObject({ pgNoDocs: true, pgDocPrompt: NO_JOB_DOCS.empty });
    expect(q({ sheet: sh({ jobs, F: { job: "j1" }, docs: ready([{ id: "d1", label: "Quote · Dec 1" }]) }) })).toMatchObject({ pgNoDocs: false, pgDocPrompt: NO_JOB_DOCS.pick, pgFixDocs: [{ id: "d1", label: "Quote · Dec 1" }] });
    // A job list that failed is said on the job's field, never an empty list.
    const down = q({ sheet: sh({ jobs: { state: "unavailable" } }) });
    expect(down.pgErr.job).toBe(JOBS_DOWN);
    expect(down.pgBad.job).toBe("true");
    expect(SIGNED_DOCUMENT_KINDS).toContain("agreement");
  });
  it("the sheets' own save lines are worded", () => {
    expect(Object.values(SAVE_LINES)).toHaveLength(4);
  });
});

describe("Page(v) and PageAfter(v) drawn from the bags", () => {
  // The design's sample strings, as the pinned board holds them (its logic and its registry): none may reach the live page.
  const SAMPLE = [
    "Carson DeYoung edited it at 10:09 am.", "Carson DeYoung", "Carson edited", "As of 10:12 am", "Saturday, November 14", "P-1039", "P-1036", "P-1032", "P-1041", "P-1043",
    "Lindgren", "Larkspur", "Jaran", "Gabe", "Eli", "Since Oct 20", "Nov 14", "Oct 27", "skylight flashing kits", "Mon Nov 16", "Tue Nov 17", "$23,400",
    "incomplete: a cost is unknown", "Nightly count", "the eleven rows", "Owner override", "Nov 14, 2026", "12 Opportunity Leads",
    "Quote v1 re-issued as v2", "Baseline entered by Carson", "Nov 14, 10:12 am",
  ];
  const registry = readFileSync("fixtures/canvas/registry.ts", "utf8");
  /** The visible text of the markup once the parts left undrawn are taken out (by place). */
  function visibleText(markup: string): string {
    const root = parseHtml(markup);
    for (const sel of REPORTS_UNDRAWN) for (const e of selectAll(root, sel)) e.parentNode!.childNodes = e.parentNode!.childNodes.filter((k) => k !== e);
    const out: string[] = [];
    const walk = (n: MEl) => { for (const k of n.childNodes ?? []) { if (k.nodeName === "#text") out.push((k as unknown as { value: string }).value); else walk(k); } };
    walk(root);
    return out.join(" ");
  }
  it("the sample strings are the board's (read from the registry or the generated markup, not typed alone)", () => {
    expect(registry).toContain("Carson DeYoung");
    expect(readFileSync("app/ui/generated/_pages/Reports.tsx", "utf8")).toContain("Carson DeYoung edited it at 10:09 am.");
  });
  const states: Array<[string, Partial<ReportsInput>]> = [];
  for (const sec of ["dates", "receivables", "margin", "quality", "exports"] as Sec[]) {
    states.push([`Owner ${sec}`, { sec }], [`Owner ${sec}, totals on`, { sec, receivables: ready(withTotal) }], [`Owner ${sec}, failed`, { sec, paperwork: { state: "unavailable" }, receivables: { state: "unavailable" }, margin: { state: "unavailable" }, timers: { state: "unavailable" } }],
      [`Owner ${sec}, loading`, { sec, paperwork: LOADING, receivables: LOADING, margin: LOADING, timers: LOADING }], [`Sales Read ${sec}`, { sec, level: "read", viewer: sales }], [`None ${sec}`, { sec, level: "none", viewer: sales }]);
  }
  for (const [name, over] of states) {
    it(`${name}: renders without throwing and without a design sample string`, () => {
      const out = html(over, true);
      expect(out.length).toBeGreaterThan(100);
      const seen = visibleText(out);
      for (const s of SAMPLE) expect(seen, s).not.toContain(s);
    });
  }
  it("the stale-edit alert (the 'Carson DeYoung edited it' sentence) is behind kitStale, which this page never sets", () => {
    const v = build({ sec: "quality" });
    expect(v.kitStale).toBeUndefined();
    expect(html({ sec: "quality" }, true)).not.toContain("edited it at");
    // And the sheets that hold it (fix, baseline, review) are not given their flags by the page's own values.
    expect(v.shp).not.toMatchObject({ PGFIX: true });
    expect(v.shp).not.toMatchObject({ PGBASE: true });
    expect(v.shp).not.toMatchObject({ PGREV: true });
  });
  it("a receivables row draws its job and its receivable; the total row only with outstandingTotal; no margin total", () => {
    const rec = parseHtml(html({ sec: "receivables" }));
    expect(selectAll(rec, "tfoot").length).toBe(1); // the unpaid-by-age count row; the receivables table has none
    const withRow = parseHtml(html({ sec: "receivables", receivables: ready(withTotal) }));
    expect(selectAll(withRow, "tfoot").length).toBe(2);
    expect(selectAll(parseHtml(html({ sec: "margin" })), "tfoot").length).toBe(0);
    expect(selectAll(parseHtml(html({ sec: "receivables" })), "tbody th a.pg-lk").map(tableText)).toEqual(expect.arrayContaining(["P-1061"]));
  });
});

describe("REPORTS_UNDRAWN against the pinned markup", () => {
  const count = (sec: Sec, sel: string, over: Partial<ReportsInput> = {}) => selectAll(parseHtml(html({ sec, ...over })), sel).length;
  it("no selector reads a label, text or attribute but the board's own section name (data-s)", () => {
    const joined = REPORTS_UNDRAWN.join(" ").replace(/\[data-s="[a-z]+"\]/g, "");
    expect(joined).not.toMatch(/aria-label|\[|:contains|:is\(|:not\(/);
  });
  it("each selector finds elements where the pinned markup draws them", () => {
    const where: Record<string, { sec: Sec; over?: Partial<ReportsInput> }> = {
      ".pg-hd > .pg-hdt > p": { sec: "dates" },
      ".pg-hd > .pg-hda": { sec: "receivables" },
      '[data-s="dates"] > p.kit-p': { sec: "dates" },
      '[data-s="margin"] > p.kit-p': { sec: "margin" },
      '[data-s="quality"] > .pg-sub2:nth-child(8)': { sec: "quality" },
      '[data-s="sources"] > p.kit-p': { sec: "quality" },
      ".pg-mine > p.kit-p": { sec: "quality", over: { level: "read", viewer: sales } },
      ".pg-mine > ul.pg-log": { sec: "quality", over: { level: "read", viewer: sales } },
      '[data-s="exports"] .pg-exl > li:nth-child(1) .pg-tag': { sec: "exports" },
      '[data-s="exports"] .pg-exl > li:nth-child(3)': { sec: "exports" },
      '[data-s="exports"] > h3.kit-h3': { sec: "exports" },
    };
    // The four parts that draw are the 4th to 7th children (the W8 counts, then the fix log) and are not matched; the two after them are.
    const kids = selectAll(parseHtml(html({ sec: "quality" })), '[data-s="quality"] > .pg-sub2').map((e) => attr(e, "data-s"));
    expect(kids).toEqual(["sources", "accepted", "retired", null, null, null]);
    expect(REPORTS_UNDRAWN.filter((x) => x.includes("nth-child(7)") || x.includes("pg-qbar"))).toEqual([]);
    expect(kids.slice(3).map((_, n) => n + 7)).toEqual([7, 8, 9]);
    for (const p of [...COUNT_PARTS, ...PILOT_PARTS]) for (const sel of p.hide) expect(count("quality", sel), sel).toBeGreaterThan(0);
    // The fix log is the 7th child, under its own heading; the baseline line and the three sheet buttons are the bar above the figures.
    expect(tableText(selectAll(parseHtml(html({ sec: "quality" })), '[data-s="quality"] > .pg-sub2:nth-child(7) > h3')[0]!).trim()).toBe("Paperwork fix log");
    expect(selectAll(parseHtml(html({ sec: "quality" })), '[data-s="quality"] .pg-qbar .kit-row > button').map((b) => tableText(b).trim())).toEqual(["Log a paperwork fix…", "Enter baseline…", "Record a review result…"]);
    for (const [sel, w] of Object.entries(where)) {
      expect(REPORTS_UNDRAWN as readonly string[], sel).toContain(sel);
      expect(count(w.sec, sel, w.over), sel).toBeGreaterThan(0);
    }
    // The column rules: every column of the section's own table is found, and the unpaid-by-age table (under it) is not.
    const cols = REPORTS_UNDRAWN.filter((s) => s.includes(":nth-child(") && s.includes(".sv-t"));
    expect(cols).toHaveLength((6 + 4) * 2);
    for (const sel of cols) expect(count(sel.includes('"receivables"') ? "receivables" : "margin", sel, { receivables: ready(withTotal) }), sel).toBeGreaterThan(0);
    const sectionTable = (sec: Sec, over: Partial<ReportsInput> = {}) => selectAll(parseHtml(html({ sec, ...over })), `[data-s="${sec}"] > .pg-tw .sv-t`);
    expect(sectionTable("receivables")).toHaveLength(1);
    expect(sectionTable("margin")).toHaveLength(1);
  });
  it("what they hide leaves the job and the Outstanding column, and the job, the contract in the margin table", () => {
    const rec = parseHtml(html({ sec: "receivables", receivables: ready(withTotal) }));
    const [table] = selectAll(rec, '[data-s="receivables"] > .pg-tw .sv-t');
    const hidden = new Set(cols("receivables"));
    const head = selectAll(table!, "thead th").map(tableText).map((t) => t.trim());
    expect(head).toEqual(["Job", "Contract", "Invoiced", "Collected", "Pending", "Held by a mortgage company", "Outstanding", "Remaining not invoiced"]);
    expect([...hidden].sort()).toEqual([2, 3, 4, 5, 6, 8]);
    const mar = parseHtml(html({ sec: "margin" }));
    const [mt] = selectAll(mar, '[data-s="margin"] > .pg-tw .sv-t');
    expect(selectAll(mt!, "thead th").map(tableText).map((t) => t.trim())).toEqual(["Job", "Contract", "Materials", "Labor", "Approved margin", "Realized margin"]);
  });
  function cols(sec: string): number[] {
    return [...new Set(REPORTS_UNDRAWN.filter((s) => s.startsWith(`[data-s="${sec}"] > .pg-tw .sv-t td`)).map((s) => Number(/nth-child\((\d+)\)/.exec(s)![1])))];
  }
});

const BASELINE_WORDS = ["Paperwork fixes per job", "Minutes from arrival to approved quote", "Minutes on the roof", "Office minutes per job", "Photos and documents per job"];
const q0 = (f: string) => BASELINE_WORDS[(BASELINE_FIELDS as readonly string[]).indexOf(f)]!;
describe("the words this page makes have a row in English and in Español", () => {
  const en = JSON.parse(readFileSync("public/words/en.json", "utf8")) as Record<string, string>;
  const es = JSON.parse(readFileSync("public/words/es.json", "utf8")) as Record<string, string>;
  const rules = JSON.parse(readFileSync("app/words/rules.json", "utf8"));
  const words = makeWords({ en, es }, rules);
  const made: string[] = [
    ...Object.values(LINES), ...LIST_NAMES.map((n) => LINES.listAria.replace("{1}", n)),
    OWNER_ONLY, LOADING_LINE, DOWN_LINE, AGES_DOWN_LINE, DENIED_TITLE, DENIED_TEXT, DENIED_LINK,
    // the W8 counts: the parts' lines, the server's words for the people, the sources (the ones the design's own list lacks too) and the design's static text
    ...COUNT_PARTS.flatMap((p) => [PART_DOWN.replace("{1}", p.name), PART_OWNER.replace("{1}", p.name)]),
    "All time", "By person", "By lead source", "All approved quotes", "No seller recorded", "Unnamed member", "unknown: no approved quote", "Ad", "Word of mouth", "Storm opportunity",
    "Phone call, 3 leads. Open the jobs from this source", "Referral, 1 lead. Open the jobs from this source",
    "Leads and jobs by source ·", "Leads received per source", "All sources", "Quotes accepted of quotes approved ·", "Who or source", "Share accepted", "Retired jobs by reason ·", "All reasons",
    "Quotes accepted out of quotes approved, per person and per lead source", "Jobs retired to Lost and Dead, per reason on the Retire sheet",
    "A quote counts once, from its first approved version. Rows follow the team list and the source list; a source with no approved quote in the period is left out.",
    ...Object.values(LEAD_SOURCES), ...Object.values(RETIREMENT_REASONS).filter((r) => r !== "Completed"),
    "unknown", "unknown: no events yet", "none", "1 invoice", "2 invoices", "All jobs", "Direct cost $3,800.00 · Margin unknown: excise factor not set",
    "Agreement", "Payments", "Quote", "Speed to lead", "Median inquiry to first contact", "median of the jobs with both times stored", "red over 30", "shown, not graded",
    "Arrival on site to approved document", "“Mark arrived” to approval", "at or below the baseline", "16 min (2 leads)", "12 min (1 lead)", "90 min (1 quote)", "90 min (3 quotes)", "2 of 3 jobs",
    ...["Paperwork dates", "Receivables by job", "Margin by job", "Speed and quality", "Exports"],
    // the pilot records: the parts' lines, the sheets' lines, the rows and the baseline line, the review results
    ...PILOT_PARTS.flatMap((p) => [PART_DOWN.replace("{1}", p.name), PART_OWNER.replace("{1}", p.name)]),
    ...Object.values(SAVE_LINES), JOBS_DOWN, ...Object.values(NO_JOB_DOCS), PASSED, NOT_PASSED, "Met", "Not met",
    "Paperwork fix log", "Review results", "Choose the job.", "Choose the signed document.", "Choose the job first, then its signed document.", "Choose the figure.", "Choose Passed or Did not pass.", "Nothing was saved. Try again.",
    // the sheets' composite lines: a whole line is looked up, so each need has its own row under "Nothing was saved."
    ...[...Object.values(FIX_NEEDS), ...Object.values(REV_NEEDS)].map(needsLine),
    "Enter baseline…", "Enter a new baseline…", baselineLine(null, "America/Chicago"), baselineLine(baselineBodyIn.current, "America/Chicago"),
    reviewValue(wipe), reviewEvent(wipe), reviewEvent({ ...wipe, note: null, result: "not_passed" }), "2 results recorded", "1 result recorded",
    ...REVIEW_FIGURES.map((f) => REVIEW_FIGURE_LABELS[f]), "every photo is still on file after a phone is cleared", "all photos", "a second person restores the backup", "passed", "an export opened on another computer",
    "observed once", "yes", "the customer repeats the job summary back", "recorded on each job",
    ...BASELINE_FIELDS.map((f) => q0(f)),
    // the sheets' and the log's own static text (the pinned markup's)
    "Log a paperwork fix…", "Record a review result…", "Log a paperwork fix", "Close log a paperwork fix", "What was fixed", "Which job", "Choose a job", "Which signed document",
    "Accepted quotes, executed contracts and change orders on file for the job.", "Minutes it took", "Logging a fix needs a connection. Nothing was saved.", "Close enter baseline",
    "On the paper job, the way the work was done before Rooftec. Whole numbers.", "Entering the baseline needs a connection. Nothing was saved.", "Record a review result", "Close record a review result",
    "Which figure", "Choose a figure", "Who checked", "Recording a review result needs a connection. Nothing was saved.", PART_DOWN.replace("{1}", "Baseline"),
  ];
  it("every line is a row (exact or a pattern) and reads differently in Español", () => {
    const missing = made.filter((t) => !words.has(t));
    expect(missing).toEqual([]);
    const same = made.filter((t) => words.translate(t, "es") === t);
    expect(same).toEqual([]);
  });
  it("a sheet's missing-choice line reads whole in Español, never half in English", () => {
    expect(words.translate(needsLine(FIX_NEEDS.job), "es")).toBe("No se guardó nada. Elija el trabajo.");
    expect(words.translate(needsLine(FIX_NEEDS.docFirst), "es")).toBe("No se guardó nada. Elija primero el trabajo y luego su documento firmado.");
    expect(words.translate(needsLine(FIX_NEEDS.doc), "es")).toBe("No se guardó nada. Elija el documento firmado.");
    expect(words.translate(needsLine(REV_NEEDS.fig), "es")).toBe("No se guardó nada. Elija la cifra.");
    expect(words.translate(needsLine(REV_NEEDS.res), "es")).toBe("No se guardó nada. Elija Aprobado o No aprobado.");
    expect(words.translate(SAVE_LINES.failed, "es")).toBe("No se guardó nada. Inténtelo de nuevo.");
  });
});

describe("the idempotency key of a sheet's Save", () => {
  let n = 0;
  const mint = () => `k${++n}`;
  it("is new for the first Save and kept while the same kind and body are sent again", () => {
    const first = attemptFor(null, "fix", '{"what":"a"}', mint);
    expect(first).toEqual({ kind: "fix", body: '{"what":"a"}', key: first.key });
    const again = attemptFor(first, "fix", '{"what":"a"}', mint);
    expect(again.key).toBe(first.key);
    expect(attemptFor(again, "fix", '{"what":"a"}', mint)).toBe(again);
  });
  it("is new when the body is edited or the kind differs", () => {
    const first = attemptFor(null, "fix", '{"what":"a"}', mint);
    const edited = attemptFor(first, "fix", '{"what":"ab"}', mint);
    expect(edited.key).not.toBe(first.key);
    expect(edited.body).toBe('{"what":"ab"}');
    const other = attemptFor(edited, "rev", '{"what":"ab"}', mint);
    expect(other.key).not.toBe(edited.key);
  });
  it("is kept after a refusal, a 5xx or no answer, and dropped after a success or a 409", () => {
    const a = attemptFor(null, "base", "{}", mint);
    for (const r of [{ ok: false, status: 0 }, { ok: false, status: 500 }, { ok: false, status: 503 }, { ok: false, status: 400 }, { ok: false, status: 403 }]) expect(attemptAfter(a, r)).toBe(a);
    expect(attemptAfter(a, { ok: true })).toBeNull();
    expect(attemptAfter(a, { ok: false, status: 409 })).toBeNull();
    // a Save after a success or a 409 starts from none: a new key, even for the same body
    expect(attemptFor(attemptAfter(a, { ok: true }), "base", "{}", mint).key).not.toBe(a.key);
    expect(attemptFor(attemptAfter(a, { ok: false, status: 409 }), "base", "{}", mint).key).not.toBe(a.key);
  });
});
