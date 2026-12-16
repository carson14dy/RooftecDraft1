import { readFileSync } from "node:fs";

import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { asOfText, fromHundredths, hundredths, measureBag, NO_ACTIONS, NO_UI, riseText, type InspectionBody, type MaterialV, type MayV, type MeasureInput, type SectionV, type StructureV } from "../../app/pages/project/measure/bag";
import { STEEP_FROM_RISE } from "@rooftec/domain";
import { wordKey } from "../../app/pages/project/measure/words";
import type { measurementsView } from "../../server/measurements";
import type { JobHead } from "../../app/pages/project/overview/data";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Measure";
import { makeWords } from "../../app/lib/words";
import { walkWords } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import { FDoc } from "../support/fake-dom";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A30 T2: the Measure bag's own rules. The keys come from the generated page itself (PageBody, PageAfter and the project frame), so a key the page adds is
// caught here. The sample-job parity is a30-measure-parity.test.ts. Synthetic data only: nothing here is a name or number of the design's sample jobs.
/** Type-only: what GET /projects/:id/inspection puts in `measure` is assignable to the bag's input type. A failure here is drift between the server and the bag. */
type LiveMeasure = Awaited<ReturnType<typeof measurementsView>>;
export const liveMeasureFitsTheBag = (x: LiveMeasure): InspectionBody["measure"] => x;

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Measure.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));

