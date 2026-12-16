import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { measureBag, NO_ACTIONS, NO_UI, type AnswerRec, type ChainV, type ChecklistV, type InspectionBody, type MaterialV, type MayV, type SectionV, type StructureV, type WarningV } from "../../app/pages/project/measure/bag";
import type { JobHead } from "../../app/pages/project/overview/data";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A30 T2: the Measure bag, fed an inspection response equal to the design's sample jobs, gives the same page keys as the design's own logic
// (the sample board's app/sample/measure-design.ts, once app/ui/legacy/Project-Measure.logic.ts) for the Owner, Gabe (Sales on his own job), Eli (Sales, not his job) and Jaran (General contractor). The sample
// render stays on the design logic; this test is what keeps the production page bag and the design from drifting.
//
// What the live data cannot say (the design reads it from its own registry, or computes money the client must not) is listed in DIFFERENCES with the
// reason. Every key the page reads is accounted for (the last test): compared (SAME, or in its own assertion), listed in DIFFERENCES, a sheet key (the
// sheets are closed in T2), a function, or a shell or frame key.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Project-Measure.tsx");
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

type Who = "owner" | "sales-gabe" | "sales-eli" | "gc";
async function design(who: Who, job: string, panelState = "ready") {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Project-Measure.tsx"]!();
  const L = await rewrittenLogic("Project-Measure", logics);
  const host = new DcHost({ file: "Project-Measure", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: who, panelState }) });
  host.logic.state = { ...host.logic.state, kitJob: job };
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

// ---- the sample jobs as the API answers them (synthetic: the design's numbers, the server's shapes)
const ok = <T>(value: T) => ({ known: true as const, value });
const no = (reason: string) => ({ known: false as const, reason });
const JOB = "11111111-1111-1111-1111-111111111111";
const head = (jobNumber: string): JobHead => ({ id: JOB, jobNumber, status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "1 Test St", unit: null, city: "Sioux Falls" });
const NONE: ChainV = { current: no("not measured"), headId: null, versions: 0 };
const meas = (kind: string, by: string, at: string, label: "measured" | "entered" = "measured"): ChainV => ({
  current: ok({ id: "m-" + kind + at, kind, value: "1", display: "1", method: "tape", label, source: "s", includesWaste: false, retracted: false, measuredAt: at, recordedByName: by, recordedAt: at }), headId: "h", versions: 1,
});
interface SecOpts { id: string; name: string; structureId: string; rise?: string; sq?: string; sqft?: string; layers?: number; draft?: string; by?: string; at?: string; foot?: boolean }
const NO_PITCH = { exact: null, low: null, high: null, highInclusive: null };
function sec(o: SecOpts): SectionV {
  const measured = o.sq !== undefined;
  return {
    id: o.id, structureId: o.structureId, name: o.name, pitchText: o.rise ? { exact: o.rise, low: null, high: null, highInclusive: null } : NO_PITCH, pitchLabel: o.rise ? "measured" : null,
    stories: null, layers: o.layers ?? null, system: null, excluded: false, exclusionReason: null,
    roofArea: measured ? meas("roof_area", o.by ?? "Gabe", o.at ?? "2026-11-06T18:00:00.000Z") : NONE, planArea: NONE,
    draft: o.draft ? { value: o.draft, label: "draft", source: "aerial", producedAt: "2026-11-01T00:00:00.000Z" } : null,
    scope: { kind: "in-scope" },
    area: { squares: measured ? ok(o.sq!) : no("area not measured"), method: measured ? "sloped_area_on_roof" : null, exactSqFt: measured ? o.sqft! : null },
    slopeFactor: no("two-mode not run"),
    twoMode: o.foot ? { fromFootprint: ok("1832.00"), difference: ok("8.00"), differencePercent: ok("0.43"), agrees: no("QTY-6 unset") } : null,
    draftBeside: { draft: o.draft ?? null, measured: measured ? ok(o.sq!) : no("area not measured"), difference: o.draft && measured ? ok("0.00") : no(o.draft ? "area not measured" : "no draft yet") },
  };
}
const struct = (id: string, name: string, kind: string, sections: SectionV[]): StructureV => ({ id, name, kind, edges: {}, counts: {}, sections });
const line = (s: SectionV, cash: string | null): { id: string; structureId: string; name: string; scope: { kind: string }; area: unknown; draftBeside: unknown; customerPrice: { cash: ReturnType<typeof ok<string>> | ReturnType<typeof no>; insurance: ReturnType<typeof no> } } => ({
  id: s.id, structureId: s.structureId, name: s.name, scope: s.scope, area: null, draftBeside: null,
  customerPrice: { cash: cash === null ? no("not priced") : ok(cash), insurance: no("not priced") },
});
const warn = (code: string, sectionId: string | undefined, message: string, constant: string | null = null): WarningV => ({ code, constant, ...(sectionId ? { sectionId } : {}), message });
const rec = (o: Partial<AnswerRec> & { answer: string; at: string }): AnswerRec => ({ id: "a" + o.at, createdByName: "Gabe", createdAt: o.at, line: "x", note: null, ...o });
const photo = (n: number) => Array.from({ length: n }, (_, k) => ({ linkId: "l" + k, photoId: "p" + k, stage: "before_work", state: "uploaded" }));
function check(label: string, ...history: AnswerRec[]): ChecklistV {
  return { line: label.toLowerCase(), label, answer: history.length ? ok(history.at(-1)!) : no("not answered"), history, photos: [] };
}
const MATERIALS: Array<[string, string, MaterialV["basis"], string | null]> = [
  ["shingles", "Architectural shingle", "area", "$38.90"], ["starter", "Starter strip", "linear", "$46.00"], ["hip_ridge", "Hip and ridge cap", "linear", "$62.50"],
  ["underlayment", "Synthetic underlayment", "area", "$89.00"], ["ice_water", "Ice and water barrier", "linear", "$74.00"], ["drip_edge", "Drip edge", "linear", "$8.40"],
  ["vents", "Roof vent (box)", "count", null], ["fasteners", "Coil nails", "area", null], ["pipe_boots", "Pipe boot", "count", null],
];
const materials = (priced: boolean): MaterialV[] =>
  MATERIALS.map(([key, label, basis, price]) => ({
    key, label, basis, quantity: no("coverage not entered; waste factor unset (QTY-3)"),
    ...(priced ? { price: price ? { state: "freshness-unknown" as const, unitPrice: price } : { state: "missing" as const }, extended: no("quantity unknown") } : {}),
  }));

