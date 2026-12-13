import { describe, expect, it, vi } from "vitest";

import { pipelineBag, type InquiryIn, type PipelineInput, type PipelineRowIn } from "../../app/pages/pipeline/bag";
import { jobLeadRow, oppRow, visitText, waitRed, waitText } from "../../app/pages/pipeline/leads";
import { DROP_STEP, lockText, mayMoveFrom, mayRetire, moveMay, moveSteps, staysOpenLines } from "../../app/pages/pipeline/moves";
import { moveSheetBag, reasonErrs, reasonSheetBag, retireKeyOf, RETIRE_LABELS } from "../../app/pages/pipeline/sheets";
import type { PipelineListBody } from "../../server/pipeline";

// A27b: the Pipeline's board, lead work list, row menu, move preview and sheet values, as pure functions. What a move writes is the domain's
// (tests/unit/moves.test.ts) and the server's (tests/integration/a27b-pipeline.test.ts); this file checks what the page shows and asks.
const row = (n: number, o: Partial<PipelineRowIn> = {}): PipelineRowIn => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`, jobNumber: `P-10${String(n).padStart(2, "0")}`, address: `${n} Test St`, unit: null, city: "Sioux Falls", customer: `Customer ${n}`,
  workType: "re_roof", step: "quote", nextAction: "Call back", nextActionDue: "2026-12-20", accountableUserId: "u-1", lastActivityAt: "2026-12-10T15:30:00Z", moveRevision: 4,
  flags: { mine: false, wait: false, overdue: false, held: false }, contractCents: 1000000, contractWord: "$10,000.00 contract", ...o,
});
const groups: PipelineListBody["steps"]["groups"] = [
  { key: "leads", label: "Leads", now: 3, steps: [{ step: "opportunity-leads", jobs: 1 }, { step: "leads", jobs: 1 }, { step: "inspection", jobs: 1 }] },
  { key: "bids", label: "Bids", now: 1, steps: [{ step: "quote", jobs: 1 }, { step: "proposal", jobs: 0 }] },
  { key: "agreement", label: "Agreement", now: 0, steps: [{ step: "agreement", jobs: 0 }] },
  { key: "install", label: "Install", now: 1, steps: [{ step: "materials", jobs: 1 }, { step: "install", jobs: 0 }] },
  { key: "closeout", label: "Closeout", now: 1, steps: [{ step: "closeout", jobs: 0 }, { step: "paid", jobs: 0 }, { step: "follow-up", jobs: 1 }] },
  { key: "lost-dead", label: "Lost & Dead", now: 1, steps: [{ step: "lost-dead", jobs: 1 }] },
];
const open = (rows: PipelineRowIn[]): PipelineListBody => ({ rows, steps: { groups }, chips: { all: rows.length, mine: 0, wait: 0, overdue: 0, held: 0 }, today: "2026-12-10" });
const inquiry = (n: number, wait: number | null, o: Partial<InquiryIn> = {}): InquiryIn => ({ id: `q-${n}`, addressLine: `${n} Storm Ave`, city: "Brandon", sourceKind: "storm_opportunity", inquiryReceivedAt: "2026-12-10T14:00:00Z", waitBusinessMinutes: wait, ...o });
const now = new Date("2026-12-10T16:00:00Z");
const base = { chip: "all", sort: "last", step: "", hl: "", now } as const;

const openRows = [row(1), row(2, { step: "leads", lastContactAt: "2026-12-09T15:00:00Z", nextVisitAt: "2026-12-14T22:00:00Z" }), row(3, { step: "materials" }), row(4, { step: "inspection", lastContactAt: null, nextVisitAt: null })];
const retired = [row(5, { step: "lost-dead" }), row(6, { step: "follow-up" })];
const boardIn = (role: string, o: Partial<PipelineInput> = {}): PipelineInput => ({
  ...base, view: "board", role, data: open(openRows), board: open(openRows), archive: open(retired), inquiries: [inquiry(1, 12), inquiry(2, 45), inquiry(3, null)], ...o,
});

describe("who may move and retire (the server's gates, read here to show the right controls)", () => {
  it("the Owner/Admin and the Project manager move any step; the General contractor only Materials to Closeout; Sales and Crew none", () => {
    expect(["owner_admin", "project_manager", "general_contractor", "estimator", "crew", undefined].map(moveMay)).toEqual(["all", "all", "back", "none", "none", "none"]);
    expect(mayMoveFrom("general_contractor", "install")).toBe(true);
    expect(mayMoveFrom("general_contractor", "quote")).toBe(false);
    expect(mayMoveFrom("owner_admin", "quote")).toBe(true);
    expect(mayMoveFrom("estimator", "leads")).toBe(false);
    expect([mayRetire("owner_admin"), mayRetire("project_manager"), mayRetire("general_contractor"), mayRetire("estimator")]).toEqual([true, true, false, false]);
  });

  it("a drop lands on the column's first reachable step, and Lost & Dead is a retire", () => {
    expect(DROP_STEP).toEqual({ leads: "leads", bids: "quote", agreement: "agreement", install: "materials", closeout: "closeout", "lost-dead": null });
  });
});

describe("the Move sheet's step list (the design's P-23)", () => {
  const stages = { lead: "done", inspection: "done", quote: "in_progress", agreement: "not_started" } as const;
  const preview = { stages: { ...stages }, retiredReason: null };
  it("locks the steps the domain refuses, with a reason, and leaves the reachable ones open", () => {
    const locks = (role: string) => Object.fromEntries(moveSteps(role, "quote", "", preview, () => {}).map((s) => [s.id, s.lockText]));
    const o = locks("owner_admin");
    expect(o["opportunity-leads"]).toBe("Not a step to move to.");
    expect(o.proposal).toBe("Issue the quote from the Quote tab.");
    expect(o.paid).toBe("Follows the payments.");
    expect(o["follow-up"]).toBe("Follows the closeout.");
    expect(o["lost-dead"]).toBe("Use Retire.");
    // Inspection is done in this job, so going back to Leads would reset it: the domain names the stage.
    expect(o.leads).toBe("Would reset the Inspection stage.");
    expect([o.inspection, o.agreement, o.materials, o.install, o.closeout, o.quote]).toEqual(["", "", "", "", "", ""]);
  });
  it("the General contractor is locked out of every step but Materials, Install and Closeout, and out of any job not at one of them", () => {
    const at = (cur: string) => moveSteps("general_contractor", cur, "", null, () => {}).filter((s) => !s.lock && s.id !== cur).map((s) => s.id);
    expect(at("install")).toEqual(["materials", "closeout"]);
    expect(at("quote")).toEqual([]);
    expect(lockText("general_contractor", "install", "quote", null)).toBe("You move a job only between Materials, Install and Closeout.");
    expect(lockText("crew", "quote", "agreement", null)).toMatch(/Owner, an Admin or the Project manager/);
  });
  it("a step that would reset a done stage names the stage; a retired job locks every step", () => {
    const done = { stages: { lead: "done", inspection: "done", quote: "done", agreement: "done", materials: "in_progress" }, retiredReason: null } as const;
    expect(lockText("owner_admin", "materials", "inspection", { stages: { ...done.stages }, retiredReason: null })).toBe("Would reset the Quote stage.");
    expect(lockText("owner_admin", "quote", "agreement", { stages: {}, retiredReason: "no_response" })).toBe("Restore it first.");
  });
  it("what stays open lists the earlier stages that are not done; it is empty when the job could not be read", () => {
    expect(staysOpenLines(preview, "materials")).toEqual(["Quote is not done.", "Agreement is not done."]);
    expect(staysOpenLines(null, "materials")).toEqual([]);
    expect(staysOpenLines(preview, "proposal")).toEqual([]);
  });
  it("what stays open also lists an in-progress stage a move back puts back to not started", () => {
    const at = { stages: { lead: "done", inspection: "done", quote: "done", agreement: "done", materials: "done", install: "in_progress" }, retiredReason: null } as const;
    expect(staysOpenLines({ ...at, stages: { ...at.stages } }, "materials")).toEqual(["Goes back to not started: Install"]);
    // Forward writes (a stage started) are not listed as open work.
    expect(staysOpenLines({ stages: { lead: "done", inspection: "done", quote: "done", agreement: "done" }, retiredReason: null }, "install")).toEqual(["Materials is not done."]);
    const b = moveSheetBag({ job: "P-1001", role: "owner_admin", current: "install", chosen: "materials", preview: { ...at, stages: { ...at.stages } }, previewFailed: false, err: "", busy: false, pick: () => {}, save: () => {} });
    expect(b.kitM.blockers).toEqual([{ t: "Goes back to not started: Install" }]);
  });
});

describe("the sheets' values", () => {
  it("P-23: the keys the sheet reads, the title, the busy label, and the server's refusal in the step's own error line", () => {
    const save = vi.fn();
    const b = moveSheetBag({ job: "P-1001", role: "owner_admin", current: "quote", chosen: "agreement", preview: { stages: { lead: "done", quote: "in_progress" }, retiredReason: null }, previewFailed: false, err: "", busy: false, pick: () => {}, save });
    expect(b).toMatchObject({ kitSheetS: true, kitSheetId: "P-23", kitSheetTitle: "Move P-1001 to a step", kitOn: { P23: true }, kitBusy: false, kitStale: false, kitErr: { step: "" } });
    expect(b.kitM.steps).toHaveLength(12);
    expect(b.kitM.steps.find((s: any) => s.id === "quote").label).toBe("Quote (now)");
    expect(b.kitM.hasBlockers).toBe(true);
    expect(b.kitM.label).toBe("Move");
    b.kitMSave();
    expect(save).toHaveBeenCalledOnce();
    const busy = moveSheetBag({ job: "P-1001", role: "owner_admin", current: "quote", chosen: "agreement", preview: null, previewFailed: true, err: "A record keeps this job at Proposal.", busy: true, pick: () => {}, save });
    expect(busy).toMatchObject({ kitBusy: true, kitErr: { step: "A record keeps this job at Proposal." }, kitStale: false });
    expect(busy.kitM.label).toBe("Moving…");
    expect(busy.kitM.missing).toMatch(/could not be read/);
    expect(busy.kitM.hasBlockers).toBe(false);
  });
  it("K6: Retire offers the stored reasons and needs one; Restore needs words; the typed words are not claimed to be kept for Retire", () => {
    expect(RETIRE_LABELS).toContain("No response");
    expect(retireKeyOf("No response")).toBe("no_response");
    expect(retireKeyOf("Out of our area")).toBe("out_of_area");
    expect(retireKeyOf("a made-up reason")).toBeUndefined();
    expect(reasonErrs("retire", { list: "", text: "" })).toEqual({ list: "Choose a reason." });
    expect(reasonErrs("retire", { list: "Duplicate", text: "" })).toEqual({});
    expect(reasonErrs("restore", { list: "", text: "  " })).toEqual({ text: "Enter a reason." });
    expect(reasonErrs("restore", { list: "", text: "Customer called back" })).toEqual({});
    const r = reasonSheetBag({ kind: "retire", job: "P-1001", list: "", text: "", err: { list: "Choose a reason." }, msg: "", busy: false, pick: () => {}, type: () => {}, confirm: () => {} });
    expect(r).toMatchObject({ kitSheetK: true, kitSheetId: "K6", kitSheetTitle: "Retire P-1001", kitOn: { K6: true }, kitErr: { list: "Choose a reason." }, kitStale: false });
    expect(r.kitR.hasList).toBe(true);
    expect(r.kitR.hint).toMatch(/not kept/);
    const s = reasonSheetBag({ kind: "restore", job: "P-1005", list: "", text: "x", err: {}, msg: "", busy: true, pick: () => {}, type: () => {}, confirm: () => {} });
    expect(s).toMatchObject({ kitSheetTitle: "Restore P-1005", kitOffHold: true });
    expect(s.kitR.hasList).toBe(false);
  });
});

describe("opportunity leads and lead jobs", () => {
  it("a wait that is not known reads unknown, never 0; over 30 business minutes is flagged, 30 is not", () => {
    expect(waitText(null)).toBe("unknown");
    expect(waitText(Number.NaN)).toBe("unknown");
    expect(waitText(0)).toBe("Waiting 0 min");
    expect(waitText(12)).toBe("Waiting 12 min");
    expect(waitText(65)).toBe("Waiting 1 h 5 min");
    expect(waitText(120)).toBe("Waiting 2 h");
    expect([waitRed(null), waitRed(30), waitRed(31)]).toEqual([false, false, true]);
  });
  it("an inquiry row offers File only with lead.create, never Log call, Text or Book visit, and has no last contact or next visit on record", () => {
    const withFile = oppRow(inquiry(1, 45), () => {});
    expect(withFile).toMatchObject({ isOpp: true, isJob: false, canFile: true, act: false, canText: false, red: true, timer: true, waitCls: "pg-wt is-red", last: "Not recorded", visit: "Not recorded", source: "Storm" });
    expect(oppRow(inquiry(1, 45), null)).toMatchObject({ canFile: false, act: false });
    const unknown = oppRow(inquiry(3, null), null);
    expect(unknown).toMatchObject({ wait: "unknown", timer: false, noTimer: true, red: false });
  });
  it("a lead job shows its last contact and next visit from the row, 'None logged' and 'None booked' when there are none, and offers Open only", () => {
    const p = { now, zone: "America/Chicago", go: "/projects/x", lead: "2 Test St", acc: "You", ini: "GA", avs: "" };
    const got = jobLeadRow(row(2, { step: "leads", lastContactAt: "2026-12-09T15:00:00Z", nextVisitAt: "2026-12-14T22:00:00Z" }), p);
    expect(got).toMatchObject({ isJob: true, isOpp: false, act: false, canFile: false, canText: false, last: "Wed", source: "unknown", wait: "unknown" });
    expect(visitText("2026-12-14T22:00:00Z", "America/Chicago")).toMatch(/Mon, Dec 14, 4:00 pm/);
    expect(visitText("nope")).toBe("");
    expect(jobLeadRow(row(4, { step: "inspection", lastContactAt: null, nextVisitAt: null }), p)).toMatchObject({ last: "None logged", visit: "None booked" });
  });
});

describe("the board", () => {
  it("six columns by stage group; every job and the opportunity leads sit in their column, retired jobs in the last two", () => {
    const b = pipelineBag(boardIn("owner_admin"));
    expect(b).toMatchObject({ pgSegOn: true, pgBoardOn: "true", pgBoardShow: true, pgListOn: "false", pgListCls: " is-boardon", pgChipsOn: false, pgJobsTitle: "Jobs by stage" });
    expect(b.pgCols.map((c: any) => [c.id, c.cards.map((k: any) => k.id), c.opps.length, c.n])).toEqual([
      ["leads", ["P-1002", "P-1004"], 3, 5], ["bids", ["P-1001"], 0, 1], ["agreement", [], 0, 0], ["install", ["P-1003"], 0, 1], ["closeout", ["P-1006"], 0, 1], ["lost-dead", ["P-1005"], 0, 1],
    ]);
    expect(b.pgCols.map((c: any) => c.none)).toEqual([false, false, true, false, false, false]);
  });
  it("a card drags only for a role that may move it; a retired card has Restore, not Move", () => {
    const cardsOf = (role: string) => pipelineBag(boardIn(role)).pgCols.flatMap((c: any) => c.cards) as any[];
    expect(cardsOf("owner_admin").filter((k) => k.drag === "true").map((k) => k.id)).toEqual(["P-1002", "P-1004", "P-1001", "P-1003"]);
    expect(cardsOf("general_contractor").filter((k) => k.canMove).map((k) => k.id)).toEqual(["P-1003"]);
    expect(cardsOf("estimator").some((k) => k.canMove)).toBe(false);
    const lost = cardsOf("owner_admin").find((k) => k.id === "P-1005");
    expect(lost).toMatchObject({ lost: true, restoreOn: true, canMove: false, drag: "false", live: false });
    expect(cardsOf("general_contractor").find((k) => k.id === "P-1005")).toMatchObject({ restoreOn: false });
  });
  it("a drop only asks: it reports the job and the column and moves nothing itself; a drag over a column needs a drag in progress", () => {
    const dragStart = vi.fn(), drop = vi.fn(), over = vi.fn(), end = vi.fn(), say = vi.fn();
    const act = { dragStart, drop, dragOver: over, dragEnd: end, say };
    const idle = pipelineBag(boardIn("owner_admin", { act }));
    const prevent = vi.fn();
    idle.pgCols[1].dragOver({ preventDefault: prevent });
    expect(prevent).not.toHaveBeenCalled();
    const live = pipelineBag(boardIn("owner_admin", { act, drag: { id: row(1).id, over: "" } }));
    live.pgCols[1].dragOver({ preventDefault: prevent });
    expect(prevent).toHaveBeenCalledOnce();
    expect(over).toHaveBeenCalledWith("bids");
    live.pgCols[3].drop({ preventDefault: prevent });
    expect(drop).toHaveBeenCalledWith("install");
    live.pgDragEnd();
    expect(end).toHaveBeenCalledOnce();
    live.pgCols[1].cards[0].dragStart({});
    expect(dragStart).toHaveBeenCalledWith(row(1).id);
    expect(pipelineBag(boardIn("owner_admin", { act, drag: { id: row(1).id, over: "install" } })).pgCols[3].over).toBe(" is-over");
  });
  it("until the open jobs and the retired jobs are both read the board is not drawn (loading), and a failure is 'cannot be shown', never an empty board", () => {
    expect(pipelineBag(boardIn("owner_admin", { archive: "loading" }))).toMatchObject({ pgBoardShow: false, pgLoading: true, pgReady: false, pgCols: [] });
    expect(pipelineBag(boardIn("owner_admin", { board: "unavailable" }))).toMatchObject({ pgBoardShow: false, pgUnavailable: true, pgReady: false });
  });
  it("opportunity leads: a role without lead.create sees no opportunity cards and no File button; the column count stays a dash while they load", () => {
    const denied = pipelineBag(boardIn("project_manager", { inquiries: "denied" }));
    expect(denied.pgCols[0].opps).toEqual([]);
    expect(denied.pgCols[0].n).toBe(2);
    const loading = pipelineBag(boardIn("owner_admin", { inquiries: "loading" }));
    expect(loading.pgCols[0].n).toBe("–");
    expect(loading.pgCols[0].none).toBe(false);
    const full = pipelineBag(boardIn("owner_admin", { act: { file: vi.fn() } }));
    expect(full.pgCols[0].opps.map((o: any) => [o.wait, o.timer, o.red, o.canFile])).toEqual([["Waiting 12 min", true, false, true], ["Waiting 45 min", true, true, true], ["unknown", false, false, true]]);
  });
});

describe("the lead work list", () => {
  const leads = (step: string, o: Partial<PipelineInput> = {}) => pipelineBag({ ...base, role: "owner_admin", step, hl: "leads", data: open(openRows.filter((r) => r.step === step)), inquiries: [inquiry(1, 12), inquiry(2, 45), inquiry(3, null)], ...o });
  it("Opportunity Leads lists the inquiries with their waits; File is offered, Log call and Book visit are not", () => {
    const b = leads("opportunity-leads");
    expect(b).toMatchObject({ pgLeadOn: true, pgPlainOn: false, pgLeadEmpty: false, pgJobsSub: "3 leads in Opportunity Leads" });
    expect(b.pgLeadRows.map((l: any) => [l.wait, l.red, l.canFile, l.act])).toEqual([["Waiting 12 min", false, true, false], ["Waiting 45 min", true, true, false], ["unknown", false, true, false]]);
  });
  it("a role without lead.create sees 'not shown for your role', never an empty list", () => {
    const b = leads("opportunity-leads", { inquiries: "denied" });
    expect(b).toMatchObject({ pgLeadOn: false, pgPlainOn: true, pgEmpty: true, pgEmptyText: "The opportunity leads are not shown for your role." });
    expect(leads("opportunity-leads", { inquiries: "unavailable" }).pgEmptyText).toMatch(/cannot be shown right now. That is not the same as none/);
    expect(leads("opportunity-leads", { inquiries: "loading" }).pgEmptyText).toBe("Loading the opportunity leads…");
    expect(leads("opportunity-leads", { inquiries: [] })).toMatchObject({ pgLeadOn: true, pgLeadEmpty: true });
  });
  it("the Leads and Inspection steps list their jobs with last contact and next visit", () => {
    const b = leads("leads", { act: {} });
    expect(b).toMatchObject({ pgLeadOn: true, pgPlainOn: false, pgJobsSub: "1 lead in Leads", pgRows: [] });
    expect(b.pgLeadRows[0]).toMatchObject({ isJob: true, id: "P-1002", last: "Wed", act: false });
    expect(b.pgLeadRows[0].visit).toMatch(/Dec 14, 4:00 pm/);
    expect(leads("inspection").pgLeadRows[0]).toMatchObject({ last: "None logged", visit: "None booked" });
  });
});

describe("the Archive: Follow Up and Lost & Dead list their jobs", () => {
  it("Lost & Dead lists the retired jobs, with Restore for the Owner and the Project manager only", () => {
    const at = (role: string, step = "lost-dead") => pipelineBag({ ...base, role, step, hl: "lost-dead", data: open([]), archive: open(retired) });
    const o = at("owner_admin");
    expect(o).toMatchObject({ pgEmpty: false, pgJobsSub: "1 retired", pgLostOn: true });
    expect(o.pgRows.map((r: any) => [r.id, r.lost, r.restoreOn, r.menu, r.live, r.hasMoney])).toEqual([["P-1005", true, true, false, false, false]]);
    expect(at("general_contractor").pgRows[0].restoreOn).toBe(false);
    expect(at("project_manager").pgRows[0].restoreOn).toBe(true);
    expect(at("owner_admin", "follow-up").pgRows.map((r: any) => r.id)).toEqual(["P-1006"]);
  });
  it("a retired job's reason is not on the list's row, and the row says where it is instead of making one up", () => {
    const r = pipelineBag({ ...base, role: "owner_admin", step: "lost-dead", hl: "lost-dead", data: open([]), archive: open(retired) }).pgRows[0];
    expect(r.why).toBe("The reason is on the job's page.");
    expect(r.next).toBe("Retired");
  });
});

describe("the row menu", () => {
  const menuIn = (role: string, id: string) => pipelineBag({ ...base, role, data: open(openRows), rowMenu: { id, right: 400, top: 200 } });
  it("opens with the job's own items: Open, the next-action item (an Open of the job), Move to step, Retire; Log a call is off", () => {
    const b = menuIn("owner_admin", row(1).id);
    expect(b.shp.PGROW).toBe(true);
    expect(b.pgRm).toMatchObject({ id: "P-1001", title: "Actions for P-1001", go: `/projects/${row(1).id}`, canLog: false, retire: true, cancel: false });
    expect(b.pgRowAnch).toBe("left:400px;top:200px;transform:translateX(-100%)");
    expect(b.pgRm.label26).not.toMatch(/Carson|person, next action or due/);
    expect(b.pgRows.find((r: any) => r.id === "P-1001").menuX).toBe("true");
  });
  it("its buttons ask the page for the job's id: Move to step, Retire and the next action", () => {
    const moveTo = vi.fn(), retire = vi.fn(), nextAction = vi.fn(), rowMenu = vi.fn();
    const b = pipelineBag({ ...base, role: "owner_admin", data: open(openRows), rowMenu: { id: row(1).id, right: 400, top: 200 }, act: { moveTo, retire, nextAction, rowMenu } });
    b.pgRmMove("e1");
    b.pgRmRetire("e2");
    b.pgRmNext();
    expect(moveTo).toHaveBeenCalledWith(row(1).id, "e1");
    expect(retire).toHaveBeenCalledWith(row(1).id, "e2");
    expect(nextAction).toHaveBeenCalledWith(row(1).id);
    b.pgRows[0].menuGo({ currentTarget: null });
    expect(rowMenu).toHaveBeenCalledWith(row(1).id, { currentTarget: null });
  });
  it("the General contractor's menu is for the jobs he may move, and has no Retire; Sales have no menu", () => {
    const gc = menuIn("general_contractor", row(3).id);
    expect(gc.pgRm.retire).toBe(false);
    expect(gc.pgRows.map((r: any) => [r.id, r.menu])).toEqual([["P-1001", false], ["P-1002", false], ["P-1003", true], ["P-1004", false]]);
    expect(menuIn("estimator", row(1).id).pgRows.some((r: any) => r.menu)).toBe(false);
  });
});
