import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { type Actions, NO_ACTIONS, NO_UI, productionBag, type ProductionInput } from "../../app/pages/project/production/bag";
import { type EntryView, LOADING, type PageData, type ReadinessBody, type WorkOrderView } from "../../app/pages/project/production/data";
import type { UiState } from "../../app/pages/project/production/ui";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Production";

// A36a-1 screen, ticket 2: which role gets which control, what each control opens, and the sheets' own keys. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AT = "2026-12-10T18:00:00.000Z";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const entry = (over: Partial<EntryView>): EntryView => ({
  id: "e1", kind: "install", startsOn: "2026-12-14", endsOn: "2026-12-15", status: "tentative", crewMemberId: "cm1", supersedesId: null, rescheduleReason: null, moveGroup: null,
  confirmationNote: null, confirmationDocumentId: null, createdBy: "u1", createdAt: AT, isHead: true, crewMemberName: "Pat Crew", createdByName: "Wren Tester", ...over,
});
const fact = (line: string) => ({ line, status: "ready" as const, code: "ok", source: null, nextAction: null });
const LINES = ["agreement", "pre_start_payment", "materials", "permits_holds", "crew", "crew_documents", "schedule", "site_weather_safety"];
const READY: ReadinessBody = { facts: LINES.map(fact), allowed: { ok: true }, factsSha256: "ab".repeat(32), current: { agreementId: "a1", contractVersionId: "cv-2", workOrderVersionId: "w2", scheduleEntryId: "e1" }, signoffs: [], changedSinceSignoff: [] };
const wo = (over: Partial<WorkOrderView> = {}): WorkOrderView => ({
  id: "w2", number: 2, content: { number: 2, contractVersionNumber: 2, property: "700 Dash Test Ave", sections: [], materials: [], dates: { startsOn: null, endsOn: null }, notes: [] },
  createdAt: AT, createdBy: "u1", createdByName: "Wren Tester", contractVersionId: "cv-2", isHead: true, decisions: [], ...over,
});
const data = (over: Partial<PageData> = {}): PageData => ({
  ...LOADING, head, overview: "denied", levels: { production: "full", payments: "full" }, access: [{ area: "production", level: "full" }], readiness: READY,
  schedule: { entries: [entry({}), entry({ id: "d1", kind: "delivery", crewMemberId: null, crewMemberName: null })], heads: { install: "e1", delivery: "d1" } },
  workOrders: { headId: "w2", workOrders: [wo()] }, workDays: { proposals: [] }, crew: { assigned: [], available: [{ userId: "c2", name: "Sam Crew" }] }, assignedToMe: null, readAt: null, ...over,
});
const live = (role: string, extra: Partial<PageData> = {}, more: Partial<ProductionInput> = {}) =>
  productionBag({ jobId: JOB, role: role as never, data: data(extra), now: null, online: true, act: NO_ACTIONS, ...more });
const NO_DELIVERY = { schedule: { entries: [entry({})], heads: { install: "e1", delivery: null } } };

/** Every control of part 1's sheets, as the bag draws it. */
const controls = (v: Record<string, unknown>) => ({
  sign: v.pgSignBtn, wo: v.pgWoPub, add: v.pgEntAdd, propose: v.pgWdAsk, withdraw: v.pgWdDrop, decide: v.pgDecRec, answer: v.pgGcAnswer,
  entry: (v.pgEnts as Array<{ acts: boolean }>).some((e) => e.acts),
});
const NONE = { sign: false, wo: false, add: false, propose: false, withdraw: false, decide: false, answer: false, entry: false };
const ME = { userId: "u3", name: "Gil Contractor" };