const ALL: MayV = { editMeasure: true, recordInspection: true, linkPhoto: true, reportHidden: true, setWaste: true };
const NONE_MAY: MayV = { editMeasure: false, recordInspection: false, linkPhoto: false, reportHidden: false, setWaste: false };
interface Who2 { who: Who; role: "owner_admin" | "estimator" | "general_contractor"; may: MayV; amounts: boolean; supplier: boolean; floor: boolean }
const ROLES: Who2[] = [
  { who: "owner", role: "owner_admin", may: ALL, amounts: true, supplier: true, floor: true },
  { who: "sales-gabe", role: "estimator", may: { ...ALL, reportHidden: false, setWaste: false }, amounts: true, supplier: false, floor: false },
  { who: "sales-eli", role: "estimator", may: NONE_MAY, amounts: false, supplier: false, floor: false },
  { who: "gc", role: "general_contractor", may: NONE_MAY, amounts: false, supplier: true, floor: false },
];

/** P-1041 as the design draws it (Front 7/12 measured, Back 6/12 measured, the garage only a draft), P-1043 (two measured, ready) and P-1044 (first use). */
function inspection(job: string, r: Who2): InspectionBody {
  let structures: StructureV[];
  let prices: Array<string | null> = [];
  const measureWarns: WarningV[] = [];
  const takeWarns: WarningV[] = [];
  let checklist: ChecklistV[];
  let findings: InspectionBody["findings"] = [];
  if (job === "P-1041") {
    const front = sec({ id: "front", name: "Front", structureId: "house", rise: "7", sq: "18.40", sqft: "1840", layers: 1, foot: true });
    const back = sec({ id: "back", name: "Back", structureId: "house", rise: "6", sq: "4.10", sqft: "410", layers: 1 });
    const garage = sec({ id: "garage", name: "Detached garage", structureId: "garage", draft: "2.50" });
    structures = [struct("house", "House", "house", [front, back]), struct("garage", "Detached garage", "detached_garage", [garage])];
    prices = [null, "$1,517.00", null];
    measureWarns.push(warn("area-missing", "garage", "area missing"));
    takeWarns.push(warn("addon-unset", "front", "pitch add-on unset", "PRC-3"));
    if (r.floor) takeWarns.push(warn("floor-not-checked", undefined, "margin floor unset", "PRC-7"));
    checklist = [
      check("Layers", rec({ answer: "ok", at: "2026-11-09T16:00:00.000Z", note: "one layer" })),
      check("Decking", rec({ answer: "ok", at: "2026-11-09T16:00:00.000Z" }), rec({ answer: "issue", at: "2026-11-09T16:40:00.000Z", note: "soft near the north chimney, about 2 sheets" })),
      check("Ventilation", rec({ answer: "ok", at: "2026-11-09T16:00:00.000Z" })),
      check("Flashing", rec({ answer: "issue", at: "2026-11-09T16:00:00.000Z", note: "chimney step flashing lifted" })),
      check("Gutters", rec({ answer: "ok", at: "2026-11-09T16:00:00.000Z" })),
      check("Access", rec({ answer: "not_inspected", at: "2026-11-09T16:00:00.000Z", note: "garage not walked" })),
    ];
    const withPhotos = [0, 1, 1, 1, 0, 1];
    checklist.forEach((c, n) => (c.photos = photo(withPhotos[n]!)));
    findings = [{ current: { id: "f0", createdByName: "Gabe", createdAt: "2026-11-09T16:00:00.000Z", kind: "pre_existing_damage", note: "Decking soft near the north chimney, about 2 sheets", retracted: false }, history: [], photos: photo(1) }];
  } else if (job === "P-1043") {
    const front = sec({ id: "front", name: "Front", structureId: "house", rise: "5", sq: "11.20", sqft: "1120", by: "Eli", at: "2026-11-10T18:00:00.000Z" });
    const back = sec({ id: "back", name: "Back", structureId: "house", rise: "5", sq: "11.20", sqft: "1120", by: "Eli", at: "2026-11-10T18:00:00.000Z" });
    structures = [struct("house", "House", "house", [front, back]), struct("garage", "Garage", "detached_garage", [])];
    prices = ["$4,144.00", "$4,144.00"];
    if (r.floor) takeWarns.push(warn("floor-not-checked", undefined, "margin floor unset", "PRC-7"));
    checklist = ["Layers", "Decking", "Ventilation", "Flashing", "Gutters", "Access"].map((n) => check(n, rec({ answer: "ok", at: "2026-11-10T15:00:00.000Z" })));
    [0, 0, 1, 0, 1, 1].forEach((n, k) => (checklist[k]!.photos = photo(n)));
  } else {
    structures = [struct("house", "House", "house", [])];
    checklist = ["Layers", "Decking", "Ventilation", "Flashing", "Gutters", "Access"].map((n) => check(n));
  }
  const secs = structures.flatMap((s) => s.sections);
  const total = job === "P-1043" ? { customerPrice: { cash: ok("$8,288.00"), insurance: no("not priced") } } : { customerPrice: { cash: no("a section is unknown"), insurance: no("a section is unknown") } };
  return {
    measure: { structures, warnings: measureWarns },
    checklist, findings,
    hiddenCondition: { current: no("none reported"), history: [] },
    waste: { current: no("unknown: no waste entered for this job"), history: [] },
    takeoff: {
      complete: false, warnings: takeWarns, materials: materials(r.supplier),
      lines: secs.map((s, n) => (r.amounts ? line(s, prices[n] ?? null) : { id: s.id, structureId: s.structureId, name: s.name, scope: s.scope, area: null, draftBeside: null })),
      ...(r.amounts ? { total } : {}),
      ...(r.supplier ? { materialsTotal: no("a line is unknown") } : {}),
    },
    locked: null,
    may: r.may,
  };
}
/** P-1039: the accepted version's pinned measurements (the design's locked snapshot). */
function lockedInspection(r: Who2): InspectionBody {
  const base = inspection("P-1044", r);
  return {
    ...base,
    locked: {
      versionNumber: 3, acceptedAt: "2026-11-12T18:00:00.000Z",
      sections: [
        { id: "s1", structureId: "h", name: "Main house", pitch: ok("6"), squares: ok("14.60"), ...(r.amounts ? { customerPrice: { cash: ok("$5,402.00"), insurance: ok("$5,900.00") } } : {}) },
        { id: "s2", structureId: "h", name: "Garage", pitch: ok("4"), squares: ok("8.20"), ...(r.amounts ? { customerPrice: { cash: ok("$3,034.00"), insurance: ok("$3,300.00") } } : {}) },
      ],
      ...(r.amounts ? { total: { customerPrice: ok("$8,436.00") } } : {}),
    },
    may: { ...r.may, editMeasure: false, recordInspection: false },
  };
}