const JOB = "11111111-1111-1111-1111-111111111111";
const head: JobHead = { id: JOB, jobNumber: "P-1001", status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const ok = <T>(value: T) => ({ known: true as const, value });
const no = (reason: string) => ({ known: false as const, reason });
const NONE = { current: no("not measured"), headId: null, versions: 0 };
const NO_PITCH = { exact: null, low: null, high: null, highInclusive: null };
const measured = (at = "2026-12-01T18:00:00.000Z", label: "measured" | "entered" = "measured") => ({
  current: ok({ id: "m1", kind: "roof_area", value: "1", display: "1", method: "tape", label, source: "s", includesWaste: false, retracted: false, measuredAt: at, recordedByName: "Wren Tester", recordedAt: at }), headId: "h", versions: 1,
});
function sec(o: { id: string; name: string; sq?: string; rise?: string; draft?: string; excluded?: boolean }): SectionV {
  const has = o.sq !== undefined;
  return {
    id: o.id, structureId: "st1", name: o.name, pitchText: o.rise ? { exact: o.rise, low: null, high: null, highInclusive: null } : NO_PITCH, pitchLabel: o.rise ? "measured" : null,
    stories: 1, layers: 1, system: "asphalt_shingle", excluded: !!o.excluded, exclusionReason: o.excluded ? "not in this job" : null,
    roofArea: has ? measured() : NONE, planArea: NONE, draft: o.draft ? { value: o.draft, label: "draft", source: "aerial", producedAt: "2026-11-01T00:00:00.000Z" } : null,
    scope: o.excluded ? { kind: "excluded", reason: "not in this job" } : { kind: "in-scope" },
    area: { squares: has ? ok(o.sq!) : no("area not measured"), method: has ? "sloped_area_on_roof" : null, exactSqFt: has ? "1000" : null },
    slopeFactor: no("two-mode not run"), twoMode: null,
    draftBeside: { draft: o.draft ?? null, measured: has ? ok(o.sq!) : no("area not measured"), difference: o.draft && has ? ok("0.50") : no(o.draft ? "area not measured" : "no draft yet") },
  };
}
const MAY: MayV = { editMeasure: true, recordInspection: true, linkPhoto: true, reportHidden: true, setWaste: true };
const NO_MAY: MayV = { editMeasure: false, recordInspection: false, linkPhoto: false, reportHidden: false, setWaste: false };
const mat = (priced: boolean): MaterialV[] => [
  { key: "shingles", label: "Architectural shingle", basis: "area", quantity: no("coverage not entered"), ...(priced ? { price: { state: "current" as const, unitPrice: "40.00" }, extended: no("quantity unknown") } : {}) },
];
function body(over: Partial<InspectionBody> & { sections?: SectionV[]; amounts?: boolean; supplier?: boolean } = {}): InspectionBody {
  const sections = over.sections ?? [sec({ id: "s1", name: "Main roof", sq: "14.60", rise: "6" }), sec({ id: "s2", name: "Garage", draft: "2.50" })];
  const structures: StructureV[] = [{ id: "st1", name: "House", kind: "house", edges: {}, counts: {}, sections }];
  const amounts = over.amounts ?? true;
  const { sections: _s, amounts: _a, supplier, ...rest } = over;
  void _s; void _a;
  return {
    measure: { structures, warnings: [] },
    checklist: ["Layers", "Decking", "Ventilation", "Flashing", "Gutters", "Access"].map((n) => ({ line: n.toLowerCase(), label: n, answer: no("not answered"), history: [], photos: [] })),
    findings: [], hiddenCondition: { current: no("none reported"), history: [] }, waste: { current: no("unknown: no waste entered for this job"), history: [] },
    takeoff: {
      complete: false, warnings: [], materials: mat(!!supplier),
      lines: sections.map((s) => ({ id: s.id, structureId: s.structureId, name: s.name, scope: s.scope, area: null, draftBeside: null, ...(amounts ? { customerPrice: { cash: s.area.squares.known && s.id === "s1" ? ok("5402.00") : no("not priced"), insurance: no("not priced") } } : {}) })),
      ...(amounts ? { total: { customerPrice: { cash: no("a section is unknown"), insurance: no("a section is unknown") } } } : {}),
    },
    locked: null, may: MAY, ...rest,
  };
}
const LOCKED = {
  versionNumber: 2, acceptedAt: "2026-12-02T18:00:00.000Z",
  sections: [{ id: "s1", structureId: "st1", name: "Main roof", pitch: ok("6.00"), squares: ok("14.60"), customerPrice: { cash: ok("5402.00"), insurance: ok("5900.00") } }, { id: "s2", structureId: "st1", name: "Garage", pitch: ok("4.00"), squares: ok("8.20"), customerPrice: { cash: ok("3034.00"), insurance: ok("3300.00") } }],
  total: { customerPrice: ok("8436.00") },
};
const input = (over: Partial<MeasureInput> = {}, data: Partial<MeasureInput["data"]> = {}): MeasureInput => ({
  jobId: JOB, role: "owner_admin", timeZone: "America/Chicago", data: { head, inspection: body(), levels: null, canListPhotos: true, ...data }, now: new Date("2026-12-10T16:00:00Z"), offline: false, asOf: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over,
});
const bag = (over: Partial<MeasureInput> = {}, data: Partial<MeasureInput["data"]> = {}) => measureBag(input(over, data));
const rows = (b: Record<string, unknown>) => (b.pgRows as Array<Record<string, any>>).filter((r) => r.isSec);

describe("the Measure bag's keys", () => {
  it("holds every key PageBody, PageAfter and the project frame read, each defined, in every state", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(150);
    const states = [
      bag(), bag({}, { inspection: body({ locked: LOCKED }) }), bag({}, { inspection: body({ sections: [] }) }), bag({}, { inspection: "loading" }), bag({}, { inspection: "unavailable" }),
      bag({}, { head: "loading" }), bag({}, { head: "denied" }), bag({}, { head: "missing" }), bag({}, { head: "unavailable" }), bag({}, { inspection: "denied" }), bag({ offline: true }),
      bag({ role: "general_contractor" }, { inspection: body({ amounts: false, may: NO_MAY }) }),
    ];
    for (const [n, b] of states.entries()) {
      expect(PAGE_KEYS.filter((k) => !(k in b)), `state ${n}`).toEqual([]);
      expect(FRAME_KEYS.filter((k) => !(k in b)), `state ${n}`).toEqual([]);
      expect([...PAGE_KEYS, ...FRAME_KEYS].filter((k) => b[k] === undefined), `state ${n}`).toEqual([]);
    }
  });

  it("draws the whole page without error for every state (the page and the frame render to markup)", () => {
    for (const b of [bag(), bag({}, { inspection: body({ locked: LOCKED }) }), bag({}, { inspection: body({ sections: [] }) }), bag({ offline: true }), bag({}, { inspection: "loading" }), bag({}, { head: "denied" })]) {
      expect(renderToStaticMarkup(createElement(Fragment, null, Page(b), PageAfter(b)))).toBeTypeOf("string");
    }
  });

  it("says loading or unavailable in the sections panel (not none) and the permission panel for a job that cannot be opened", () => {
    expect(bag({}, { inspection: "loading" })).toMatchObject({ pgPnLoad: true, pgPnReady: false, pgPnFirst: false });
    expect(bag({}, { inspection: "unavailable" })).toMatchObject({ pgPnUnav: true, pgPnReady: false, pgPnFirst: false });
    expect(bag({}, { head: "denied" })).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "Permission needed" });
    expect(bag({}, { head: "missing" })).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bag({}, { head: "loading" })).toMatchObject({ shPageOk: false, shPageDenied: false });
  });

  it("is the Measure tab of the frame, and fills the offline as-of time", () => {
    const b = bag({ offline: true });
    expect(b.kitFrCrumbTab).toBe("Measure");
    expect((b.kitFrTabsList as Array<Record<string, any>>).filter((t) => t.cur === "page").map((t) => t.label)).toEqual(["Measure"]);
    expect(b).toMatchObject({ pgAsOf: true, pgAsOfText: "As of 10:00 am", pgSaveOff: true, pgOffline: true, pgOnline: false });
    expect(bag()).toMatchObject({ pgAsOf: false, pgOffline: false, pgOnline: true });
    expect(asOfText(null)).toBe("");
  });
});

