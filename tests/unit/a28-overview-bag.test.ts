import { readFileSync } from "node:fs";

import { createElement, Fragment } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { daysInText, fileValueText, NO_ACTIONS, NO_UI, overviewBag, roleWord, type OverviewInput } from "../../app/pages/project/overview/bag";
import { addJobFile, attachModel, type HistoryRow, type JobHead, LOADING, type OverviewBody, type OverviewData, retireJob } from "../../app/pages/project/overview/data";
import { Overview } from "../../app/pages/project/overview/Overview";
import { wordKey } from "../../app/pages/project/overview/words";
import { RetireDialog, frameValues, trackWord, TRACK } from "../../app/shell/ProjectFrame";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Survey2-Project";
import { makeWords } from "../../app/lib/words";
import { walkWords } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import { FDoc } from "../support/fake-dom";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";
import { plain } from "../support/typed-text";

// A28 P1: the Overview's page bag. The keys come from the generated page itself (PageBody and PageAfter, and the project frame the page draws first),
// so a key the page adds is caught here. Synthetic data only.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Survey2-Project.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));

const JOB = "11111111-1111-1111-1111-111111111111";
const head: JobHead = { id: JOB, jobNumber: "P-1001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = (over: Partial<OverviewBody> = {}): OverviewBody => ({
  step: { id: "quote", label: "Quote", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Send the quote", on: "2026-12-20" } },
  trio: [{ k: "Physical work", v: "Not recorded" }, { k: "Paperwork", v: "Not recorded" }, { k: "Balance", v: "Unknown" }],
  rail: [{ id: "agreement", text: "Agreement executed", word: "Not ready", block: true, who: "Owner" }, { id: "crew", text: "Crew assigned", word: "Ready", block: false, who: null }],
  railCount: 1,
  clocks: { line: "No agreement yet, so no clock is running.", items: [] },
  lien: { known: false, deadline: null, label: "Unknown: no agreement yet, so no lien deadline is running.", basis: null },
  photos: [
    { id: "p1", stage: "before_work", state: "uploaded", by: "Wren Tester", at: "2026-12-08T15:00:00.000Z" },
    { id: "p2", stage: "finished_cleanup", state: "on phone", by: null, at: "2026-12-09T15:00:00.000Z" },
  ],
  sections: [{ id: "s1", name: "Main roof", squares: "14.60", pitch: "6/12", measured: true }, { id: "s2", name: "Garage", squares: null, pitch: null, measured: false }],
  file: [{ k: "Accepted version", v: "Quote v1, accepted 2026-12-01" }, { k: "Contract", v: "$12,400.00" }, { k: "Measured", v: "14.60 squares measured" }, { k: "Collected", v: "no payment schedule yet" }, { k: "Crew", v: "Not assigned" }],
  files: [{ id: "f1", kind: "permit", fileName: "permit-card.pdf", by: "Wren Tester", at: "2026-12-05T15:00:00.000Z" }],
  docs: [{ id: "d1", kind: "Quote", label: "Quote v1", state: "accepted", href: "/api/quote-versions/d1/document.pdf" }],
  model: null,
  funding: null,
  canAttach: true,
  canAddFile: true,
  canAddSupplierFile: true,
  canOpenPhotos: true,
  canListPhotos: true,
  sample: false,
  ...over,
});
/** GET /api/me/access, as the server answers it today for the tab areas: only Payments reads "none" for every role but the Owner/Admin. */
const LEVELS_ALL: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const LEVELS_OFFICE: Record<string, string> = { ...LEVELS_ALL, agreement: "read", payments: "none" };
const rows: HistoryRow[] = [
  { at: "2026-12-09T15:00:00.000Z", who: "Wren Tester", whoId: "u1", record: "Quote version", action: "added", kind: "Paperwork" },
  { at: "2026-12-08T15:00:00.000Z", who: "The customer", whoId: null, record: "Customer signature", action: "added", kind: "Customer" },
];
const data = (over: Partial<OverviewData> = {}, ov: Partial<OverviewBody> = {}): OverviewData => ({ head, overview: overview(ov), history: { history: rows, truncated: false }, mayManage: true, levels: LEVELS_ALL, assignedToMe: null, ...over });
const input = (over: Partial<OverviewInput> = {}): OverviewInput => ({ jobId: JOB, role: "owner_admin", userId: "u1", tab: "summary", data: data(), now: new Date("2026-12-10T16:00:00Z"), offline: false, ui: NO_UI, act: NO_ACTIONS, ...over });
const bag = (over: Partial<OverviewInput> = {}) => overviewBag(input(over));
/** The bag's output as text: functions dropped. */
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));