describe("who gets which control", () => {
  it("the Owner or an Admin gets every office control, and no General contractor's", () => {
    expect(controls(live("owner_admin", NO_DELIVERY))).toEqual({ ...NONE, sign: true, wo: true, add: true, decide: true, entry: true });
  });

  it("the Project manager signs off and assigns crew, and writes nothing else", () => {
    expect(controls(live("project_manager", NO_DELIVERY))).toEqual({ ...NONE, sign: true });
  });

  it("Sales get none, until the readiness grant (read from /api/me) adds the sign-off", () => {
    expect(controls(live("estimator", NO_DELIVERY))).toEqual(NONE);
    expect(controls(live("estimator", { ...NO_DELIVERY, readinessGrant: false }))).toEqual(NONE);
    expect(controls(live("estimator", { ...NO_DELIVERY, readinessGrant: true }))).toEqual({ ...NONE, sign: true });
  });

  it("the General contractor assigned to the job gets the writes the count rule allows, and signs off", () => {
    const v = live("general_contractor", { ...NO_DELIVERY, assignedToMe: true, generalContractors: 2 }, { me: ME });
    expect(controls(v)).toEqual({ ...NONE, sign: true, wo: true, add: true, propose: true, entry: true });
  });

  it("a General contractor on a job that is not his, with two in the company, gets none", () => {
    for (const unread of [{ assignedToMe: false, generalContractors: 2 }, { assignedToMe: false, generalContractors: null }]) {
      const v = live("general_contractor", { ...NO_DELIVERY, ...unread }, { me: ME });
      expect(controls(v)).toEqual(NONE);
      expect(v.pgSignNone).toBe(true);
    }
  });

  it("the only General contractor of the company writes on any job, but signs off only on one assigned to him", () => {
    const v = live("general_contractor", { ...NO_DELIVERY, assignedToMe: false, generalContractors: 1 }, { me: ME });
    expect(controls(v)).toEqual({ ...NONE, wo: true, add: true, propose: true, entry: true });
  });

  it("assigning crew (crew.assign) is for the Owner or an Admin, the Project manager and a General contractor the count rule lets write, while nothing is assigned", () => {
    const bare = { schedule: { entries: [entry({ crewMemberId: null, crewMemberName: null })], heads: { install: "e1", delivery: null } } };
    const crew = (r: string, extra: Partial<PageData> = {}) => live(r, { ...bare, ...extra }, { me: ME }).pgCrewAssign;
    expect([crew("owner_admin"), crew("project_manager")]).toEqual([true, true]);
    expect(crew("general_contractor", { assignedToMe: true, generalContractors: 2 })).toBe(true);
    expect([crew("estimator"), crew("crew"), crew("general_contractor", { assignedToMe: false, generalContractors: 2 })]).toEqual([false, false, false]);
    expect(crew("owner_admin", { crew: { assigned: [], available: [] } })).toBe(false);
  });

  it("a sheet never opens for a person without the control: Crew and a role the access cut get nothing to press", () => {
    expect(controls(live("crew", NO_DELIVERY))).toEqual(NONE);
  });
});

describe("what the controls open", () => {
  const opened: Array<[string, unknown]> = [];
  const act: Actions = { ...NO_ACTIONS, open: (s, init) => opened.push([s, init]), withdraw: (id) => opened.push(["withdraw", id]), endCrew: (u) => opened.push(["endCrew", u]) };
  const call = (v: Record<string, unknown>, k: string) => (v[k] as () => void)();

  it("opens each sheet with what it needs", () => {
    opened.length = 0;
    const v = live("owner_admin", NO_DELIVERY, { act });
    call(v, "pgSignGo");
    call(v, "pgWoGo");
    call(v, "pgAddGo");
    call(v, "pgDecGo");
    const bare = live("owner_admin", { schedule: { entries: [entry({ crewMemberId: null, crewMemberName: null })], heads: { install: "e1", delivery: null } } }, { act });
    call(bare, "pgAssignGo");
    const e = (v.pgEnts as Array<{ confirm: () => void; move: () => void }>)[0]!;
    e.confirm();
    e.move();
    expect(opened).toEqual([
      ["sign", { sha: "ab".repeat(32) }], ["wo", { f: {} }], ["ent", { mode: "add", f: { stat: "tentative" } }], ["dec", { f: {} }], ["crew", { f: {} }],
      ["ent", { mode: "confirm", entId: "e1", f: {} }], ["move", { entId: "e1", f: {} }],
    ]);
  });

  it("the General contractor's Accept and Decline open the decision sheet with the answer chosen; withdraw and end go straight to the page's press", () => {
    opened.length = 0;
    const g = live("general_contractor", { assignedToMe: true, generalContractors: 1, crewRecords: [{ id: "cm1", displayName: "Gil", userId: "u3" }], workDays: { proposals: [{ id: "p1", day: "2026-12-11", note: null, status: "open", proposedBy: "u3", proposedAt: AT, decidedAt: null, reason: null, workDayId: null, revision: 1 }] }, crew: { assigned: [{ userId: "c1", name: "Pat Crew", assignedAt: AT }], available: [] } }, { act, me: ME });
    call(g, "pgAccGo");
    call(g, "pgDecl");
    call(g, "pgWdDropGo");
    call(g, "pgEndGo");
    expect(opened).toEqual([["dec", { f: { state: "accepted" } }], ["dec", { f: { state: "rejected" } }], ["withdraw", "p1"], ["endCrew", "c1"]]);
    expect(g.pgCrewEnd).toBe(true);
  });

  it("ends an assignment only when exactly one phone is assigned", () => {
    const two = live("owner_admin", { crew: { assigned: [{ userId: "c1", name: "A", assignedAt: AT }, { userId: "c2", name: "B", assignedAt: AT }], available: [] } });
    expect(two.pgCrewEnd).toBe(false);
    expect(live("estimator", { crew: { assigned: [{ userId: "c1", name: "A", assignedAt: AT }], available: [] } }).pgCrewEnd).toBe(false);
  });
});