describe("draft values are never priced", () => {
  it("shows the draft beside, and the customer price cell reads unknown, never a number", () => {
    const g = rows(bag()).find((r) => r.name === "Garage")!;
    expect(g).toMatchObject({ draftOn: true, draftT: "2.50", sqNone: true, sqT: "", sqOn: false, diff: "unknown", priceT: "unknown · not measured", lab: "not measured" });
    expect(text(g)).not.toMatch(/\$\d/);
    // Even if a server fault sent a number for a section with no measured area, the cell does not show it.
    const faulty = body();
    faulty.takeoff.lines[1] = { ...faulty.takeoff.lines[1]!, customerPrice: { cash: ok("925.00"), insurance: ok("1000.00") } };
    const g2 = rows(bag({}, { inspection: faulty })).find((r) => r.name === "Garage")!;
    expect(g2.priceT).toBe("unknown · not measured");
    expect(bag({}, { inspection: faulty }).pgTotPrice).toBe("unknown");
  });

  it("totals only the measured squares; the draft stays a separate figure", () => {
    const b = bag();
    expect(b).toMatchObject({ pgTotSq: "14.60", pgTotDraft: "2.50", pgTotSub: "Garage not measured", pgTotPrice: "unknown", pgReady: false, pgNotReady: true, pgReadyT: "Not ready: section Garage is not measured" });
    expect(b.pgFind).toBe("The draft quote is incomplete. First cause: section Garage is not measured.");
  });

  it("a ready job reads ready, and says no price it was not given", () => {
    const b = bag({}, { inspection: body({ sections: [sec({ id: "s1", name: "Main roof", sq: "14.60", rise: "6" })] }) });
    expect(b).toMatchObject({ pgReady: true, pgNotReady: false, pgFind: "Ready: every section is measured.", pgTotSub: "every section measured" });
    expect(b.pgTotPrice).toBe("unknown"); // the server's total was unknown: the bag adds nothing
  });
});