/** Sales read and write the jobs they sold: Gabe's P-1041 and Eli's P-1043 (the design's `own`); the Owner and the General contractor do not change by job. */
const forJob = (job: string, r: Who2): Who2 => {
  const mine = (r.who === "sales-gabe" && (job === "P-1041" || job === "P-1039")) || (r.who === "sales-eli" && (job === "P-1043" || job === "P-1044"));
  return r.role === "estimator" ? { ...r, may: mine ? { ...ALL, reportHidden: false, setWaste: false } : NONE_MAY, amounts: mine } : r;
};
const bagFor = (job: string, r: Who2, body: InspectionBody, over: { offline?: boolean } = {}): Bag =>
  measureBag({
    jobId: JOB, role: r.role, timeZone: "America/Chicago", data: { head: head(job), inspection: body, levels: null, canListPhotos: true }, now: new Date("2026-11-14T16:12:00Z"), offline: over.offline ?? false,
    asOf: new Date("2026-11-14T16:12:00Z"), ui: NO_UI, act: NO_ACTIONS,
  });

/** The page keys compared as they are (scalars). */
const SAME = [
  "pgLock", "pgLiveCards", "pgEditOn", "pgOwner", "pgNotGc", "pgGc", "pgOffline", "pgOnline", "pgGridCls",
  "pgColDraft", "pgColDiff", "pgCols", "pgColPrice", "pgColAct", "pgTotSq", "pgTotSub", "pgTotPrice", "pgFindCls", "pgWarnN", "pgWarnNone", "pgWarnList", "pgWarnHas", "pgWarnX", "pgWarnTogT",
  "pgReadyOn", "pgReadyCls", "pgReady", "pgNotReady", "pgPnReady", "pgPnFirst", "pgPnFirstT", "pgPnFirstS", "pgPnFirstAdd", "pgSecBtns", "pgSecAddOn",
  "pgCkDone", "pgCanAnswer", "pgCanCam", "pgReadAnswer", "pgCkOff", "pgEdgesOn", "pgEdgeMeta", "pgWasteNone", "pgWasteOn", "pgWasteT", "pgEmptyOn", "pgTwJudge", "pgWasteBtnT", "pgTkCost", "pgTkTotal",
  "pgTwOn", "pgTwNone", "pgTwTol", "pgTwJ", "pgTwSec", "pgOutN", "pgFindNone", "pgAsOf", "pgPnLoad", "pgPnUnav", "pgMsgOn", "pgOffLine", "pgSaveOff",
] as const;

