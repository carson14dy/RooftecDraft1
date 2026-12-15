// A47 ticket P: the Index values builder (app/pages/index/values.ts) from synthetic server answers: every key the generated board reads, the role views
// (Owner, Project manager, Sales, General contractor), "restorable until" from the server's date, rows the role cannot open drawn flat, the 90-day
// sentences from the window, and no design sample name anywhere in the output.
import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import type { TabKey, TabLoad } from "../../app/pages/index/client";
import { archiveNote, deletedNote, indexUndrawn, indexValues, jobIdsOf, mergeArgs, oldLabel, readHash, tabOf, tabsFor, type DupPair, type IndexInput } from "../../app/pages/index/values";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Index";
import { Sheets } from "../../app/ui/generated/_shell/Sheets";
import type { Bag } from "../../app/ui/runtime";
import { parseHtml, selectAll } from "../support/mini-select";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const pm = viewerFrom({ ...record, role: "project_manager", isOwner: undefined });
const sales = viewerFrom({ ...record, role: "estimator", isOwner: undefined });
const gc = viewerFrom({ ...record, role: "general_contractor", isOwner: undefined });

const ready = (rows: TabLoad["rows"], over: Partial<TabLoad> = {}): TabLoad => ({ state: "ready", rows, amountsWithheld: false, canOpenPhotos: null, ...over });
const DELETED_UNTIL = "2027-03-12T18:00:00.000000Z";
const TABS_DATA = (): Partial<Record<TabKey, TabLoad>> => ({
  jobs: ready([
    { jobNumber: "P-2042", address: "42 Example Ave", customer: "Robin Example", step: "Quote", accountable: "Sam Sample", lastWorked: "2026-12-09T18:00:00.000000Z", source: "referral", contract: "$12,000.00", balance: "Outstanding" },
    { jobNumber: "P-2041", address: null, customer: null, step: "Leads", accountable: "Sam Sample", lastWorked: "2026-11-30T18:00:00.000000Z", source: "website", contract: null, balance: "Unknown" },
  ]),
  customers: ready([{ name: "Robin Example", jobs: "P-2042", jobCount: 1, id: "c-1", href: "/api/customers/c-1", canOpen: true }]),
  properties: ready([{ address: "42 Example Ave", location: "Street address", jobs: "P-2042; P-2043", jobCount: 2 }, { address: null, location: "Pin on the map", jobs: "P-2041", jobCount: 1 }]),
  documents: ready([
    { kind: "Quote", jobNumber: "P-2042", version: "v2", date: "2026-12-01T18:00:00.000000Z", fingerprint: "ab12…ef90", id: "d1", href: "/api/quote-versions/q1/document.pdf", canOpen: true },
    { kind: "Warranty", jobNumber: "P-2042", version: null, date: "2026-12-02T18:00:00.000000Z", fingerprint: "cd34…ab56", id: "d2", href: null, canOpen: false },
  ]),
  photos: ready(
    [
      { jobNumber: "P-2042", address: "42 Example Ave", stage: "before_work", state: "Uploaded", capturedAt: "2026-12-03T18:00:00.000000Z", id: "p1", href: "/api/photos/p1/original", canOpen: true },
      { jobNumber: "P-2042", address: "42 Example Ave", stage: "before_work", state: "Not backed up yet", capturedAt: "2026-12-03T19:00:00.000000Z", id: "p2", href: null, canOpen: false },
    ],
    { canOpenPhotos: true },
  ),
  warranties: ready([{ jobNumber: "P-2040", address: "40 Example Ave", product: null, color: null, startsOn: "2026-10-05", laborYears: 5, registrationNumber: null, recordedAt: "2026-10-06T18:00:00.000000Z", id: "w1", href: "/api/projects/x/closeout", canOpen: true }]),
  archive: ready([{ jobNumber: "P-2030", address: "30 Example Ave", customer: "Alex Example", reason: "no_response", retiredAt: "2026-11-20T18:00:00.000000Z" }]),
  deleted: ready([{ jobNumber: "P-2020", what: "20 Example Ave · Pat Example", deletedBy: "Test Owner", deletedAt: "2026-12-12T18:00:00.000000Z", restorableUntil: DELETED_UNTIL }]),
});
const JOB_IDS = new Map([["P-2042", "id-2042"], ["P-2041", "id-2041"], ["P-2030", "id-2030"], ["P-2040", "id-2040"]]);
const DUP: DupPair = {
  key: "a>b", why: "The same name on two records", ids: ["a", "b"], revisions: [1, 1], names: ["Robin Example", "Robin Example"],
  recs: [{ id: "P-2042", href: "/team/customers?customer=a", name: "Robin Example", where: "42 Example Ave", phone: "1 job", step: "Open" }, { id: "P-2043", href: "/team/customers?customer=b", name: "Robin Example", where: "43 Example Ave", phone: "1 job", step: "Open" }],
};
const NOW = new Date("2026-12-12T17:00:00Z");