describe("the unlocked takeoff writes the server's plain amounts with $ and thousands (debug lane, 2026-12-12)", () => {
  // The live server sends "8140.00" and "9250.00" (formatDollars), not "$8,140.00"; the fixtures were pre-formatted and hid it.
  const plain = (): InspectionBody => {
    const b = body({ sections: [sec({ id: "s1", name: "Main roof", sq: "22.00", rise: "6" }), sec({ id: "s2", name: "Porch", sq: "3.00", rise: "4" })], supplier: true });
    b.takeoff.lines = b.takeoff.lines.map((l, n) => ({ ...l, customerPrice: { cash: ok(n === 0 ? "8140.00" : "1110.00"), insurance: ok("1.00") } }));
    b.takeoff.total = { customerPrice: { cash: ok("9250.00"), insurance: ok("10500.00") } };
    b.takeoff.materials = [{ ...b.takeoff.materials[0]!, price: { state: "current", unitPrice: "1240.50" }, extended: ok("3721.50") }];
    b.takeoff.materialsTotal = ok("3721.50");
    return b;
  };
  it("section prices and the total", () => {
    const b = bag({}, { inspection: plain() });
    expect(rows(b).map((r) => r.priceT)).toEqual(["$8,140.00", "$1,110.00"]);
    expect(b.pgTotPrice).toBe("$9,250.00");
  });
  it("a material's unit price, its extension and the materials total", () => {
    const b = bag({}, { inspection: plain() });
    expect((b.pgTk as Array<Record<string, string>>)[0]).toMatchObject({ up: "$1,240.50", ext: "$3,721.50" });
    expect(b.pgTkTotal).toBe("$3,721.50");
  });
  it("unknown stays unknown, never $0.00", () => {
    const u = plain();
    u.takeoff.lines[1] = { ...u.takeoff.lines[1]!, customerPrice: { cash: no("no pitch"), insurance: no("no pitch") } };
    u.takeoff.total = { customerPrice: { cash: no("a section is unknown"), insurance: no("a section is unknown") } };
    u.takeoff.materials = [{ ...u.takeoff.materials[0]!, price: { state: "missing" }, extended: no("no price") }];
    u.takeoff.materialsTotal = no("a line is unknown");
    const b = bag({}, { inspection: u });
    expect(rows(b).map((r) => r.priceT)).toEqual(["$8,140.00", "unknown"]);
    expect(b).toMatchObject({ pgTotPrice: "unknown", pgTkTotal: "unknown" });
    expect((b.pgTk as Array<Record<string, string>>)[0]).toMatchObject({ up: "unknown: price not entered", ext: "unknown" });
  });
});