describe("the General contractor's own answer (P-96)", () => {
  const g = (extra: Partial<PageData>) => live("general_contractor", { assignedToMe: true, generalContractors: 1, ...extra }, { me: ME });
  it("is offered only once a crew record is linked to his login and is the install's crew member", () => {
    expect(g({ crewRecords: [{ id: "cm1", displayName: "Gil", userId: "u3" }] }).pgGcAnswer).toBe(true);
    expect(g({ crewRecords: [{ id: "cm9", displayName: "Gil", userId: "u3" }] }).pgGcAnswer).toBe(false);
  });
  it("says so instead of offering the control while no crew record is linked, or the records were not read", () => {
    const unlinked = g({ crewRecords: [{ id: "cm1", displayName: "Pat", userId: null }] });
    expect(unlinked.pgGcAnswer).toBe(false);
    expect(unlinked.pgDecText).toContain("Your login is not linked to a crew record, so you cannot answer here. The Owner links it.");
    expect(g({ crewRecords: null }).pgDecText).toContain("Your crew record was not read, so you cannot answer here.");
    // Not his to answer: no sentence either.
    expect(live("general_contractor", { assignedToMe: false, generalContractors: 2, crewRecords: [] }, { me: ME }).pgDecText).not.toContain("linked");
  });
  it("is not offered once the install's crew member answered, or when the work order is stale", () => {
    const decided = wo({ decisions: [{ id: "x", workOrderVersionId: "w2", crewMemberId: "cm1", decision: "accepted", typedName: "Gil", reason: null, onBehalf: false, createdAt: AT, crewMemberName: "Gil", createdBy: "u3", createdByName: "Gil" }] });
    const link = [{ id: "cm1", displayName: "Gil", userId: "u3" }];
    expect(g({ crewRecords: link, workOrders: { headId: "w2", workOrders: [decided] } }).pgGcAnswer).toBe(false);
    expect(g({ crewRecords: link, workOrders: { headId: "w2", workOrders: [wo({ contractVersionId: "cv-1" })] } }).pgGcAnswer).toBe(false);
    expect(live("owner_admin", { workOrders: { headId: "w2", workOrders: [decided] } }).pgDecRec).toBe(false);
  });
});