const build = (over: Partial<IndexInput> = {}): Bag =>
  indexValues({ viewer: owner, tab: "jobs", tabs: TABS_DATA(), jobIds: JOB_IDS, windowDays: 90, now: NOW, fetchedAt: NOW, dups: [DUP], dupState: "ready", ...over });

const src = readFileSync("app/ui/generated/_pages/Index.tsx", "utf8");
const KEYS = [...new Set([...src.matchAll(/\bv\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!))].sort();

describe("the Index values builder (A47)", () => {
  it("sets every key the generated board reads, in every tab and every state", () => {
    expect(KEYS.length).toBeGreaterThan(90);
    const states: Array<[string, IndexInput["tabs"]]> = [["ready", TABS_DATA()], ["loading", {}], ["unavailable", Object.fromEntries((["jobs", "customers"] as TabKey[]).map((t) => [t, { state: "unavailable", rows: [], amountsWithheld: false, canOpenPhotos: null }]))]];
    for (const tab of ["jobs", "customers", "properties", "documents", "photos", "warranties", "archive", "deleted"] as TabKey[]) {
      for (const [name, tabs] of states) {
        const b = build({ tab, tabs });
        // shp (the popup flags) comes from the office frame; the page passes it through.
        expect(KEYS.filter((k) => !(k in b)), `${tab} ${name}`).toEqual([]);
      }
    }
  });

  it("draws the board from them with none of the design's sample names", () => {
    const sentinels: string[] = sampleSentinels(readFileSync("fixtures/canvas/registry.ts", "utf8"));
    for (const viewer of [owner, pm, sales, gc]) {
      for (const tab of tabsFor(viewer)) {
        const b = build({ viewer, tab, ui: { df: { id: "P-2020", typed: "", err: "", blocked: "", busy: false }, ex: { pick: "csv", out: null, busy: false, file: "", err: "" } } });
        const html = renderToStaticMarkup(createElement("div", null, Page({ ...b, shp: { PGDFG: true, PGEXP: true } }), PageAfter({ ...b, shp: { PGDFG: true, PGEXP: true } })));
        for (const s of sentinels) expect(html.includes(s), `${viewer.seat} ${tab}: "${s}"`).toBe(false);
      }
    }
  });

  it("lists the tabs by role: the Deleted tab is the Owner's and the Admins'", () => {
    expect(tabsFor(owner)).toEqual(["jobs", "customers", "properties", "documents", "photos", "warranties", "archive", "deleted"]);
    for (const v of [pm, sales, gc]) expect(tabsFor(v)).toEqual(["jobs", "customers", "properties", "documents", "photos", "warranties", "archive"]);
    expect(tabOf("deleted", gc)).toBe("jobs");
    expect(tabOf("archive", gc)).toBe("archive");
    expect(readHash("#tab=photos&q=roof%20vent&source=website")).toEqual({ tab: "photos", q: "roof vent", source: "website" });
    const b = build({ viewer: gc, tab: "deleted" });
    expect(b.pgTab).toBe("jobs");
    expect((b.pgTabs as Array<{ label: string }>).map((t) => t.label)).not.toContain("Deleted");
  });

  it("gives the Owner the export, delete and merge parts and no one else", () => {
    expect(build().pgOwner).toBe(true);
    for (const v of [pm, sales, gc]) expect(build({ viewer: v }).pgOwner, v.seat).toBe(false);
    // Restore of a retired job is the Owner's, the Admins' and the Project manager's (A27); Sales and the General contractor have no action column.
    expect(build({ viewer: pm, tab: "archive" }).pgArchActs).toBe(true);
    expect(build({ viewer: sales, tab: "archive" }).pgArchActs).toBe(false);
    expect(build({ viewer: gc, tab: "archive" }).pgArchActs).toBe(false);
    // The Deleted rows are the Owner's alone, whatever was read.
    expect(build({ viewer: pm, tab: "deleted" }).pgXRows).toEqual([]);
  });

  it("the General contractor sees no amount column and no fingerprint; the Project manager and Sales see the amounts the server sent", () => {
    expect(build({ viewer: gc }).pgAmtCol).toBe(false);
    expect(build({ viewer: gc }).pgFpCol).toBe(false);
    for (const v of [owner, pm, sales]) expect(build({ viewer: v }).pgAmtCol, v.seat).toBe(true);
    // A role the server withheld an amount from sees no column (amountsWithheld).
    expect(build({ viewer: sales, tabs: { ...TABS_DATA(), jobs: ready([], { amountsWithheld: true }) } }).pgAmtCol).toBe(false);
  });

  it("writes a contract the server sent as plain dollars with $ and separators; a contract word already written stays", () => {
    const row = (contract: string | null) => ({ jobNumber: "P-2043", address: "1 Example St", customer: "Robin Example", step: "Quote", accountable: "Sam Sample", lastWorked: "2026-12-09T18:00:00.000000Z", source: "referral", contract, balance: "Outstanding" });
    const rows = (contract: string | null) => (build({ tabs: { ...TABS_DATA(), jobs: ready([row(contract)]) } }).pgJRows as Array<Record<string, string>>)[0]!;
    expect(rows("9250.00").contract).toBe("$9,250.00");
    expect(rows("1234567.00").contract).toBe("$1,234,567.00");
    expect(rows("$12,000.00").contract).toBe("$12,000.00");
  });

  it("unknown stays unknown: no contract is 'none yet', no balance is Unknown, no address is the design's words, never 0", () => {
    const rows = build().pgJRows as Array<Record<string, string>>;
    const second = rows.find((r) => r.id === "P-2041")!;
    expect(second.contract).toBe("none yet");
    expect(second.bal).toBe("Unknown");
    expect(second.balCls).toBe("pg-word is-none");
    expect(second.addr).toBe("Property without an address");
    expect(second.customer).toBe("");
    expect(JSON.stringify(rows)).not.toMatch(/\$0\b|"0"/);
    const first = rows.find((r) => r.id === "P-2042")!;
    expect(first.contract).toBe("$12,000.00");
    expect(first.href).toBe("/projects/id-2042");
    // Nothing is added up across jobs: the strings of the rows are the server's.
    expect(JSON.stringify(build())).not.toContain("12,000.00 +");
  });

  it("draws a row the role cannot open flat: no link", () => {
    const docs = build({ tab: "documents" }).pgDRows as Array<{ kind: string; href?: string; v: string }>;
    expect(docs.find((d) => d.kind === "Quote")!.href).toBe("/api/quote-versions/q1/document.pdf");
    expect(docs.find((d) => d.kind === "Warranty")!.href).toBeUndefined();
    expect(docs.find((d) => d.kind === "Warranty")!.v).toBe("—");
    const flat = (build({ tab: "photos", tabs: { ...TABS_DATA(), photos: ready((TABS_DATA().photos as TabLoad).rows, { canOpenPhotos: false }) } }).pgPhGroups as Array<{ tiles: Array<{ isLink: boolean; isBtn: boolean }> }>)[0]!.tiles;
    expect(flat.every((t) => !t.isLink && !t.isBtn)).toBe(true);
    const open = (build({ tab: "photos" }).pgPhGroups as Array<{ tiles: Array<{ isLink: boolean; href?: string; word: string }> }>)[0]!.tiles;
    expect(open.map((t) => [t.isLink, t.word])).toEqual([[true, "Uploaded"], [false, "Not backed up yet"]]);
    const customers = build({ tab: "customers", tabs: { ...TABS_DATA(), customers: ready([{ name: "Robin Example", jobs: "P-2042", id: "c-1", canOpen: false, href: null }]) } }).pgCRows as Array<{ href?: string }>;
    expect(customers[0]!.href).toBeUndefined();
    expect((build({ tab: "customers" }).pgCRows as Array<{ href?: string }>)[0]!.href).toBe("/team/customers?customer=c-1");
    const w = build({ tab: "warranties", tabs: { ...TABS_DATA(), warranties: ready([{ jobNumber: "P-2040", address: "40 Example Ave", startsOn: null, laborYears: null, registrationNumber: null, id: "w1", href: null, canOpen: false }]) } }).pgWRows as Array<{ href?: string; done: string; reg: string }>;
    expect(w[0]!.href).toBeUndefined();
    expect(w[0]!.done).toBe("unknown");
    expect(w[0]!.reg).toBe("Not entered");
  });

  it("shows 'restorable until' from the server's date, and builds the window sentences from the window it was told", () => {
    const x = (build({ tab: "deleted" }).pgXRows as Array<{ id: string; until: string; on: string; who: string }>)[0]!;
    expect(x.id).toBe("P-2020");
    expect(x.until).toBe("Fri Mar 12, 2027");
    expect(x.on).toBe("Sat Dec 12");
    expect(x.who).toBe("Test Owner");
    // Another date from the server draws another date: nothing is added to it here.
    const other = build({ tab: "deleted", tabs: { ...TABS_DATA(), deleted: ready([{ jobNumber: "P-2020", what: "x", deletedBy: "Test Owner", deletedAt: "2026-12-12T18:00:00.000000Z", restorableUntil: "2030-01-05T18:00:00.000000Z" }]) } });
    expect((other.pgXRows as Array<{ until: string }>)[0]!.until).toBe("Sat Jan 5, 2030");
    expect(archiveNote(90)).toBe("Retired jobs stay here for 90 days. Retention after 90 days: ");
    expect(deletedNote(90)).toBe("Deleted jobs stay in this list for 90 days. After that the Owner or an Admin can still restore one under “Deleted more than 90 days ago”. Delete for good asks for its P-number.");
    expect(oldLabel(30)).toBe("Deleted more than 30 days ago");
    expect(build({ windowDays: 30 }).pgArchiveNote).toBe("Retired jobs stay here for 30 days. Retention after 30 days: ");
    // A window that could not be read is said without a number.
    expect(build({ windowDays: null }).pgOldLabel).toBe("Deleted more than the restore window ago");
    expect(build({ windowDays: 1 }).pgOldLabel).toBe("Deleted more than 1 day ago");
  });

  it("filters the loaded rows by the search, and counts them", () => {
    const b = build({ ui: { q: "2041" } });
    expect((b.pgJRows as unknown[]).length).toBe(1);
    expect(b.pgCount).toBe("1 of 2 jobs matches “2041”");
    expect(b.pgQOn).toBe(true);
    expect(build({ ui: { q: "zzzz" } }).pgNone).toBe(true);
    expect(build({ ui: { q: "zzzz" } }).pgNoneText).toBe("Nothing matches. Check the spelling or try the address.");
    expect(build().pgCount).toBe("2 jobs");
    // The tab strip counts every tab; with a search, the matches.
    expect((build().pgTabs as Array<{ n: number }>).map((t) => t.n)).toEqual([2, 1, 2, 2, 2, 1, 1, 1]);
  });

  it("says a failed read is unavailable, not none, and a read under way is loading", () => {
    const down = build({ tabs: { jobs: { state: "unavailable", rows: [], amountsWithheld: false, canOpenPhotos: null } } });
    expect([down.pgUnavailable, down.pgReady, down.pgNone, down.pgLoading]).toEqual([true, false, false, false]);
    expect(down.pgUnavailText).toBe("Jobs cannot be shown right now. That is not the same as none.");
    const wait = build({ tabs: {} });
    expect([wait.pgLoading, wait.pgReady, wait.pgUnavailable]).toEqual([true, false, false]);
    const empty = build({ tabs: { jobs: ready([]) } });
    expect([empty.pgNone, empty.pgNoneText]).toEqual([true, "Nothing on file yet."]);
  });

  it("holds the duplicates rail until the customers read has answered", () => {
    expect(build().pgDup.open).toBe(true);
    expect(build({ dupState: "loading" }).pgDup).toMatchObject({ open: false, none: false });
    expect(build({ dupState: "unavailable" }).pgDup).toMatchObject({ open: false, none: false });
    expect(build({ dups: [] }).pgDup).toMatchObject({ open: false, none: true });
    expect(build({ ui: { notDup: ["a>b"] } }).pgDup).toMatchObject({ open: false, none: true });
  });

  it("draws the reason dialog's keys when one is open", () => {
    const b = build({ tab: "archive", ui: { reason: { kind: "delete", job: "P-2030", text: "", err: "Enter a reason.", msg: "", busy: false, ready: true } } });
    expect(b.kitSheetK).toBe(true);
    expect(b.kitSheetTitle).toBe("Delete the job P-2030");
    expect(b.kitErr.text).toBe("Enter a reason.");
    expect(b.kitOffHold).toBe(false);
    // A retired job's restore waits for the job's own revision.
    expect(build({ ui: { reason: { kind: "restore-retired", job: "P-2030", text: "", err: "", msg: "", busy: false, ready: false } } }).kitOffHold).toBe(true);
  });

  it("finds each undrawn part by its place in the drawn markup", () => {
    for (const [viewer, tab, want] of [[owner, "customers", 4], [owner, "warranties", 4], [owner, "archive", 1], [owner, "properties", 2], [sales, "archive", 0]] as const) {
      const b = build({ viewer, tab });
      const html = renderToStaticMarkup(createElement("div", null, Page(b)));
      const sels = indexUndrawn(viewer, tab);
      if (want === 0) {
        expect(sels).toEqual([]);
        continue;
      }
      expect(selectAll(parseHtml(html), sels.join(", ")).length, `${viewer.seat} ${tab}`).toBeGreaterThanOrEqual(want);
    }
  });
});

describe("the Index reviewed (A47 P review)", () => {
  const WITH_IDS = (): Partial<Record<TabKey, TabLoad>> => {
    const t = TABS_DATA();
    return {
      ...t,
      jobs: ready(t.jobs!.rows.map((r) => ({ ...r, projectId: "pid-" + String(r.jobNumber) }))),
      archive: ready(t.archive!.rows.map((r) => ({ ...r, projectId: "pid-" + String(r.jobNumber) }))),
      deleted: ready(t.deleted!.rows.map((r) => ({ ...r, projectId: "pid-" + String(r.jobNumber) }))),
    };
  };

  it("takes a job's id from its own row: the open link, and the ids for Delete, Restore and Delete for good, with nothing from /api/projects", () => {
    const tabs = WITH_IDS();
    const jobs = build({ tabs, jobIds: new Map() }).pgJRows as Array<{ id: string; href?: string }>;
    expect(jobs.find((r) => r.id === "P-2042")!.href).toBe("/projects/pid-P-2042");
    expect((build({ tabs, jobIds: new Map(), tab: "archive" }).pgARows as Array<{ href?: string }>)[0]!.href).toBe("/projects/pid-P-2030");
    // The ids the page acts on take in the Deleted rows (a deleted job is not in /api/projects); the ids the links use do not (a deleted job has no page to open).
    const act = jobIdsOf(tabs, ["jobs", "archive", "deleted"]);
    expect(act.get("P-2020")).toBe("pid-P-2020");
    expect(act.get("P-2042")).toBe("pid-P-2042");
    expect(jobIdsOf(tabs).has("P-2020")).toBe(false);
    expect(jobIdsOf(tabs).get("P-2030")).toBe("pid-P-2030");
    // A row without an id adds nothing.
    expect(jobIdsOf(TABS_DATA(), ["jobs", "archive", "deleted"]).size).toBe(0);
  });

  it("shows the deleted jobs past the restore window when the chip is on, and nothing of the other read while it is under way", () => {
    const older = { state: "ready" as const, older: true, rows: [{ jobNumber: "P-1990", what: "9 Old Rd · Pat Example", deletedBy: "Test Owner", deletedAt: "2026-01-02T18:00:00.000000Z", restorableUntil: "2026-04-02T18:00:00.000000Z" }], amountsWithheld: false, canOpenPhotos: null };
    const b = build({ tab: "deleted", tabs: { ...TABS_DATA(), deleted: older }, ui: { old: true } });
    const rows = b.pgXRows as Array<{ id: string; until: string; restore: unknown; purge: unknown }>;
    expect(rows.map((r) => r.id)).toEqual(["P-1990"]);
    expect(typeof rows[0]!.restore).toBe("function");
    expect(typeof rows[0]!.purge).toBe("function");
    expect(b.pgCount).toBe("1 deleted more than 90 days ago");
    expect(b.pgAny).toBe(true);
    // Chip on, but the rows held are the in-window read: not drawn as the old ones.
    const stale = build({ tab: "deleted", ui: { old: true } });
    expect(stale.pgXRows).toEqual([]);
    expect([stale.pgLoading, stale.pgNone]).toEqual([true, false]);
    // Chip off while the old read is held: the same.
    const back = build({ tab: "deleted", tabs: { ...TABS_DATA(), deleted: older } });
    expect(back.pgXRows).toEqual([]);
    expect(back.pgLoading).toBe(true);
    // Chip on and nothing past the window: said so.
    const none = build({ tab: "deleted", tabs: { ...TABS_DATA(), deleted: { ...older, rows: [] } }, ui: { old: true } });
    expect(none.pgNoneText).toBe("No job was deleted more than 90 days ago.");
  });

  const PAIR2: DupPair = {
    key: "c>d", why: "The same name on two records", ids: ["c", "d"], revisions: [3, 4], names: ["Sam Sample", "Sam Sample"],
    recs: [{ id: "P-2050", href: "/team/customers?customer=c", name: "Sam Sample", where: "50 Example Ave", phone: "2 jobs", step: "Quote" }, { id: "no job yet", href: "/team/customers?customer=d", name: "Sam Sample", where: "", phone: "1 job", step: "no job yet" }],
  };

  it("a pick keeps the picked record: the other is merged away into it, sent with its own revision", () => {
    const pair = { key: "a>b", why: "", ids: ["a", "b"] as [string, string], revisions: [7, 9] as [number, number], names: ["First", "Second"] as [string, string], recs: [] } as unknown as DupPair;
    expect(mergeArgs(pair, 0)).toEqual({ gone: "b", keep: "a", revision: 9, names: ["First", "Second"] });
    expect(mergeArgs(pair, 1)).toEqual({ gone: "a", keep: "b", revision: 7, names: ["Second", "First"] });
  });

  it("opens the compare sheet on Compare and merge, and merges only on its Merge, the record picked kept", () => {
    const calls: string[] = [];
    const act = { dupCompare: (p: DupPair) => calls.push("compare " + p.key), dupPick: (n: 0 | 1) => calls.push("pick " + n), dupMerge: (p: DupPair, keep: 0 | 1) => calls.push(`merge ${p.key} keep ${keep}`) };
    // The rail's button only opens the sheet.
    (build({ actions: act }).pgDupCompare as () => void)();
    expect(calls).toEqual(["compare a>b"]);
    // The sheet reads both records and merges on its own button.
    const b = build({ actions: act, ui: { cmp: { key: "a>b", keep: 1, busy: false } } });
    expect(b.kitSheetS).toBe(true);
    expect(b.kitSheetId).toBe("P-126");
    expect(b.kitTx.mergeWho).toBe("The Owner merges records."); // Owner 11: the role, not "Carson merges records."
    expect(b.kitOn).toEqual({ P126: true });
    expect(b.kitG.recs.map((r: { name: string; job: string; pressed: string }) => [r.name, r.job, r.pressed])).toEqual([
      ["Robin Example", "P-2042 · 42 Example Ave · Open", "false"], ["Robin Example", "P-2043 · 43 Example Ave · Open", "true"],
    ]);
    expect([b.kitG.canMerge, b.kitG.noMerge, b.kitG.label]).toEqual([true, false, "Merge"]);
    b.kitG.recs[0].pick();
    b.kitGSave();
    expect(calls.slice(1)).toEqual(["pick 0", "merge a>b keep 1"]);
    expect(build({ ui: { cmp: { key: "a>b", keep: 0, busy: true } } }).kitG.label).toBe("Merging…");
    expect(build({ ui: { cmp: { key: "a>b", keep: 0, busy: true } } }).kitBusy).toBe(true);
    expect(build({ online: false, ui: { cmp: { key: "a>b", keep: 0, busy: false } } }).kitBusy).toBe(true);
    // The generated sheet draws both records from those keys; no sheet is drawn for a pair that is gone.
    const html = renderToStaticMarkup(createElement("div", null, Sheets(b)));
    expect(html).toContain("Keep this record");
    expect(html).toContain("P-2043 · 43 Example Ave · Open");
    expect(build({ ui: { cmp: { key: "zzz", keep: 0, busy: false } } }).kitG).toBeUndefined();
    expect(build().kitG).toBeUndefined();
  });

  it("shows the next pair after a merge, and the rail's Undo only when no other pair is left", () => {
    const merged = { text: "Kept the record for Robin Example.", undo: () => {} };
    // The merged pair is still in the customers read until it is read again: it is not offered again.
    const only = build({ ui: { merged: { ...merged, key: "a>b" } } }).pgDup;
    expect(only).toMatchObject({ open: false, merged: true, none: false });
    const next = build({ dups: [DUP, PAIR2], ui: { merged: { ...merged, key: "a>b" } } });
    expect(next.pgDup).toMatchObject({ open: true, merged: false, none: false, why: "The same name on two records" });
    expect(next.pgDup.recs.map((r: { id: string }) => r.id)).toEqual(["P-2050", "no job yet"]);
    // Compare opens the next pair, not the merged one.
    let got = "";
    (build({ dups: [DUP, PAIR2], ui: { merged: { ...merged, key: "a>b" } }, actions: { dupCompare: (p) => (got = p.key) } }).pgDupCompare as () => void)();
    expect(got).toBe("c>d");
  });
});