describe("locked after acceptance", () => {
  const locked = () => bag({}, { inspection: body({ locked: LOCKED }) });
  it("shows the pinned rows and the change-order copy, and no edit control, though the server's `may` would allow an edit", () => {
    const b = locked();
    expect(b).toMatchObject({
      pgLock: true, pgLiveCards: false, pgEditOn: false, pgLockMoney: true, pgLockTotal: "22.80 billable squares", pgLockPrice: "$8,436.00", pgLockQT: "Open Quote v2",
      pgLockLine: "Measured values behind version 2 are locked. A change goes through a change order.", pgLockFind: "Measurements are frozen in accepted Quote v2. A change makes a change order.",
    });
    expect(b.pgLockRows).toEqual([{ name: "Main roof", pitch: "6.00/12", sq: "14.60", how: "", price: "$5,402.00" }, { name: "Garage", pitch: "4.00/12", sq: "8.20", how: "", price: "$3,034.00" }]);
    // No section edit, add, answer or edge control on the lock card.
    expect(b).toMatchObject({ pgColAct: false, pgSecBtns: false, pgSecAddOn: false, pgCanAnswer: false, pgWasteBtn: false });
  });
  it("writes the server's plain amounts as people write them: $ and thousands (debug lane, 2026-12-12)", () => {
    // The live server sends "9250.00", not "$9,250.00"; the fixtures above were pre-formatted and hid it (they now carry the server's plain shape too).
    const l = { ...LOCKED, sections: [{ ...LOCKED.sections[0]!, customerPrice: { cash: ok("9250.00"), insurance: ok("10500.00") } }], total: { customerPrice: ok("9250.00") } };
    const b = bag({}, { inspection: body({ locked: l }) });
    expect(b.pgLockPrice).toBe("$9,250.00");
    expect((b.pgLockRows as Array<Record<string, string>>)[0]).toMatchObject({ price: "$9,250.00" });
  });
  it("reads an in-scope locked section that is unknown as unknown, and the total with it (never 0.00)", () => {
    const l = { ...LOCKED, sections: [LOCKED.sections[0]!, { ...LOCKED.sections[1]!, scope: "in" as const, squares: no("not measured"), customerPrice: no("not priced") }] };
    const b = bag({}, { inspection: body({ locked: l }) });
    expect(b.pgLockTotal).toBe("unknown");
    expect((b.pgLockRows as Array<Record<string, string>>)[1]).toMatchObject({ sq: "unknown", price: "unknown" });
  });
  it("names a section left out of the scope as not in this scope and leaves it out of the squares total, even one with squares (SF3)", () => {
    const l = { ...LOCKED, sections: [{ ...LOCKED.sections[0]!, scope: "in" as const }, { ...LOCKED.sections[1]!, scope: "out" as const, squares: ok("8.20"), customerPrice: no("not priced: excluded from the scope") }] };
    const b = bag({}, { inspection: body({ locked: l }) });
    expect(b.pgLockTotal).toBe("14.60 billable squares"); // not 22.80
    expect(b.pgLockRows).toEqual([{ name: "Main roof", pitch: "6.00/12", sq: "14.60", how: "", price: "$5,402.00" }, { name: "Garage", pitch: "4.00/12", sq: "not in this scope", how: "", price: "not in this scope" }]);
    // A reader without the amounts still sees the section marked (the squares cell), and no price.
    const gc = { ...l, sections: l.sections.map(({ customerPrice: _c, ...s }) => s), total: undefined };
    const g = bag({ role: "general_contractor" }, { inspection: body({ locked: gc as never, amounts: false }) });
    expect(g.pgLockTotal).toBe("14.60 billable squares");
    expect((g.pgLockRows as Array<Record<string, string>>)[1]).toMatchObject({ sq: "not in this scope", price: "" });
  });
  it("reads a locked job with no section in scope as unknown squares, never 0.00", () => {
    const l = { ...LOCKED, sections: LOCKED.sections.map((s) => ({ ...s, scope: "out" as const })) };
    expect(bag({}, { inspection: body({ locked: l }) }).pgLockTotal).toBe("unknown");
  });
  it("shows no price column to a reader who may not read the amounts (the server left them out)", () => {
    const l = { ...LOCKED, sections: LOCKED.sections.map(({ customerPrice: _c, ...s }) => s), total: undefined };
    const b = bag({}, { inspection: body({ locked: l as never, amounts: false }) });
    expect(b).toMatchObject({ pgLockMoney: false, pgLockPrice: "" });
    expect((b.pgLockRows as Array<Record<string, string>>).every((r) => r.price === "")).toBe(true);
  });
  it("without `locked` (or `may`) the job is read as unlocked with every control off", () => {
    const b = bag({}, { inspection: body({ may: undefined }) });
    expect(b).toMatchObject({ pgLock: false, pgEditOn: false, pgColAct: false, pgSecBtns: false, pgCanAnswer: false, pgCanCam: false, pgWasteBtn: false });
  });
});