describe("the Overview bag's keys", () => {
  it("holds every key PageBody, PageAfter and the project frame read, each defined", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(150);
    const b = bag();
    expect(PAGE_KEYS.filter((k) => !(k in b))).toEqual([]);
    expect(FRAME_KEYS.filter((k) => !(k in b))).toEqual([]);
    expect([...PAGE_KEYS, ...FRAME_KEYS].filter((k) => b[k] === undefined)).toEqual([]);
  });

  it("holds every key in the loading, denied, missing and unavailable states too", () => {
    for (const d of [LOADING, data({ head: "denied" }), data({ head: "missing" }), data({ overview: "unavailable" })]) {
      const b = bag({ data: d });
      expect([...PAGE_KEYS, ...FRAME_KEYS].filter((k) => !(k in b))).toEqual([]);
    }
  });

  it("draws nothing while loading, and a permission panel for a job that cannot be opened", () => {
    expect(bag({ data: LOADING })).toMatchObject({ shPageOk: false, shPageDenied: false, kitFrOn: false });
    expect(bag({ data: data({ head: "denied" }) })).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "Permission needed", shPermHref: "/pipeline" });
    expect(bag({ data: data({ overview: "missing" }) })).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bag({ data: data({ head: "unavailable" }) })).toMatchObject({ shPageDenied: true, shPermTitle: "Could not load the job" });
  });

  it("uses the data-driven branches: pgShow never, pgRich and pgCompact on the Summary tab, pgOther never, claim details off", () => {
    for (const tab of ["summary", "photos", "history"] as const) {
      const b = bag({ tab });
      expect(b).toMatchObject({ pgShow: false, pgRich: true, pgOther: false, pgClaimOn: false, kitStale: false, pgCanCall: false, shPageOk: true, kitFrOn: true });
      expect(b.pgCompact).toBe(tab === "summary");
      expect(b.pgSum).toBe(tab === "summary");
      expect(b.pgTabPh).toBe(tab === "photos");
      expect(b.pgTabHi).toBe(tab === "history");
    }
    expect(bag().pgTabs).toEqual([
      { label: "Summary", href: `/projects/${JOB}?tab=summary`, cur: "page" },
      { label: "Photos", href: `/projects/${JOB}?tab=photos`, cur: null },
      { label: "History", href: `/projects/${JOB}?tab=history`, cur: null },
    ]);
  });
});

describe("where the job stands, by role", () => {
  const trioFor = (role: OverviewInput["role"], balance: string) =>
    (bag({ role, data: data({}, { trio: [{ k: "Physical work", v: "Not recorded" }, { k: "Paperwork", v: "Recorded" }, { k: "Balance", v: balance }] }) }).pgTrio as Array<{ k: string; v: string; cls: string; href: string }>);

  it("shows the server's words for the Owner, the Project manager, Sales and the General contractor, the balance a word for each", () => {
    for (const [role, word] of [["owner_admin", "Outstanding"], ["project_manager", "Outstanding"], ["estimator", "Unknown"], ["general_contractor", "Not paid"]] as const) {
      const t = trioFor(role, word);
      expect(t.map((r) => r.k)).toEqual(["Physical work", "Paperwork", "Balance"]);
      expect(t[2]!.v).toBe(word);
      expect(t[1]!.cls).toContain("is-ok");
      expect(t[2]!.href).toBe(`/projects/${JOB}/payments`); // every tab is drawn and linked for every role (the page's own refusal answers a role with no access)
    }
    expect(trioFor("estimator", "Unknown")[2]!.cls).toContain("is-unk");
  });

  it("writes the job file's amounts with $ and separators, and a role as its name, and the cancellation days as the page writes days", () => {
    const b = bag({ data: data({}, { file: [{ k: "Contract", v: "9100.00" }, { k: "Collected", v: "3000.00" }, { k: "Change order", v: "v2 approved, 1250.50" }, { k: "Collected", v: "no payment schedule yet" }], clocks: { line: "Cancellation windows end 2026-12-16 and 2026-12-15. Order hold in place.", items: [] }, rail: [{ id: "agreement", text: "Agreement", word: "Not ready", block: true, who: "owner_admin" }, { id: "materials", text: "Materials", word: "Not ready", block: true, who: "estimator" }], railCount: 2 }) });
    expect((b.pgFile as Array<{ v: string }>).map((r) => r.v)).toEqual(["$9,100.00", "$3,000.00", "v2 approved, $1,250.50", "no payment schedule yet"]);
    expect((b.pgRail as Array<{ whoLine: string; who: string }>).map((r) => r.whoLine)).toEqual([", for Owner/Admin", ", for Estimator"]);
    expect((b.pgRail as Array<{ who: string }>).map((r) => r.who)).toEqual(["Owner/Admin", "Estimator"]);
    expect(b.pgClkLine).toBe("Cancellation windows end Dec 16, 2026 and Dec 15, 2026. Order hold in place.");
    expect(fileValueText("$12,400.00")).toBe("$12,400.00");
    expect(fileValueText("executed Dec 1, 2026")).toBe("executed Dec 1, 2026");
    expect(roleWord("general_contractor")).toBe("General contractor");
    expect(roleWord("Sam Sample")).toBe("Sam Sample");
    expect(daysInText("No clock")).toBe("No clock");
    // The server writes the accepted day as an ISO date ("Quote v1, accepted 2026-12-12"); the job file writes it as the page writes days.
    const acc = bag({ data: data({}, { file: [{ k: "Accepted version", v: "Quote v1, accepted 2026-12-12" }] }) });
    expect((acc.pgFile as Array<{ v: string }>).map((r) => r.v)).toEqual(["Quote v1, accepted Dec 12, 2026"]);
  });

  it("says the balance is unknown only when the word is Unknown, and says there is no schedule only where the Owner's file says it", () => {
    expect(bag().pgBalUnk).toBe(true);
    expect(bag({ data: data({}, { file: [{ k: "Collected", v: "$100.00" }] }) }).pgBalUnk).toBe(false); // a schedule with part-known installments: Unknown, but not "no schedule"
    expect(bag({ role: "project_manager", data: data({}, { file: [{ k: "Balance", v: "Unknown" }] }) }).pgBalUnk).toBe(true);
    expect(bag({ data: data({}, { trio: [{ k: "Balance", v: "Paid" }] }) }).pgBalUnk).toBe(false);
  });

  it("lists the rail rows with their words and counts the blocking ones; unknown counts as blocking", () => {
    const b = bag({ data: data({}, { rail: [{ id: "agreement", text: "agreement executed", word: "Unknown", block: true, who: null }], railCount: 1 }) });
    expect(b.pgRail).toMatchObject([{ pre: "Agreement executed", word: "Unknown", wcls: "pg-rw is-block", link: true, href: `/projects/${JOB}/agreement`, noP: true }]);
    expect(b.pgRailCount).toBe("1 thing blocks the next step. Unknown counts as blocking.");
    expect(b.pgRailNone).toBe(false);
    expect(bag({ data: data({}, { rail: [], railCount: 0 }) }).pgRailNone).toBe(true);
  });
});

