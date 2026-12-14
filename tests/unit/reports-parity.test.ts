import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { REVIEW_FIGURE_LABELS, REVIEW_FIGURES } from "@rooftec/domain";

import { NO_SHEET, reportsValues, type Maybe, type ReportsInput } from "../../app/pages/reports/values";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import { rewrittenLogic } from "./rewritten-logic";
import type { Bag } from "../../app/ui/runtime";

// A48b T1: the Reports values builder gives the same keys, with the same item field names, as the design's own logic (app/sample/reports-design.ts, once app/ui/legacy/Reports.logic.ts; the Owner).
// The sample render stays on the design logic; this test keeps the two from drifting.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Reports.tsx");
// The board's design logic moved to the sample build (logic move, 2026-12-14: app/sample/reports-design.ts); it stands on the shared shell logic.
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

async function design(viewAs: string): Promise<Bag> {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Reports.tsx"]!();
  const L = await rewrittenLogic("Reports", logics);
  const host = new DcHost({ file: "Reports", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs }) });
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const viewer = viewerFrom(record);
const known = (cents: string): Maybe => ({ known: true, cents });
const ready = <T,>(data: T) => ({ state: "ready", data }) as const;
const base: ReportsInput = {
  viewer, level: "full", sec: "dates", today: "2026-12-12",
  paperwork: ready({ rows: [{ kind: "sd_signing", jobId: "j1", jobNumber: "P-1061", label: "SD signing window ends", dueAt: "2026-12-14T20:47:00.000Z", dueDay: "2026-12-14", href: "/projects/j1/agreement" }] }),
  receivables: ready({ jobs: [{ jobId: "j1", jobNumber: "P-1061", receivable: known("300000") }], outstandingTotal: known("300000") }),
  ages: ready({ buckets: [{ key: "0-30", label: "0 to 30 days", count: 1 }, { key: "31-60", label: "31 to 60 days", count: 0 }, { key: "61-90", label: "61 to 90 days", count: 0 }, { key: "91+", label: "91 days or more", count: 0 }] }),
  margin: ready({ jobs: [{ jobId: "j1", jobNumber: "P-1061", contract: known("1000000"), direct: known("380000"), excise: { known: false, cents: null, reason: "x" }, overhead: { known: false, cents: null, reason: "y" }, margin: { known: false, cents: null, reason: "z" } }] }),
  timers: ready({ rows: [{ jobId: "j1", jobNumber: "P-1061", firstContact: { recorded: true, minutes: 12 }, arrivalToApproval: { recorded: true, minutes: 90 } }] }),
  ui: { fig: "first-contact" },
};
const mine = (sec: ReportsInput["sec"]) => reportsValues({ ...base, sec });

const src = readFileSync("app/ui/generated/_pages/Reports.tsx", "utf8");
const reads = (s: string, re: RegExp) => new Set((s.match(re) ?? []).map((m) => m.slice(2)));
/** The field names of an item list: every field any item has. */
const fields = (xs: Bag[]) => [...new Set(xs.flatMap((x) => Object.keys(x)))].sort();

/** The keys the markup reads for the parts this page draws are in the design's bag and in this one; the Canvass section's (door counts, no source) are not drawn live. */
const OFF = new Set(["pgDoors", "pgDoorLine", "pgDoorPer"]);