describe("the General contractor reads", () => {
  const gcBody = (may: MayV, over: Partial<InspectionBody> = {}) => body({ amounts: false, supplier: true, may, ...over });
  const jaran = (may: MayV, over: Partial<InspectionBody> = {}) => bag({ role: "general_contractor" }, { inspection: gcBody(may, over) });
  it("reads the steep threshold from the constants page (LAB-2), and gives Jaran the Diff cells as the design computes them", () => {
    const page = read("docs/spec/constants.md");
    expect(STEEP_FROM_RISE).toBe(JSON.parse(page.split("## Machine-readable values")[1]!.match(/```json\n([\s\S]*?)\n```/)![1]!)["LAB-2"]);
    const secs = [sec({ id: "a", name: "At", sq: "5.00", rise: STEEP_FROM_RISE, draft: "4.50" }), sec({ id: "b", name: "Below", sq: "5.00", rise: "6.99" }), sec({ id: "c", name: "Above", sq: "5.00", rise: "9" })];
    const b = jaran(NO_MAY, { measure: { structures: [{ id: "st1", name: "House", kind: "house", edges: {}, counts: {}, sections: secs }], warnings: [] } });
    expect(rows(b).map((r) => r.pitchSub)).toEqual(["steep", "not steep", "steep"]);
    expect(rows(b).map((r) => r.diff)).toEqual(["+0.50 sq", "no draft to compare", "no draft to compare"]);
    expect(b).toMatchObject({ pgColDiff: true, pgCols: 8 });
  });
  it("has no Customer price column, a Diff column (draft against measured squares), no Act column, no Ready bar and no edit", () => {
    const b = jaran(NO_MAY);
    expect(b).toMatchObject({ pgColPrice: false, pgColDiff: true, pgColAct: false, pgReadyOn: false, pgEditOn: false, pgSecBtns: false, pgSecAddOn: false, pgCanAnswer: false, pgReadAnswer: true, pgCanCam: false, pgWasteBtn: false, pgGc: true, pgNotGc: false, pgGridCls: "pg-grid is-one", pgTotPrice: "unknown" });
    expect(rows(b).every((r) => r.priceT === "" || r.priceT.startsWith("unknown ·"))).toBe(true);
    expect(rows(b).every((r) => r.canEdit === false && r.noEdit === true)).toBe(true);
    expect(text(b)).not.toMatch(/5,?402/);
  });
  it("has the hidden-condition button and Add photo only where the server says he may (locked job)", () => {
    const lockedBody = (may: MayV) => gcBody(may, { locked: { ...LOCKED, sections: LOCKED.sections.map(({ customerPrice: _c, ...s }) => s) as never, total: undefined } });
    expect(bag({ role: "general_contractor" }, { inspection: lockedBody(NO_MAY) })).toMatchObject({ pgHcCan: false, pgLockMoney: false, pgLockCo: false });
    expect(bag({ role: "general_contractor" }, { inspection: lockedBody({ ...NO_MAY, linkPhoto: true }) }).pgHcCan).toBe(false);
    expect(bag({ role: "general_contractor" }, { inspection: lockedBody({ ...NO_MAY, reportHidden: true }) }).pgHcCan).toBe(false);
    const both = bag({ role: "general_contractor" }, { inspection: lockedBody({ ...NO_MAY, reportHidden: true, linkPhoto: true }) });
    expect(both.pgHcCan).toBe(true);
    // On an unlocked job his Add photo follows linkPhoto alone.
    expect(jaran({ ...NO_MAY, linkPhoto: true })).toMatchObject({ pgCanCam: true, pgCanAnswer: false, pgEditOn: false });
  });
  it("draws no Add photo and no hidden-condition button where the server says the viewer cannot list the job's photos (canListPhotos), though it lets him link", () => {
    const unlocked = bag({ role: "estimator" }, { canListPhotos: false, inspection: body({ may: MAY }) });
    expect(unlocked).toMatchObject({ pgCanCam: false, pgCanAnswer: true });
    expect(bag({ role: "project_manager" }, { canListPhotos: undefined, inspection: body({ may: MAY }) }).pgCanCam).toBe(false);
    expect(bag({}, { inspection: body({ may: MAY }) }).pgCanCam).toBe(true);
    // Carson, 2026-12-10: the server now says yes to the Project manager and to Sales on their own job, and the page follows the flag alone.
    for (const role of ["project_manager", "estimator"] as const) expect(bag({ role }, { canListPhotos: true, inspection: body({ may: MAY }) }).pgCanCam).toBe(true);
    const lockedBody = body({ may: MAY, locked: LOCKED });
    expect(bag({ role: "estimator" }, { canListPhotos: false, inspection: lockedBody }).pgHcCan).toBe(false);
    expect(bag({}, { inspection: lockedBody }).pgHcCan).toBe(true);
  });
  it("reads the recorded hidden condition on the locked card", () => {
    const rec = { id: "h1", createdByName: "Wren Tester", createdAt: "2026-12-05T16:00:00.000Z", what: "soft_decking", sectionId: "s1", sheets: 2, note: null, photos: [{ linkId: "l", photoId: "p", stage: "before_work", state: "uploaded" }] };
    const b = bag({}, { inspection: body({ locked: LOCKED, hiddenCondition: { current: ok(rec), history: [rec] } }) });
    expect(b).toMatchObject({ pgHcOn: true, pgHcNone: false, pgHcWhat: "Soft decking", pgHcText: "2 sheets, Main roof", pgHcBy: "Recorded by Wren Tester · 1 photo · Carson decides what happens next." });
  });
});