describe("the job file", () => {
  it("shows no contract amount to the General contractor: the server leaves it out and the page adds none", () => {
    const gcFile = [{ k: "Accepted version", v: "Quote v1, accepted 2026-12-01" }, { k: "Measured", v: "14.60 squares measured" }, { k: "Balance", v: "Not paid" }, { k: "Crew", v: "Wren Tester" }];
    const b = bag({ role: "general_contractor", data: data({ assignedToMe: true }, { file: gcFile, docs: [] }) });
    const file = b.pgFile as Array<{ k: string; v: string; href: string }>;
    expect(file.map((r) => r.k)).not.toContain("Contract");
    expect(file.some((r) => /\$\s?\d/.test(r.v))).toBe(false);
    expect(file.every((r) => r.href === "")).toBe(true);
    expect(text(b)).not.toMatch(/\$\s?\d/);
  });

  it("links a row to the tab that holds it for the other roles, and lists the files and documents given", () => {
    const b = bag();
    expect(b.pgFile).toContainEqual({ k: "Contract", v: "$12,400.00", href: `/projects/${JOB}/agreement`, plain: false });
    expect(b.pgFiles).toEqual([{ name: "permit-card.pdf", line: "Permit · added by Wren Tester, Dec 5, 2026, 9:00 am", note: "" }]);
    expect(b.pgDocs).toMatchObject([{ label: "Quote v1", href: "/api/quote-versions/d1/document.pdf", send: false }]);
    expect(b.pgFund).toBe("Funding: unknown");
  });

  it("offers Add file exactly where the server says it takes one (its canAddFile: the office roles, Sales on their own job, a General contractor on his)", () => {
    expect(bag().pgCanFile).toBe(true);
    expect(bag({ role: "general_contractor", data: data({ assignedToMe: false }, { canAddFile: false }) }).pgCanFile).toBe(false);
    expect(bag({ role: "general_contractor", data: data({ assignedToMe: true }, { canAddFile: true }) }).pgCanFile).toBe(true);
  });
});

describe("the frame's tabs are the pinned design's, for every role (A28 done gate: the open question for Carson)", () => {
  const tabLabels = (b: Record<string, unknown>) => (b.kitFrTabsList as Array<{ label: string }>).map((x) => x.label);
  const ALL = ["Overview", "Measure", "Quote", "Agreement", "Payments", "Materials", "Production", "Closeout"];

  it("draws all eight tabs for every role, whatever the access answer says, and before the answer is read", () => {
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as const) {
      expect(tabLabels(bag({ role })), role).toEqual(ALL);
      expect(tabLabels(bag({ role, data: data({ levels: LEVELS_OFFICE }) })), `${role} with Payments none`).toEqual(ALL);
      expect(tabLabels(bag({ role, data: data({ levels: null }) })), `${role} before the answer`).toEqual(ALL);
    }
  });

  it("links to Payments for a role whose access to it is none: the Balance row, the rail, the job file, the track's Paid step and the context button", () => {
    const ov = { trio: [{ k: "Physical work", v: "Not recorded" }, { k: "Paperwork", v: "Not recorded" }, { k: "Balance", v: "Unknown" }], rail: [{ id: "pre_start_payment", text: "Deposit paid before work starts", word: "Not ready", block: true, who: null }], railCount: 1, step: { id: "paid" as const, label: "Paid", accountable: null, due: null }, file: [{ k: "Balance", v: "Unknown" }, { k: "Collected", v: "$1.00" }] };
    for (const role of ["project_manager", "estimator"] as const) {
      const b = bag({ role, data: data({ levels: LEVELS_OFFICE }, ov) });
      const tri = b.pgTrio as Array<{ href?: string; go: string; aria: string }>;
      expect(tri[2]).toMatchObject({ href: `/projects/${JOB}/payments`, go: "Open Payments" });
      expect((b.pgRail as Array<{ link: boolean; href: string }>)[0]).toMatchObject({ link: true, href: `/projects/${JOB}/payments` });
      expect((b.pgFile as Array<{ k: string; href: string }>).filter((r) => r.k === "Balance" || r.k === "Collected").every((r) => r.href === `/projects/${JOB}/payments`)).toBe(true);
      expect((b.kitFrTrack as Array<{ sid: string; link: boolean; text: boolean }>).find((x) => x.sid === "paid")).toMatchObject({ link: true, text: false });
      expect((b.kitFrActs as Array<{ label: string }>)[0]!.label).toBe("Open Payments");
    }
  });
});