describe("the sheets' keys", () => {
  const ui = (over: Partial<UiState>): UiState => ({ ...NO_UI, ...over });
  const sheets = (v: Record<string, unknown>) => v.shp as Record<string, boolean>;

  it("draws one sheet at a time, from the open state", () => {
    for (const [s, k] of [["sign", "PG82"], ["ent", "PG78"], ["wo", "PG80"], ["dec", "PG81"], ["crew", "PG87"], ["wd", "PGWD"]] as const) {
      const on = Object.entries(sheets(live("owner_admin", {}, { ui: ui({ sheet: s }) }))).filter(([, x]) => x).map(([n]) => n);
      expect(on).toEqual([k]);
    }
    expect(Object.values(sheets(live("owner_admin"))).some(Boolean)).toBe(false);
  });

  it("the sign-off lists the eight lines it is checked against, and says it is stale when the facts moved since it opened", () => {
    const v = live("owner_admin", {}, { ui: ui({ sheet: "sign", sha: "ab".repeat(32) }) });
    expect((v.pgSignFacts as unknown[]).length).toBe(8);
    expect(v.pgSignStale).toBe(false);
    expect(v.pgSaveOff).toBe(false);
    expect(v.pgSignAgainst).toBe("Contract v2 · work order v2 · install entry Dec 14, 2026 to Dec 15, 2026");
    const moved = live("owner_admin", {}, { ui: ui({ sheet: "sign", sha: "cd".repeat(32) }) });
    expect(moved.pgSignStale).toBe(true);
    expect(moved.pgSaveOff).toBe(true);
    expect(live("owner_admin", { readiness: { ...READY, allowed: { ok: false, blockers: [] } } }, { ui: ui({ sheet: "sign", sha: "ab".repeat(32) }) }).pgSaveOff).toBe(true);
    // Gates 3 (2026-12-16): lines the server warns about no longer stop the Owner; a line it still refuses (the deposit) does.
    const sign = (blockers: Array<{ line: string; code: string; status: "not_ready" | "unknown" }>, role = "owner_admin") =>
      live(role, { readiness: { ...READY, allowed: { ok: false, blockers } } }, { ui: ui({ sheet: "sign", sha: "ab".repeat(32) }) });
    expect(sign([{ line: "schedule", code: "schedule_tentative", status: "not_ready" }, { line: "site_weather_safety", code: "site_review_missing", status: "not_ready" }]).pgSaveOff).toBe(false);
    expect(sign([{ line: "schedule", code: "schedule_tentative", status: "not_ready" }, { line: "pre_start_payment", code: "deposit_not_paid", status: "not_ready" }]).pgSaveOff).toBe(true);
    expect(sign([{ line: "materials", code: "materials_quantity_unknown", status: "unknown" }]).pgSaveOff).toBe(true);
  });

  it("offline turns Save off and says the sheet needs a connection; the server's sentence has one slot per sheet", () => {
    const off = live("owner_admin", {}, { online: false, ui: ui({ sheet: "wo" }) });
    expect(off.pgSaveOff).toBe(true);
    expect(off.pgOffLine).toBe("Publishing the work order needs a connection. Nothing was saved.");
    const say = (sheet: UiState["sheet"]) => live("owner_admin", {}, { ui: ui({ sheet, msg: "The server's sentence." }) });
    for (const s of ["sign", "dec", "crew"] as const) expect([say(s).pgMsg, say(s).pgOffLine]).toEqual(["", "The server's sentence."]);
    for (const s of ["ent", "wo", "wd"] as const) expect([say(s).pgMsg, say(s).pgOffLine]).toEqual(["The server's sentence.", ""]);
    expect(say("sign").pgSaveOff).toBe(true);
    expect(live("owner_admin", {}, { ui: ui({ sheet: "wo", busy: true }) }).pgSaveOff).toBe(true);
  });

  it("the work order's scope and dates are the server's: typing there is told so and never kept", () => {
    const told: Array<[string, string]> = [];
    const v = live("owner_admin", {}, { act: { ...NO_ACTIONS, warn: (k, t) => told.push([k, t]) }, ui: ui({ sheet: "wo", f: { notes: "Gate code" } }) });
    const typed = v.pgIn as Record<string, () => void>;
    typed.scope!();
    typed.dates!();
    expect(told.map((x) => x[0])).toEqual(["scope", "dates"]);
    expect(told[0]![1]).toBe("The scope and the dates come from the contract and the schedule. Write only notes for the crew.");
    expect(v.pgF).toMatchObject({ scope: "", dates: "", notes: "Gate code" });
    expect(v.pgWoNext).toBe("v3");
    expect(v.pgWoLabel).toBe("Publish work order v3");
  });

  it("the entry sheet offers only the kinds with no entry yet, confirms the install, and keeps the time field's words honest", () => {
    const add = live("owner_admin", NO_DELIVERY, { ui: ui({ sheet: "ent", mode: "add", f: { stat: "tentative" } }) });
    expect((add.pgKinds as Array<{ label: string }>).map((k) => k.label)).toEqual(["Delivery"]);
    expect((add.pgStatOpts as Array<{ pressed: string }>).map((o) => o.pressed)).toEqual(["true", "false"]);
    expect([add.pgEntAdd2, add.pgEntConfirm, add.pgEntH]).toEqual([true, false, "Add a schedule entry · P-2001"]);
    expect(add.pgPlWoTime).toBe("");
    const conf = live("owner_admin", {}, { ui: ui({ sheet: "ent", mode: "confirm", entId: "e1" }) });
    expect([conf.pgEntConfirm, conf.pgEntAdd2, conf.pgEntWhat, conf.pgEntCrew, conf.pgEntLabel]).toEqual([true, false, "Install entry: Dec 14, 2026 to Dec 15, 2026", "Pat Crew", "Confirm"]);
  });

  it("the move is the kit's P-76 sheet with the four reasons and the install's own date", () => {
    const v = live("owner_admin", {}, { ui: ui({ sheet: "move", entId: "e1", f: { reason: "crew", date: "Dec 20" } }), now: new Date("2026-12-10T16:00:00Z") });
    // Owner 11: the date placeholders are today's day, and the sheet's person sentence names the role.
    expect(v).toMatchObject({ kitPh: { date: "Dec 10, 2026", ddate: "Dec 10, 2026" }, kitTx: { confirmNext: "Next: confirm with the customer." }, kitStaleLine: "This changed since you opened it." });
    expect(v).toMatchObject({ kitSheetS: true, kitSheetId: "P-76", kitOn: { P76: true }, kitSheetTitle: "Reschedule the install · P-2001" });
    const rs = v.kitRs as { now: string; reasons: Array<{ label: string; pressed: string }> };
    expect(rs.now).toBe("Install dates on Dec 14, 2026 to Dec 15, 2026");
    expect(rs.reasons.map((r) => `${r.label}:${r.pressed}`)).toEqual(["Weather:false", "Crew:true", "Materials:false", "Customer:false"]);
    expect((v.kitF as { date: string }).date).toBe("Dec 20");
    expect(live("owner_admin").kitSheetS).toBe(false);
  });

  it("the decision sheet names the crew member for the Owner and the person himself for the General contractor", () => {
    const o = live("owner_admin", {}, { ui: ui({ sheet: "dec" }) });
    expect([o.pgDecTitle, o.pgDecLegend, o.pgDecWhat]).toEqual(["Record Pat Crew's decision", "What Pat Crew answered", "Work order v2 · published Dec 10, 2026"]);
    expect((o.pgStates as Array<{ label: string }>).map((x) => x.label)).toEqual(["Accepted", "Declined"]);
    const g = live("general_contractor", { assignedToMe: true, generalContractors: 1 }, { me: ME, ui: ui({ sheet: "dec" }) });
    expect([g.pgDecTitle, g.pgDecLegend]).toEqual(["Answer the work order", "Your answer"]);
  });

  it("the crew sheet lists the Crew logins not yet assigned, with the chosen one pressed", () => {
    const v = live("owner_admin", {}, { ui: ui({ sheet: "crew", f: { pick: "c2" } }) });
    expect((v.pgCrews as Array<{ label: string; pressed: string }>).map((c) => `${c.label}:${c.pressed}`)).toEqual(["Sam Crew:true"]);
  });

  it("fills the day placeholders from the clock (the work order tomorrow, a work day today: the server takes no future day), and leaves the permit ones empty", () => {
    const v = live("owner_admin", {}, { now: new Date("2026-12-11T18:00:00Z") });
    expect(v.pgPlWoDay).toBe("Dec 12, 2026");
    expect(v.pgPlWdDay).toBe("Dec 11, 2026");
    for (const k of ["pgPlApplied", "pgPlIssued", "pgPlFinaled", "pgPlIReq", "pgPlIDay", "pgPlIWin", "pgPlWoTime"]) expect(v[k], k).toBe("");
  });

  it("renders every sheet from the generated page without error", () => {
    for (const s of ["sign", "ent", "wo", "dec", "crew", "wd"] as const) {
      const v = live("owner_admin", {}, { ui: ui({ sheet: s, sha: "ab".repeat(32), f: { notes: "x" } }), now: new Date("2026-12-11T18:00:00Z") });
      expect(renderToStaticMarkup(PageAfter(v)).length, s).toBeGreaterThan(200);
    }
    expect(renderToStaticMarkup(Page(live("owner_admin"))).length).toBeGreaterThan(1000);
  });
});