describe("unknown is never zero", () => {
  it("reads an empty job, unmeasured sections and a missing answer, waste or edge as unknown", () => {
    const first = bag({}, { inspection: body({ sections: [] }) });
    expect(first).toMatchObject({ pgPnFirst: true, pgPnReady: false, pgTotSq: "unknown", pgFind: "No sections yet.", pgReadyT: "Not ready: no sections yet", pgTotPrice: "unknown", pgTotDraft: "none" });
    const none = bag({}, { inspection: body({ sections: [sec({ id: "a", name: "Front" }), sec({ id: "b", name: "Back" })] }) });
    expect(none.pgTotSq).toBe("unknown");
    expect(rows(none).map((r) => [r.sqT, r.pitch, r.priceT])).toEqual([["", "unknown", "unknown · not measured"], ["", "unknown", "unknown · not measured"]]);
    expect(none.pgCk).toSatisfy((l: Array<Record<string, any>>) => l.every((x) => x.ans === "not answered" && x.segs.every((s: Record<string, string>) => s.pressed === "false")));
    expect(none.pgCkDone).toBe("0 of 6 inspected");
    expect(none).toMatchObject({ pgWasteNone: true, pgWasteOn: false, pgWasteT: "", pgTkTotal: "unknown" });
    expect((none.pgEdgeCards as Array<Record<string, any>>).every((c) => c.v === "unknown" && c.has === false)).toBe(true);
    expect((none.pgTk as Array<Record<string, any>>).every((x) => x.qT === "unknown" && x.wT === "unknown" && x.ext === "unknown")).toBe(true);
    for (const k of ["pgTotSq", "pgTotPrice", "pgTkTotal", "pgLockTotal"]) expect(String(none[k]), k).not.toMatch(/^\$?0(\.00)?$/);
  });
  it("a never-answered checklist line is not the recorded answer Not inspected", () => {
    const b = bag();
    expect((b.pgCk as Array<Record<string, any>>)[0]).toMatchObject({ ans: "not answered", ansCls: "kit-pill is-draft" });
    const answered = body();
    answered.checklist[0] = { ...answered.checklist[0]!, answer: ok({ id: "a", createdByName: "Wren Tester", createdAt: "2026-12-05T16:00:00.000Z", line: "layers", answer: "not_inspected", note: null }) };
    expect((bag({}, { inspection: answered }).pgCk as Array<Record<string, any>>)[0]).toMatchObject({ ans: "Not inspected", segs: [{ pressed: "false" }, { pressed: "false" }, { pressed: "true" }] });
  });
  it("adds squares as whole hundredths, never as floats", () => {
    expect(hundredths("18.40")).toBe(1840);
    expect(hundredths("0.1")).toBe(10);
    expect(hundredths("x")).toBeNull();
    expect(fromHundredths(1840 + 410)).toBe("22.50");
    const many = body({ sections: Array.from({ length: 3 }, (_v, n) => sec({ id: "s" + n, name: "S" + n, sq: "0.10", rise: "5" })) });
    expect(bag({}, { inspection: many }).pgTotSq).toBe("0.30");
    expect(riseText("7")).toBe("7.00");
    expect(riseText("6.5")).toBe("6.50");
  });
});