describe("the Photos tab", () => {
  it("draws Add photos for the Owner/Admin and for a General contractor on his assigned job only; the others read, and are told so (2026-12-15: revises A28's no-control reading)", () => {
    expect(bag({ role: "owner_admin", tab: "photos" })).toMatchObject({ pgPhCanAdd: true, pgPhRO: false });
    for (const role of ["project_manager", "estimator"] as const) {
      expect(bag({ role, tab: "photos" })).toMatchObject({ pgPhCanAdd: false, pgPhRO: true, pgPhROText: "Read only: this role does not add photos. They come from the crew phone." });
    }
    expect(bag({ role: "general_contractor", tab: "photos", data: data({ assignedToMe: true }) })).toMatchObject({ pgPhCanAdd: true, pgPhRO: false });
    for (const assigned of [false, null]) {
      expect(bag({ role: "general_contractor", tab: "photos", data: data({ assignedToMe: assigned }) })).toMatchObject({ pgPhCanAdd: false, pgPhRO: true, pgPhROText: "Read only: this job is not assigned to you." });
    }
  });

  it("opens a photo only for a role that may read originals; the others see its stage and state, with no button", () => {
    const yes = bag({ tab: "photos" });
    expect((yes.pgStages as Array<{ tiles: Array<{ btn: boolean; flat: boolean }> }>).flatMap((g) => g.tiles).every((x) => x.btn && !x.flat)).toBe(true);
    expect((bag().pgHTiles as unknown[]).length).toBe(2);
    for (const role of ["project_manager", "estimator"] as const) {
      const b = bag({ role, tab: "photos", data: data({}, { canOpenPhotos: false }) });
      const tiles = (b.pgStages as Array<{ tiles: Array<{ btn: boolean; flat: boolean; subject: string }> }>).flatMap((g) => g.tiles);
      expect(tiles.length).toBe(2);
      expect(tiles.every((x) => !x.btn && x.flat)).toBe(true);
      expect(bag({ role, data: data({}, { canOpenPhotos: false }) }).pgHTiles).toEqual([]);
    }
  });

  it("shows Add file and the Supplier kind only where the server would take them", () => {
    const kinds = (b: Record<string, unknown>) => (b.pgFileKinds as Array<{ v: string }>).map((k) => k.v);
    expect(kinds(bag())).toEqual(["Permit", "Insurance", "Supplier", "Other"]);
    expect(kinds(bag({ role: "project_manager", data: data({}, { canAddSupplierFile: false }) }))).toEqual(["Permit", "Insurance", "Other"]);
    expect(bag({ role: "estimator", data: data({}, { canAddFile: false, canAddSupplierFile: false }) }).pgCanFile).toBe(false);
    expect(bag({ role: "general_contractor", data: data({ assignedToMe: true }, { canAddFile: true, canAddSupplierFile: false }) }).pgCanFile).toBe(true);
  });

  it("names a file by what its uploader typed, and by its kind when none was", () => {
    const names = (b: Record<string, unknown>) => (b.pgFiles as Array<{ name: string }>).map((f) => f.name);
    expect(names(bag())).toEqual(["permit-card.pdf"]);
    expect(names(bag({ data: data({}, { files: [{ id: "f2", kind: "insurance_paper", fileName: null, by: null, at: "2026-12-05T15:00:00.000Z" }] }) }))).toEqual(["Insurance"]);
  });

  it("groups the job's photos by stage with their upload state, and counts them", () => {
    const b = bag({ tab: "photos" });
    expect(b.pgPhSum).toBe("2 photos on P-1001: 1 uploaded · 1 still on a phone, saved there until it has signal.");
    const stages = b.pgStages as Array<{ name: string; n: string; tiles: Array<{ word: string; cls: string }>; empty: boolean }>;
    expect(stages.map((s) => [s.name, s.n])).toEqual([["Before work", "1"], ["Decking and repairs", "0"], ["Underlayment and flashing", "0"], ["Finished roof and cleanup", "1"]]);
    expect(stages[0]!.tiles[0]).toMatchObject({ word: "Uploaded", cls: "kit-tile is-uploaded" });
    expect(stages[3]!.tiles[0]).toMatchObject({ word: "On phone", cls: "kit-tile is-phone" });
    expect(stages[1]!.empty).toBe(true);
    expect((b.pgStChips as Array<{ label: string; on: string }>)[0]).toEqual({ label: "All stages · 2", on: "true", pick: expect.any(Function) });
  });
});