/** What the design says and the live data cannot, key by key, with the reason. */
const DIFFERENCES: Record<string, string> = {
  pgWasteBtn: "held: the button opens P-72, the waste sheet, which lives in the shell template and belongs to A35; the design draws it for the Owner, live draws it for no one (listed in the brief).",
  pgTotDraft: "the API carries a draft area per section only; the design adds a structure-level draft (the house's 21.90) that no response holds.",
  pgTkState: "the server leaves out a material's price state for a reader of no supplier prices (Sales); the design draws the state without the price.",
  pgTkKnown: "a 'known so far' total is a client-made sum of money; the bag never adds money.",
  pgTkKnownT: "same: the 'Known so far, not a price' text is a sum of money.",
  pgTotKnown: "same: the 'Known so far' price sum.",
  pgTotKnownT: "same.",
  pgTkMeta: "the design's text names sample facts (a capture date, which lines have no coverage); live says only what is true of every job.",
  pgAsOfText: "the design's 'As of 10:12 am' is a sample time; live is the moment the data was read.",
  pgStaleText: "the design names a sample person and time; live is empty until a stale edit is answered (T4).",
  pgExportOn: "the inspection document link has no live page yet (held, open item).",
  pgExportHref: "same.",
  pgCkPhotos: "the design counts every photo of the job (sample); live counts the photos linked to the checklist and findings.",
  pgCkPhOn: "same (photos linked here, not the job's photo count).",
  pgCkPhNone: "same.",
  pgTotSq: "first use only: the design reads 0.00 for no sections; live reads unknown (no section is not zero squares). Equal on every job with a measured section.",
  pgEmptyNote: "the design's first-use note is a sample sentence.",
  pgPnRetry: "a function of the page.",
  pgTwA: "the design shows squares; live shows the sq ft the server computed (no client conversion).",
  pgTwB: "same.",
  pgTwBsub: "same (sample footprint figures).",
  pgTwAw: "bar widths from sq ft versus squares of the same pair: equal in ratio, not asserted.",
  pgTwBw: "same.",
  pgTwD: "the design's difference is in squares; live's is in sq ft as the server gave it.",
  pgLockPrice: "the design's '$X at $Y per square' needs the rate and a client multiplication; live is the server's total price alone.",
  pgLockPhT: "the job's photo count is not in the response (held).",
  pgLockPhOn: "same.",
  pgLockCoHref: "the live link is the Production tab's address.",
  pgLockQHref: "the live link is the Quote tab's address.",
  pgCk: "each checklist line's aria text reads \"The answer for Layers\" (a fixed sentence with a value) where the design reads \"Layers answer\"; every other field of the line is compared.",
  pgFind: "names the section as typed (section Detached garage) where the design says \"the detached garage\" or \"the front section\"; asLive() maps the design's sentence to it.",
  pgReadyT: "same.",
  pgQuoteHref: "the design's link is a design file address; live is the Quote tab's address.",
  pgWasteChip: "only `.go` is read by the page (the chip's own text is kitChips.QTY3, compared above).",
  pgHcCan: "the design gives Record a hidden condition and Add photo to the assigned General contractor only; live follows may.reportHidden and may.linkPhoto together (Owner or Admin too).",
  pgTk: "netT, wT, qT and unit: the design computes quantities from sample coverage and waste; live reads the server's quantity (unknown until coverage and waste are entered) and the product unit is not in the response. Compared: line, drv and the price columns.",
  pgRows: "compared: name, struct, pitch, sub-words, sls, label, areas, draft, diff, price, chip and edit rights. Differs: the structure rows (a structure-level draft is not in the response), photo buttons (photos of a section are not in the response) and the How measured note.",
  pgEdgeCards: "live has one card per kind and structure (hips and ridges apart, a card set per structure); the design has six for the job. Compared: every card unknown and not entered when nothing is entered.",
  pgCkBy: "the design's text is the inspection's sample date and person; live words the newest recorded answer.",
  pgP: "the design's job id is its sample job number; live is the job's own number (compared on its own below).",
};