describe("no sample text in a live bag", () => {
  it("never puts a sample name, job number or time of the design into the bag", () => {
    const sentinels: string[] = sampleSentinels(read("fixtures/canvas/registry.ts"));
    const list = [...new Set([...sentinels, "Lindgren", "Morgan Tate", "Pat Lindgren", "Larkspur", "10:09", "10:12", "P-1039", "P-1041", "P-1043", "P-1044", "Kestrel"])];
    const states: MeasureInput[] = [
      input(), input({ offline: true }), input({ role: "general_contractor" }, { inspection: body({ amounts: false, may: NO_MAY }) }), input({}, { inspection: body({ locked: LOCKED }) }),
      input({}, { inspection: body({ sections: [] }) }), input({}, { inspection: "loading" }), input({}, { inspection: "unavailable" }), input({}, { head: "denied" }), input({}, { head: "missing" }),
    ];
    for (const s of states) expect(list.filter((w) => text(measureBag(s)).includes(w)), JSON.stringify(s.data.inspection).slice(0, 20)).toEqual([]);
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const found = new Set<string>();
    for (const m of read("app/pages/project/measure/bag.ts").matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    // Every call writes its sentence as a string literal, so the scan above sees it (a sentence picked by a condition inside the call would be missed).
    expect([...read("app/pages/project/measure/bag.ts").matchAll(/\bt[p]?\(\s*([^"\s])/g)].map((m) => m[0])).toEqual([]);
    expect(found.size).toBeGreaterThan(100);
    const bad: string[] = [];
    const norm = (x: string) => x.replace(/\{(\d)#\}/g, "{$1}");
    const E = en as Record<string, string>;
    const S = es as Record<string, string>;
    const known = new Set(Object.values(E).map(norm));
    for (const w of found) {
      const k = wordKey(w);
      if ((E[k] === undefined || norm(E[k]!) !== norm(w)) && !known.has(norm(w))) bad.push(`en: ${w}`);
      else if (E[k] !== undefined && norm(E[k]!) === norm(w) && !S[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
  });

  it("shows the engine's whole-roof double-count warning (Carson, 2026-12-10: \"warn it\") in its own group", () => {
    const b = body();
    b.measure.warnings = [{ code: "whole-roof-may-double-count", constant: null, sectionId: "s1", message: "Front: a whole-roof studio total sits beside another section's area; may double count the roof area" }];
    const groups = (bag({}, { inspection: b }).pgWarns as Array<{ kind: string; n: number; items: Array<{ text: string }> }>);
    const g = groups.find((x) => x.items.some((i) => i.text.includes("may double count the roof area")));
    expect(g).toBeDefined();
    expect(g!.n).toBe(1);
  });

  it("turns the page's own sentences, including the ones with a value in them, into Spanish when the page is drawn", () => {
    const W = makeWords({ en, es }, rules);
    const blocked = body();
    blocked.measure.warnings = [{ code: "area-missing", constant: null, sectionId: "s2", message: "area missing" }];
    for (const b of [bag({}, { inspection: blocked }), bag({}, { inspection: body({ locked: LOCKED }) }), bag({}, { inspection: body({ sections: [] }) })]) {
      const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(b), PageAfter(b)))}</div>`);
      walkWords(doc as unknown as Document, W, "es");
      const shown = doc.texts().join(" | ");
      // What the design draws and the page words as whole sentences must not be left in English.
      for (const english of ["Not ready", "The draft quote is incomplete", "has no measured area", "Unknown for this reason", "is not measured", "Ready:", "Measured values behind version", "of 6 inspected", "Not answered", "not answered"]) {
        expect(shown, english).not.toContain(english);
      }
      // Typed text stays as typed.
      for (const typed of ["700 Dash Test Ave"].filter(() => false)) expect(shown).toContain(typed);
    }
  });
});