describe("the house card: model first use and the model", () => {
  it("shows the first-use state until a model file exists, with the attach control only for the Owner or an Admin", () => {
    const b = bag();
    expect(b).toMatchObject({ pgMNone: true, pgMHas: false, pgMBg: "", pgCanAttach: true, pgMCapOn: true });
    const pm = bag({ role: "project_manager", data: data({}, { canAttach: false }) });
    expect(pm).toMatchObject({ pgMNone: true, pgCanAttach: false, pgMCapOn: false });
  });

  it("shows the model once one is attached, from the job's own file route, with no attach control", () => {
    const model = { id: "m1", projectId: JOB, sha256: "ab".repeat(32), byteSize: 12, fileName: "house.png", mediaType: "image/png", attachedBy: "u1", attachedAt: "2026-12-09T15:00:00.000Z", revision: 1 };
    const b = bag({ data: data({}, { model }) });
    expect(b).toMatchObject({ pgMNone: false, pgMHas: true, pgCanAttach: false, pgMCapOn: true, pgMBg: `background:center/contain no-repeat url(/api/projects/${JOB}/model-file/content?v=abababababab)` });
  });

  it("lists the sections with their squares and draft marks, and an unknown area is left off, never 0", () => {
    expect(bag().pgSecs).toEqual([
      { t: "Main roof, 14.60 sq at 6/12", href: `/projects/${JOB}/measure`, lock: true, draft: false, note: "" },
      { t: "Garage", href: `/projects/${JOB}/measure`, lock: false, draft: true, note: "" },
    ]);
  });
});

describe("the activity feed and the History tab", () => {
  it("draws the feed from the history rows, and the design's first-use text when there are none", () => {
    const b = bag();
    expect(b).toMatchObject({ pgReady: true, pgFirst: false, pgFeedNone: false });
    expect(b.pgFeed).toMatchObject([{ src: "Paperwork", what: "Quote version added" }, { src: "Customer", what: "Customer signature added" }]);
    const none = bag({ data: data({ history: { history: [], truncated: false } }) });
    expect(none).toMatchObject({ pgReady: false, pgFirst: true, pgFirstText: "Nothing has happened on this job yet." });
    expect(bag({ data: data({ history: "loading" }) })).toMatchObject({ pgLoading: true, pgReady: false, pgFirst: false });
    expect(bag({ data: data({ history: "unavailable" }) })).toMatchObject({ pgUnavailable: true });
  });

  it("lists the rows with kind and who filters, and Export for the Owner or an Admin only", () => {
    const b = bag({ tab: "history" });
    expect(b.pgHRows).toMatchObject([{ who: "Wren Tester", what: "Added", rec: "Quote version" }, { who: "The customer", what: "Added", rec: "Customer signature" }]);
    expect((b.pgHKinds as Array<{ label: string }>).map((k) => k.label)).toEqual(["All kinds", "Paperwork", "Customer"]);
    expect((b.pgHWhos as Array<{ label: string }>).map((k) => k.label)).toEqual(["Everyone", "Wren Tester", "The customer"]);
    expect(b.pgCanExport).toBe(true);
    for (const role of ["project_manager", "estimator", "general_contractor"] as const) expect(bag({ role, tab: "history" }).pgCanExport).toBe(false);
    const filtered = bag({ tab: "history", ui: { ...NO_UI, hKind: "Customer" } });
    expect((filtered.pgHRows as unknown[]).length).toBe(1);
    expect(bag({ tab: "history", ui: { ...NO_UI, hKind: "Customer", hWho: "Wren Tester" } })).toMatchObject({ pgHiNone: true, pgHiNoneText: "Nothing matches these filters." });
  });

  it("words the scope by role, and shows no stored value (the rows carry none)", () => {
    expect(bag({ tab: "history" }).pgHiScope).toMatch(/^Every recorded action on P-1001/);
    expect(bag({ role: "general_contractor", tab: "history" }).pgHiScope).toMatch(/^Your own actions on P-1001/);
    expect(bag({ role: "estimator", tab: "history" }).pgHiScope).toMatch(/^Your own actions and the customer’s/);
    expect(bag({ role: "general_contractor" })).toMatchObject({ pgGcScope: true, pgChipsOn: false });
  });
});