/** The design's sentence about the first cause names the section as "the detached garage" or "the front section"; live names it as typed ("section Detached garage"), so a Spanish sentence can be made around it. */
const asLive = (sentence: string) => sentence.replace("the detached garage", "section Detached garage").replace(/the (\w+) section/, (_m, n: string) => "section " + n.charAt(0).toUpperCase() + n.slice(1));
const rowBy = (b: Bag) => (b.pgRows as Bag[]).filter((r) => r.isSec);
const pick = (o: Bag, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));

describe("the Measure bag equals the design logic's on the sample jobs (A30 T2)", () => {
  for (const r0 of ROLES) {
    for (const job of ["P-1041", "P-1043"]) {
      it(`${job}, ${r0.who}: the page's keys, rows, checklist, findings, warnings and takeoff`, async () => {
        const want = await design(r0.who, job);
        const r = forJob(job, r0);
        const got = bagFor(job, r, inspection(job, r));
        // (The design leaves a key it does not draw undefined, such as the two-way keys when there is no two-way pair.)
        for (const k of SAME) if (want[k] !== undefined && !(k === "pgTotPrice" && !r.amounts)) expect(got[k], `${job} ${r.who} ${k}`).toBe(want[k]);
        expect(got.pgP).toBe(job);
        expect(got.pgFind, "pgFind").toBe(asLive(want.pgFind));
        expect(got.pgReadyT, "pgReadyT").toBe(asLive(want.pgReadyT));

        // The sections: each row as the page draws it. (The design's structure rows carry a structure-level draft the API does not hold.)
        const w = rowBy(want);
        const g = rowBy(got);
        const cols = ["key", "name", "struct", "pitch", "pitchSub", "sls", "lab", "labCls", "sqOn", "sqT", "sqNone", "draftOn", "draftT", "draftNone", "outOn", "canEdit", "noEdit", "isSec"];
        expect(g.map((x) => pick(x, cols))).toEqual(w.map((x) => ({ ...pick(x, cols), key: x.key })).map((x, n) => ({ ...x, key: g[n]!.key })));
        expect(g.map((x) => x.how.split(", ").slice(1).join(", "))).toEqual(w.map((x) => x.how.split(", ").slice(1).join(", ")));
        // The price cell and the chip: only for a reader of the job's amounts. Front's design text ("$6,808.00 base +") is a client sum; live says unknown.
        if (r.amounts) {
          g.forEach((x, n) => {
            if (w[n]!.priceT.includes("base")) expect(x.priceT).toBe("unknown");
            else expect(x.priceT).toBe(w[n]!.priceT);
            expect(x.chip).toBe(w[n]!.chip);
          });
        } else expect(g.every((x) => x.priceT === "" || x.priceT === "unknown · not measured")).toBe(true);
        expect(g.map((x) => x.diff)).toEqual(w.map((x) => (x.diff === "on the house row" ? "no draft to compare" : x.diff)));
        // The Diff column (draft against measured squares) is the Owner's and the General contractor's, not Sales': the design's own rule, and the column count with it.
        expect(got.pgColDiff).toBe(r.role === "owner_admin" || r.role === "general_contractor");
        expect(got.pgCols).toBe(want.pgCols);
        // The setting chips the page draws: the same label, class and aria text.
        for (const id of ["QTY3", "QTY6", "PRC3"]) expect(pick(got.kitChips[id], ["label", "cls", "aria"]), `${r.who} ${id}`).toEqual(pick(want.kitChips[id], ["label", "cls", "aria"]));
        expect((got.pgRows as Bag[]).filter((x) => x.isStruct || x.isStructD).map((x) => x.name)).toEqual((want.pgRows as Bag[]).filter((x) => x.isStruct || x.isStructD).map((x) => x.name));

        // The checklist: each line's answer, note, pills, pressed buttons, history and photo count.
        const ck = ["name", "ans", "ansCls", "note", "noteCls", "histOn", "phT", "phOn"];
        expect((got.pgCk as Bag[]).map((x) => ({ ...pick(x, ck), segs: x.segs.map((s: Bag) => [s.label, s.pressed, s.off]), hist: x.hist.map((h: Bag) => h.was ?? null) }))).toEqual(
          (want.pgCk as Bag[]).map((x) => ({ ...pick(x, ck), segs: x.segs.map((s: Bag) => [s.label, s.pressed, s.off]), hist: x.hist.map((h: Bag) => (h.was ?? (h.text ? "ok" : null))) })).map((x, n) => ({ ...x, hist: x.hist.map((h: string | null) => (h === "ok" ? "OK" : h)) })),
        );
        expect((got.pgFinds as Bag[]).map((x) => pick(x, ["kind", "note", "by", "phT", "phOn", "phNone"]))).toEqual((want.pgFinds as Bag[]).map((x) => pick(x, ["kind", "note", "by", "phT", "phOn", "phNone"])));

        // The warnings, in the design's groups and order.
        expect((got.pgWarns as Bag[]).map((x) => [x.kind, x.n, x.items.map((i: Bag) => [i.text, i.pop, i.aria])])).toEqual((want.pgWarns as Bag[]).map((x) => [x.kind, x.n, x.items.map((i: Bag) => [i.text, i.pop, i.aria.replace("Fix: ", "Fix this warning: ")])]));

        // The takeoff: the line, what drives it, its quantity words (unknown), and for a supplier-price reader the price state, unit price and extended.
        expect((got.pgTk as Bag[]).map((x) => x.line)).toEqual((want.pgTk as Bag[]).map((x) => x.line));
        expect((got.pgTk as Bag[]).map((x) => x.drv)).toEqual((want.pgTk as Bag[]).map((x) => x.drv));
        expect((got.pgTk as Bag[]).every((x) => x.qT === "unknown" && x.ext === "unknown")).toBe(true);
        if (r.supplier) expect((got.pgTk as Bag[]).map((x) => pick(x, ["ps", "pc", "up"]))).toEqual((want.pgTk as Bag[]).map((x) => pick(x, ["ps", "pc", "up"])));

        // The edges: nothing is entered on these jobs, so every card reads unknown (live has one card per kind: hips and ridges are separate).
        expect((got.pgEdgeCards as Bag[]).every((c) => c.v === "unknown" && c.has === false && c.lab === "not entered" && c.cls === "kit-lab")).toBe(true);
        expect((want.pgEdgeCards as Bag[]).every((c) => c.v === "unknown" && c.lab === "not entered")).toBe(true);
        expect((got.pgEdgeCards as Bag[]).slice(0, 7).map((c) => c.name.replace(/^.* · /, ""))).toEqual(["Eaves", "Rakes", "Hips", "Ridges", "Valleys", "Vents", "Pipe boots"]);
      }, 30_000);
    }
  }

  it("first use: the design's panel (P-1044 and the first-use panel state) and the bag's agree, and no zero is shown", async () => {
    for (const r0 of ROLES) {
      const r = forJob("P-1044", r0);
      const want = await design(r.who, "P-1044");
      const got = bagFor("P-1044", r, inspection("P-1044", r));
      for (const k of ["pgPnFirst", "pgPnReady", "pgPnFirstT", "pgPnFirstS", "pgPnFirstAdd", "pgSecBtns", "pgSecAddOn", "pgReady", "pgNotReady", "pgCkDone", "pgFindNone", "pgTotPrice"]) {
        expect(got[k], `${r.who} ${k}`).toBe(want[k]);
      }
      expect(got.pgFind).toBe(want.pgFind);
      expect(got.pgReadyT).toBe(want.pgReadyT);
      expect(got.pgTotSq).toBe("unknown");
      expect(want.pgTotSq).toBe("0.00"); // pgTotSq in DIFFERENCES
      expect((got.pgCk as Bag[]).map((x) => [x.ans, x.ansCls])).toEqual((want.pgCk as Bag[]).map((x) => ["not answered", x.ansCls]));
      expect((got.pgCk as Bag[]).every((x) => x.segs.every((s: Bag) => s.pressed === "false"))).toBe(true);
    }
    const panel = await design("owner", "P-1041", "first use");
    expect(panel.pgPnFirst).toBe(true);
  }, 30_000);

  it("locked: the lock card, the pinned rows and the change-order copy equal the design's (P-1039), by role", async () => {
    for (const r0 of ROLES) {
      const r = forJob("P-1039", r0);
      const want = await design(r.who, "P-1039");
      const got = bagFor("P-1039", r, lockedInspection(r));
      for (const k of ["pgLock", "pgLiveCards", "pgEditOn", "pgOwner", "pgGc", "pgNotGc", "pgLockFind", "pgLockLine", "pgLockTotal", "pgLockMoney", "pgLockQT", "pgHcNone", "pgHcOn"]) {
        expect(got[k], `${r.who} ${k}`).toBe(want[k]);
      }
      expect(got.pgLockLine).toBe("Measured values behind version 3 are locked. A change goes through a change order.");
      // `how` is the Sample 4 re-pin hole: the design says "on the roof" for every row, live the row's own method word.
      if (r.amounts) expect((got.pgLockRows as Bag[]).map((x) => pick(x, ["name", "pitch", "sq", "price"]))).toEqual((want.pgLockRows as Bag[]).map((x) => pick(x, ["name", "pitch", "sq", "price"])));
      else expect((got.pgLockRows as Bag[]).map((x) => pick(x, ["name", "pitch", "sq"]))).toEqual((want.pgLockRows as Bag[]).map((x) => pick(x, ["name", "pitch", "sq"])));
      expect(got.pgLockPrice).toBe(r.amounts ? "$8,436.00" : "");
      // The design's Make a change order button is not shown to the General contractor, and Eli's job is not his: the live bag follows the role alone.
      expect(got.pgLockCo).toBe(!(r.role === "general_contractor"));
      expect(got.pgLockCo).toBe(want.pgLockCo);
    }
  }, 30_000);

  it("accounts for every key the page reads: compared, listed as a difference, a closed sheet's key, a function, or a shell or frame key", async () => {
    const src = readFileSync(new URL("../../app/ui/generated/_pages/Project-Measure.tsx", import.meta.url), "utf8");
    const KEYS = [...new Set([...src.slice(src.indexOf("export function PageBody(")).matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
    // Compared in their own assertions above (rows, checklist, findings, warnings, takeoff, edges, chips, the lock card).
    const OWN = ["pgRows", "pgCk", "pgFinds", "pgWarns", "pgTk", "pgEdgeCards", "pgLockRows", "kitChips", "pgLockFind", "pgLockLine", "pgLockTotal", "pgLockMoney", "pgLockQT", "pgLockCo", "pgHcNone", "pgHcOn", "pgReady", "pgNotReady", "pgPnFirstAdd", "pgTotPrice", "pgTotSq", "pgCkDone", "pgFindNone"];
    // The sheets (Section, Correct, Retract, Add a structure, Edges and counts, Finding, Note, Hidden condition): closed in T2, every key exists and is quiet (a30-measure-bag.test.ts);
    // T3 and T4 open them, and the parity of the sheets' own values is theirs.
    const SHEET = ["pgF", "pgIn", "pgBadA", "pgErr", "pgSec", "pgCor", "pgRm", "pgStrKinds", "pgEdgeHows", "pgEdgeRows", "pgFindKinds", "pgHcWhats", "pgHcWheres", "pgHcOther", "pgHcWas", "pgHcPhT", "pgHcWhat", "pgHcText", "pgHcBy", "pgLabel", "pgMsg", "pgOffLine", "pgStaleReload", "pgSaveOff", "pgStaleText"];
    const bag = bagFor("P-1041", ROLES[0]!, inspection("P-1041", ROLES[0]!));
    const unaccounted = KEYS.filter((k) => !SAME.includes(k as never) && !OWN.includes(k) && !SHEET.includes(k) && !(k in DIFFERENCES) && typeof bag[k] !== "function" && !/^(kit|sh)/.test(k));
    expect(unaccounted).toEqual([]);
    for (const k of KEYS) expect(k in bag, k).toBe(true);
    for (const k of Object.keys(DIFFERENCES)) expect(k in bag, k).toBe(true);
    // A key listed as a difference and also compared as the same would be a contradiction.
    expect(Object.keys(DIFFERENCES).filter((k) => (SAME as readonly string[]).includes(k) && k !== "pgTotSq")).toEqual([]);
  });
});