describe("the Reports values builder matches the design logic's keys (A48b)", () => {
  it("every pg key the board reads is a key the design gives and a key here", async () => {
    const read = reads(src, /\bv\.(pg\w+)/g);
    for (const k of OFF) read.delete(k);
    expect(read.size).toBeGreaterThan(60);
    const want = await design("owner");
    const got = mine("dates");
    expect([...read].filter((k) => !(k in want)), "read but not in the design").toEqual([]);
    expect([...read].filter((k) => !(k in got)), "read but missing here").toEqual([]);
  }, 30_000);

  it("every sh and kit key the page reads that this builder sets is the design's name for it", async () => {
    const want = await design("owner");
    const got = mine("dates");
    for (const k of ["shPageOk", "shPageDenied", "shPermTitle", "shPermText", "shPermLink", "shPermHref", "shp", "shCloseBtn", "shScrim", "kitChips"]) {
      expect(k in want, "design " + k).toBe(true);
      expect(k in got, k).toBe(true);
    }
  }, 30_000);

  it("the item shapes carry the field names the markup reads", async () => {
    const d = await design("owner");
    const m = mine("receivables");
    const s = mine("margin");
    const q = mine("quality");
    expect(fields(m.pgRec)).toEqual(expect.arrayContaining(fields(d.pgRec)));
    // The design draws the two total rows only with Show revenue totals on (its sample has it off): their fields are the ones its logic builds (label and the money or age cells).
    expect(fields(m.pgRecTot)).toEqual(["collected", "contract", "held", "invoiced", "label", "left", "outstanding", "pending"]);
    expect(fields(m.pgAgeTot)).toEqual(["b1", "b2", "b3", "b4", "label"]);
    expect(fields(m.pgRecTot)).toEqual(fields(m.pgRec).filter((k) => k !== "id" && k !== "addr" && k !== "href").concat("label").sort());
    for (const k of [...fields(m.pgRecTot), ...fields(m.pgAgeTot)]) expect(src, k).toContain(`$t?.${k}`);
    expect(fields(s.pgMar)).toEqual(expect.arrayContaining(["addr", "contract", "href", "id", "labor", "laborNote", "mat", "matChip", "matKnown", "matNote"]));
    expect(fields(s.pgMar)).toEqual(fields(d.pgMar));
    expect(fields(q.pgFigGroups[0].rows)).toEqual(fields(d.pgFigGroups[0].rows).filter((k) => k !== "popValue" && k !== "ev"));
    expect(fields(q.pgFigGroups)).toEqual(fields(d.pgFigGroups));
    expect(fields(mine("dates").pgTabs)).toEqual(fields(d.pgTabs));
    const dd = d.pgDates as Bag[];
    const md = mine("dates").pgDates as Bag[];
    for (const k of ["job", "what", "when", "soon", "src", "srcLabel", "isBtn", "isText", "hasChip", "chip", "open"]) {
      expect(dd.some((r) => k in r), "design pgDates." + k).toBe(true);
      expect(md.every((r) => k in r), "pgDates." + k).toBe(true);
    }
    // The how-it-is-counted popup: every field the markup reads of pgFd is there when a figure is open, and the design's own pgFd (none open) has its four.
    const fdRead = [...new Set([...src.matchAll(/v\.pgFd\?\.(\w+)/g)].map((x) => x[1]!))];
    expect(fdRead.filter((k) => !(k in q.pgFd))).toEqual([]);
    expect(Object.keys(d.pgFd).filter((k) => !(k in q.pgFd))).toEqual([]);
  }, 30_000);

  it("the W8 count parts: the item fields the markup reads are the design's own, and every key it reads is given", async () => {
    const d = await design("owner");
    const v = reportsValues({
      ...base, sec: "quality",
      sources: ready({ all: { leads: 3, jobs: 1 }, rows: [{ source: "phone_call", name: "Phone call", leads: 3, jobs: 1 }, { source: "other", name: "Other", leads: 0, jobs: 0 }] }),
      quotes: ready({ all: { name: "All approved quotes", approved: 1, accepted: 1, share: "100%" }, byPerson: [{ name: "Ann", approved: 1, accepted: 1, share: "100%" }], bySource: [{ source: "phone_call", name: "Phone call", approved: 1, accepted: 1, share: "100%" }] }),
      retired: ready({ all: { count: 1 }, rows: [{ reason: "other", name: "Other", count: 1 }] }),
    });
    expect(fields(v.pgSources)).toEqual(fields(d.pgSources));
    expect(fields(v.pgAcc)).toEqual(fields(d.pgAcc));
    expect(fields(v.pgAcc[0].rows)).toEqual(fields(d.pgAcc[0].rows));
    expect(Object.keys(v.pgAccAll).sort()).toEqual(Object.keys(d.pgAccAll).sort());
    expect(fields(v.pgRet)).toEqual(fields(d.pgRet));
    // The markup reads every one of them.
    for (const k of fields(v.pgSources)) expect(src, k).toContain(`$s?.${k}`);
    for (const k of fields(v.pgAcc[0].rows)) expect(src, k).toContain(`$a?.${k}`);
    for (const k of fields(v.pgRet)) expect(src, k).toContain(`$x?.${k}`);
    // The design's own types: numbers there are drawn as text here (I() writes either); the share is the server's words.
    expect(typeof d.pgSourcesN).toBe("number");
    expect(typeof d.pgRetN).toBe("string");
    expect(v.pgSourcesN).toBe("3");
    expect(v.pgRetN).toBe("1");
  }, 30_000);

  it("the pilot records: the item fields the markup reads are the design's own, the review rows keep the design's group, how and pass mark", async () => {
    const d = await design("owner");
    const wipe = { id: "r1", figure: "wipe", result: "passed", checkedOn: "2026-12-09", checkedBy: "Bo", note: null, recordedBy: "Ann", recordedAt: "2026-12-09T20:00:00.000Z" };
    const v = reportsValues({
      ...base, sec: "quality",
      fixes: ready({ count: 1, minutes: 12, lines: [{ id: "f1", jobId: "j1", jobNumber: 1061, document: { kind: "quote", id: "d1", label: "Quote" }, what: "w", minutes: 12, loggedBy: "Ann", loggedAt: "2026-12-10T15:30:00.000Z" }] }),
      baseline: ready({ current: null }),
      reviews: ready({ figures: REVIEW_FIGURES.map((figure) => ({ figure, label: REVIEW_FIGURE_LABELS[figure], current: figure === "wipe" ? wipe : null })), history: [wipe] }),
      sheet: { ...NO_SHEET, jobs: ready([{ id: "j1", label: "P-1061" }]), docs: ready([{ id: "d1", label: "Quote" }]), F: { job: "j1" } },
    });
    expect(fields(v.pgFixRows)).toEqual(fields(d.pgFixRows));
    expect(fields(v.pgFixJobs)).toEqual(fields(d.pgFixJobs));
    // The design's document list is empty until a job is chosen: the fields are the markup's own reads.
    expect(fields(v.pgFixDocs)).toEqual(["id", "label"]);
    for (const k of fields(v.pgFixDocs)) expect(src, k).toContain(`$d?.${k}`);
    expect(fields(v.pgRevFigs)).toEqual(fields(d.pgRevFigs));
    expect(fields(v.pgResults)).toEqual(fields(d.pgResults));
    expect(fields(v.pgBaseFields)).toEqual(fields(d.pgBaseFields));
    for (const k of fields(v.pgFixRows)) expect(src, k).toContain(`$x?.${k}`);
    for (const k of fields(v.pgBaseFields)) expect(src, k).toContain(`$b?.${k}`);
    // The design's own keys for the sheets, all given here (the markup reads them with v.pg…).
    for (const k of ["pgF", "pgIn", "pgErr", "pgBad", "pgMsg", "pgHold", "pgSaveLabel", "pgOffline", "pgFixOpen", "pgBaseOpen", "pgRevOpen", "pgFixSave", "pgBaseSave", "pgRevSave", "pgNoDocs", "pgDocPrompt", "pgBaseLine", "pgBaseLabel"]) {
      expect(k in d, "design " + k).toBe(true);
      expect(k in v, k).toBe(true);
    }
    expect(Object.keys(v.pgIn).sort()).toEqual(Object.keys(d.pgIn).sort());
    // The review rows: the design's group, how and pass mark (its figure names are the server's labels here), and every field a row of the design has.
    const figs = new Map<string, Bag>(d.pgFigGroups.flatMap((g: Bag) => g.rows as Bag[]).map((r: Bag) => [r.id as string, r]));
    const group = v.pgFigGroups.find((g: Bag) => g.name === "Review results");
    expect(group.rows.map((r: Bag) => r.id)).toEqual([...REVIEW_FIGURES]);
    for (const r of group.rows as Bag[]) {
      const f = figs.get(r.id)!;
      expect([r.group, r.how, r.pass], r.id).toEqual([f.group, f.how, f.pass]);
      expect(fields([r])).toEqual(fields([f]).filter((k) => k !== "popValue" && k !== "ev"));
    }
  }, 30_000);

  it("the design's words kept: the section names, the figure names and the permission line", async () => {
    const d = await design("owner");
    const m = mine("dates");
    expect(m.pgTabs.map((t: Bag) => t.label)).toEqual(d.pgTabs.map((t: Bag) => t.label).filter((l: string) => l !== "Canvass"));
    expect(m.pgTabs.map((t: Bag) => t.href)).toEqual(d.pgTabs.map((t: Bag) => t.href).filter((h: string) => h !== "#canvass"));
    const figs = new Map<string, Bag>(d.pgFigGroups.flatMap((g: Bag) => g.rows as Bag[]).map((r: Bag) => [r.id as string, r]));
    for (const g of mine("quality").pgFigGroups) {
      for (const r of g.rows as Bag[]) {
        const f = figs.get(r.id)!;
        // The design's pass mark for draft-measured counts its sample's five roofs, and its how-lines for sections-pdf and draft-measured name the sample's rows or its squares: live words differ.
        expect([r.group, r.figure, r.id === "draft-measured" ? "" : r.pass], r.id).toEqual([f.group, f.figure, r.id === "draft-measured" ? "" : f.pass]);
        expect(r.how === f.how || ["first-contact", "sections-pdf", "draft-measured"].includes(r.id), r.id + " how").toBe(true);
      }
    }
    const denied = reportsValues({ ...base, level: "none" });
    expect(denied.shPermTitle).toBe("Reports are for the Owner.");
  }, 30_000);
});