describe("the page in Español", () => {
  it("turns the page's fixed words and leaves what was typed or named as it is (the wrapper is walked by the shell's word lookup)", () => {
    const W = makeWords({ en, es }, rules);
    const v = bag({ tab: "summary", data: data({}, { rail: [], railCount: 0, step: { id: "quote", label: "Quote", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Call about the gutters", on: "2026-12-20" } } }) });
    const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
    walkWords(doc as unknown as Document, W, "es");
    const shown = doc.texts().join(" | ");
    for (const typed of ["700 Dash Test Ave", "Wren Tester", "Call about the gutters", "Main roof, 14.60 sq at 6/12", "P-1001"]) expect(shown, typed).toContain(typed);
    expect(shown).toContain(es["app.nothing-is-blocking-the-next-step"]);
    expect(shown).not.toContain("Nothing is blocking the next step.");
  });
});

describe("the Overview's activity, summary and server lines in Español", () => {
  const W = makeWords({ en, es }, rules);
  const hist: HistoryRow[] = ["Document sent", "Payment document", "Payment", "Payment notice", "Installment", "Payment schedule", "Agreement", "Clock"].map((record, i) => ({ at: "2026-12-09T15:00:00.000Z", who: "Wren Tester", whoId: "u1", record, action: i === 6 ? ("changed" as const) : ("added" as const), kind: "Money" as const }));
  const ov: Partial<OverviewBody> = {
    rail: [{ id: "a", text: "Agreement executed", word: "Not ready", block: true, who: "estimator" }, { id: "b", text: "Crew assigned", word: "Not ready", block: true, who: "owner_admin" }, { id: "c", text: "Crew assigned", word: "Ready", block: false, who: null }],
    clocks: { line: "Cancellation windows end Nov 18, 2026 and Nov 18, 2026. Hold released.", items: [] },
    lien: { known: false, deadline: null, label: "no work day or material delivery recorded", basis: null },
    file: [{ k: "Accepted version", v: "Quote v1, accepted Dec 15, 2026" }],
  };
  const shownIn = (language: "en" | "es", over: Partial<OverviewInput> = {}) => {
    const v = bag({ data: data({ history: { history: hist, truncated: false } }, ov), ...over });
    const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
    const gaps = walkWords(doc as unknown as Document, W, language);
    return { shown: doc.texts(), gaps };
  };
  const es_ = es as Record<string, string>;

  it("turns the activity lines, the who-line, the clock line, the lien reason and the accepted version", () => {
    const { shown, gaps } = shownIn("es");
    const lines = ["Documento enviado: agregado", "Documento de pago: agregado", "Pago: agregado", "Aviso de pago: agregado", "Cuota: agregado", "Calendario de pagos: agregado", "Contrato: cambiado", "Plazo: agregado"];
    for (const l of lines) expect(shown, l).toContain(l);
    expect(shown).toContain(", para Estimador");
    expect(shown).toContain(", para Propietario/Administrador");
    expect(shown).toContain(", nadie tiene que actuar");
    expect(shown).toContain("Los plazos de cancelación terminan el nov 18, 2026 y el nov 18, 2026. Retención liberada.");
    expect(shown).toContain("no hay día de trabajo ni entrega de materiales registrados");
    expect(shown).toContain("Versión aceptada");
    expect(shown).toContain("Cotización v1, aceptada el dic 15, 2026");
    expect(shown).toContain(es_["app.physical-work"]);
    expect(shown.filter((x) => /\b(added|changed)$|for Estimator|no one needs|Cancellation windows|Accepted version/.test(x))).toEqual([]);
    expect(gaps.filter((g) => /\b(Physical work$|Paperwork$|Balance$|added$|changed$|, for )/.test(g))).toEqual([]);
  });

  it("turns the server's other clock lines and leaves English exactly as drawn", () => {
    for (const [line, want] of [["Cancellation windows end Nov 18, 2026. Order hold in place.", "Los plazos de cancelación terminan el nov 18, 2026. Retención del pedido vigente."], ["Cancellation windows: unknown. Hold released.", "Plazos de cancelación: desconocidos. Retención liberada."]] as const) {
      const v = bag({ data: data({}, { clocks: { line, items: [] } }) });
      const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
      walkWords(doc as unknown as Document, W, "es");
      expect(doc.texts()).toContain(want);
    }
    const v = bag({ data: data({ history: { history: hist, truncated: false } }, ov) });
    const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
    const before = doc.texts().join("|");
    walkWords(doc as unknown as Document, W, "en");
    expect(doc.texts().join("|")).toBe(before);
    expect(before).toContain("Document sent added");
  });
});

describe("no design sample text", () => {
  it("never puts a sample name, job number or date of the design into the bag", () => {
    const sentinels: string[] = sampleSentinels(read("fixtures/canvas/registry.ts"));
    const words = [...new Set([...sentinels, "Lindgren", "Kestrel", "P-1039", "P-1041", "P-1036", "P-1032", "Morgan Tate", "Pat Lindgren", "Nov 14", "November 14"])];
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as const) {
      for (const tab of ["summary", "photos", "history"] as const) {
        const out = text(bag({ role, tab, data: data({ assignedToMe: true }) }));
        expect(words.filter((w) => out.includes(w)), `${role} ${tab}`).toEqual([]);
      }
    }
    for (const d of [LOADING, data({ head: "denied" }), data({ head: "missing" })]) expect(words.filter((w) => text(bag({ data: d })).includes(w))).toEqual([]);
  });
});

describe("the frame on a real job", () => {
  it("draws the track words from the job's step, the due chip, the accountable person and the eight tabs", () => {
    const b = bag();
    const track = b.kitFrTrack as Array<{ name: string; word: string; cls: string; href: string; cur: string | null }>;
    expect(track).toHaveLength(12);
    expect(track.map((s) => s.word)).toEqual(["Done", "Done", "Done", "Here now", "Next", "Later", "Later", "Later", "Later", "Later", "Later", "Exit"]);
    expect(track[3]).toMatchObject({ name: "Quote", cur: "step", href: `/projects/${JOB}/quote` });
    expect(plain(b)).toMatchObject({ kitFrTitle: "700 Dash Test Ave", kitFrCrumbJob: "P-1001 700 Dash Test Ave", kitFrWho: "Wren Tester", kitFrWhoInit: "WT", kitFrNextText: "Send the quote", kitFrDue: "Due Dec 20, 2026", kitFrDueCls: "kit-due", kitFrStepName: "Quote" });
    expect((b.kitFrTabsList as Array<{ label: string; href: string; cur: string | null }>).map((t) => [t.label, t.href, t.cur])).toEqual([
      ["Overview", `/projects/${JOB}`, "page"], ["Measure", `/projects/${JOB}/measure`, null], ["Quote", `/projects/${JOB}/quote`, null], ["Agreement", `/projects/${JOB}/agreement`, null],
      ["Payments", `/projects/${JOB}/payments`, null], ["Materials", `/projects/${JOB}/materials`, null], ["Production", `/projects/${JOB}/production`, null], ["Closeout", `/projects/${JOB}/closeout`, null],
    ]);
    expect(b.kitFrSub).toBe("P-1001 · Replacement · 14.60 squares measured · Source: Referral");
    expect(trackWord(TRACK, 0, "quote").word).toBe("Done");
  });

  it("reads the clock only after mount: no overdue mark before it, and unknown for a missing due day or person", () => {
    expect(bag({ now: null, data: data({}, { step: { id: "quote", label: "Quote", accountable: null, due: { text: null, on: "2026-12-01" } } }) })).toMatchObject({ kitFrDueCls: "kit-due", kitFrWho: "Not assigned", kitFrWhoInit: "?", kitFrNextText: "No next action yet" });
    expect(bag({ data: data({}, { step: { id: "quote", label: "Quote", accountable: null, due: { text: null, on: "2026-12-01" } } }) }).kitFrDueCls).toBe("kit-due is-ov");
    expect(bag({ data: data({}, { step: { id: "quote", label: "Quote", accountable: null, due: null } }) })).toMatchObject({ kitFrDue: "unknown", kitFrDueCls: "kit-due is-unk" });
  });

  it("offers Retire job… only to a role that holds the Pipeline's Full cell, never to the General contractor, and never on a retired job", () => {
    const labels = (b: Record<string, unknown>) => (b.kitFrMore as Array<{ label: string }>).map((m) => m.label);
    expect(labels(bag())).toEqual(["Export this job", "Import from Roof Layer Studio…", "Retire job…"]);
    expect(labels(bag({ role: "project_manager" }))).toEqual(["Retire job…"]);
    expect(labels(bag({ role: "project_manager", data: data({ mayManage: false }) }))).toEqual([]);
    expect(labels(bag({ role: "general_contractor" }))).toEqual([]);
    expect(labels(bag({ data: data({ head: { ...head, status: "retired" } }) }))).toEqual(["Export this job"]);
    for (const role of ["project_manager", "estimator", "general_contractor"]) expect(labels(bag({ role: role as never })), role).not.toContain("Import from Roof Layer Studio…");
    expect(bag({ data: data({ head: { ...head, status: "retired" } }) }).kitFrTrack).toMatchObject([{}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, { word: "Here now", fact: "retired" }]);
  });

  it("builds the frame's values alone, with no strip buttons that have no sheet", () => {
    const f = frameValues({ jobId: JOB, jobNumber: "P-1", address: null, sub: [], step: { id: "leads", label: "Leads" }, accountable: null, next: null, due: null, today: null, mayOpen: () => true, moreOpen: true, moreToggle: () => {}, moreItems: [], menuKey: () => {} });
    expect(f).toMatchObject({ kitFrTitle: "Property without an address", kitFrCanStrip: false, kitFrHasMore: false, kitFrMoreX: "true", kitOn: { FRMORE: true } });
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const files = ["app/pages/project/overview/bag.ts", "app/pages/project/overview/data.ts", "app/pages/project/overview/Overview.tsx", "app/shell/ProjectFrame.tsx"];
    const found = new Set<string>();
    for (const f of files) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(80);
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] !== w && !Object.values(en).includes(w)) bad.push(`en: ${w}`);
      if ((en as Record<string, string>)[k] === w && !(es as Record<string, string>)[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("attaching a model file (both stores)", () => {
  const file = { name: "house.png", type: "image/png", size: 16, arrayBuffer: async () => new Uint8Array(16).buffer };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("sends the bytes in the POST when the server wants them (the disk store)", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return calls.length === 1 ? json(400, { error: "invalid", message: "Send the model file's bytes as image/png, image/jpeg or image/webp." }) : json(201, { modelFile: { id: "m" }, created: true });
    }) as unknown as typeof fetch;
    const r = await attachModel(file, JOB, f);
    expect(r.ok).toBe(true);
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([["POST", `/api/projects/${JOB}/model-file`], ["POST", `/api/projects/${JOB}/model-file`]]);
    expect((calls[1]!.init.headers as Record<string, string>)["content-type"]).toBe("image/png");
    expect(calls[1]!.init.body).toBeInstanceOf(ArrayBuffer);
  });

  it("puts the file to the upload link and confirms it (the S3 store)", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (calls.length === 1) return json(200, { upload: { method: "PUT", url: "https://bucket.example/obj", headers: { "x-amz-checksum-sha256": "abc" }, contentLength: 16, expiresAt: "2026-12-10T00:00:00Z" }, created: false });
      if (calls.length === 2) return new Response(null, { status: 200 });
      return json(201, { modelFile: { id: "m" }, created: true });
    }) as unknown as typeof fetch;
    expect((await attachModel(file, JOB, f)).ok).toBe(true);
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([["POST", `/api/projects/${JOB}/model-file`], ["PUT", "https://bucket.example/obj"], ["POST", `/api/projects/${JOB}/model-file/confirm`]]);
    expect(calls[1]!.init.headers).toEqual({ "x-amz-checksum-sha256": "abc" });
  });

  it("shows the server's refusal (a project manager gets 403) and refuses a non-image before any call", async () => {
    const f = (async () => json(403, { error: "forbidden", message: "Only the Owner or an Admin attaches a model file." })) as unknown as typeof fetch;
    expect(await attachModel(file, JOB, f)).toMatchObject({ ok: false, status: 403, message: "Only the Owner or an Admin attaches a model file." });
    const never = (async () => { throw new Error("no call"); }) as unknown as typeof fetch;
    expect(await attachModel({ ...file, type: "application/pdf" }, JOB, never)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("adding a file and retiring a job", () => {
  it("posts a file with its kind header and an idempotency key, and refuses a type the route does not take", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const f = (async (url: string, init: RequestInit) => ((seen = { url, init }), new Response(JSON.stringify({ document: { id: "d" } }), { status: 201 }))) as unknown as typeof fetch;
    const pdf = { name: "permit.pdf", type: "application/pdf", arrayBuffer: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]).buffer };
    expect((await addJobFile(pdf, "insurance_paper", JOB, f)).ok).toBe(true);
    const h = seen!.init.headers as Record<string, string>;
    expect(seen!.url).toBe(`/api/projects/${JOB}/job-documents`);
    expect(h["x-rooftec-kind"]).toBe("insurance_paper");
    expect(h["x-rooftec-file-name"]).toBe(encodeURIComponent(pdf.name));
    expect(h["x-rooftec-idempotency-key"]!.length).toBeGreaterThanOrEqual(8);
    expect(h["content-type"]).toBe("application/pdf");
    expect(await addJobFile({ ...pdf, type: "image/webp" }, "permit", JOB, f)).toMatchObject({ ok: false, status: 400 });
  });

  it("carries a stale retire's who and when through, and the executed-agreement message as the server words it", async () => {
    const stale = (async () => new Response(JSON.stringify({ error: "stale_revision", message: "x", details: { changedBy: "Wren Tester", changedAt: "2026-12-10T15:09:00.000Z" } }), { status: 409 })) as unknown as typeof fetch;
    expect(await retireJob(JOB, "duplicate", 1, stale)).toMatchObject({ ok: false, status: 409, code: "stale_revision", details: { changedBy: "Wren Tester", changedAt: "2026-12-10T15:09:00.000Z" } });
    const exec = (async () => new Response(JSON.stringify({ error: "agreement_executed", message: "This job has an executed agreement, so it cannot be retired. Cancel the agreement first." }), { status: 409 })) as unknown as typeof fetch;
    expect(await retireJob(JOB, "duplicate", 1, exec)).toMatchObject({ ok: false, status: 409, code: "agreement_executed", message: "This job has an executed agreement, so it cannot be retired. Cancel the agreement first." });
  });

  it("draws the reason dialog with the eight reasons and no alert at first", () => {
    const html = renderToString(createElement(RetireDialog, { jobNumber: "P-1001", reasons: [["duplicate", "Duplicate"], ["other", "Other"]], revision: 1, retire: async () => ({ kind: "ok" as const }), latest: async () => 2, onClose: () => {}, onDone: () => {} }));
    expect(html).toContain("Retire the job P-1001");
    expect(html).toContain('data-kit-reason="duplicate"');
    expect(html).not.toContain("kit-alert");
  });
});

describe("the page's first render does not depend on the clock", () => {
  afterEach(() => vi.useRealTimers());
  const html = (at: string) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at));
    return renderToString(createElement(StaticRouter, { location: `/projects/${JOB}` }, createElement(Overview, { office: {}, jobId: JOB, userId: "u", role: "owner_admin", timeZone: "America/Chicago" })));
  };
  it("is the same markup a minute apart, a day apart and a month apart, and shows only the loading line", () => {
    const a = html("2026-12-10T18:05:59Z");
    expect(html("2026-12-10T18:06:00Z")).toBe(a);
    expect(html("2026-12-11T18:06:00Z")).toBe(a);
    expect(html("2027-01-10T18:06:00Z")).toBe(a);
    expect(a.replace(/<[^>]*>/g, " ")).toContain("Loading the job");
    expect(a).not.toMatch(/kit-fr|Lindgren|Kestrel/);
  });
});
