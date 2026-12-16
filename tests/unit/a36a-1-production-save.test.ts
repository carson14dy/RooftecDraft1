import { afterEach, describe, expect, it, vi } from "vitest";

import { LOADING, type EntryView, type PageData, type WorkOrderView } from "../../app/pages/project/production/data";
import {
  afterAnswer, press, pressAct, runCrewEnd, runSave, runWorkDayDecision, runWorkDayWithdraw, type SaveEnv,
} from "../../app/pages/project/production/save";
import { NO_UI, type UiState } from "../../app/pages/project/production/ui";

// A36a-1 screen, ticket 2: what each sheet's Save sends, and the press guards. Synthetic data only; fetch is replaced, so no network is used.
const JOB = "11111111-1111-1111-1111-111111111111";
const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
function answer(status: number, json: unknown) {
  vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: string }) => {
    calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : {} });
    return { ok: status < 400, status, text: async () => JSON.stringify(json) };
  });
}
afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

const AT = "2026-12-10T18:00:00.000Z";
const entry = (over: Partial<EntryView>): EntryView => ({
  id: "e1", kind: "install", startsOn: "2026-12-14", endsOn: "2026-12-15", status: "tentative", crewMemberId: "cm1", supersedesId: null, rescheduleReason: null, moveGroup: null,
  confirmationNote: null, confirmationDocumentId: null, createdBy: "u1", createdAt: AT, isHead: true, crewMemberName: "Pat Crew", createdByName: "Wren Tester", ...over,
});
const wo = (over: Partial<WorkOrderView>): WorkOrderView => ({
  id: "w2", number: 2, content: { number: 2, contractVersionNumber: 2, property: "700 Dash Test Ave", sections: [], materials: [], dates: { startsOn: null, endsOn: null }, notes: [] },
  createdAt: AT, createdBy: "u1", createdByName: "Wren Tester", contractVersionId: "cv-2", isHead: true, decisions: [], ...over,
});
const SHA = "ab".repeat(32);
const data = (over: Partial<PageData> = {}): PageData => ({
  ...LOADING,
  readiness: { facts: [], allowed: { ok: true }, factsSha256: SHA, current: { agreementId: "a1", contractVersionId: "cv-2", workOrderVersionId: "w2", scheduleEntryId: "e1" }, signoffs: [], changedSinceSignoff: [] },
  schedule: { entries: [entry({}), entry({ id: "d1", kind: "delivery", crewMemberId: null, startsOn: "2026-12-13", endsOn: "2026-12-13" })], heads: { install: "e1", delivery: "d1" } },
  workOrders: { headId: "w2", workOrders: [wo({})] },
  ...over,
});
const env = (ui: Partial<UiState>, over: Partial<SaveEnv> = {}): SaveEnv => ({ jobId: JOB, ui: { ...NO_UI, ...ui }, data: data(), today: "2026-12-11", key: "key-12345678", role: "owner_admin", me: { userId: "u1", name: "Wren Tester" }, ...over });
const path = (tail: string) => `/api/projects/${JOB}${tail}`;

describe("sign readiness (PG-82)", () => {
  it("sends the key and the facts the sheet was opened on", async () => {
    answer(201, { signoff: {} });
    const o = await runSave(env({ sheet: "sign", sha: SHA }));
    expect(o).toEqual({ done: true, notice: "Readiness signed off." });
    expect(calls).toEqual([{ method: "POST", path: path("/readiness-signoffs"), body: { idempotencyKey: "key-12345678", expectedFactsSha256: SHA } }]);
  });

  it("shows the server's sentence and reads again when the facts moved", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "facts_moved", message: "Readiness changed since you read it; check the facts again." }) }));
    expect(await runSave(env({ sheet: "sign", sha: SHA }))).toEqual({ done: false, msg: "Readiness changed since you read it; check the facts again.", reload: true });
  });

  it("refuses a sheet that was not opened on a read, before any call", async () => {
    answer(201, {});
    expect(await runSave(env({ sheet: "sign", sha: "" }))).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
  });
});

describe("schedule entries (PG-78 and the move sheet)", () => {
  it("adds a first entry of a kind with a null head and no reason", async () => {
    answer(201, { entry: {} });
    const d = data({ schedule: { entries: [], heads: { install: null, delivery: null } } });
    const o = await runSave(env({ sheet: "ent", mode: "add", f: { kind: "install", day: "2026-12-18", stat: "tentative" } }, { data: d }));
    expect(o).toMatchObject({ done: true });
    expect(calls).toEqual([{ method: "POST", path: path("/schedule-entries"), body: { idempotencyKey: "key-12345678", kind: "install", expectedHeadEntryId: null, startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative" } }]);
  });

  it("a confirmed first entry with no note is sent as it is: the server's warning asks, not the page", async () => {
    answer(201, {});
    const d = data({ schedule: { entries: [], heads: { install: null, delivery: null } } });
    expect(await runSave(env({ sheet: "ent", mode: "add", f: { kind: "install", day: "Dec 18", stat: "confirmed" } }, { data: d }))).toMatchObject({ done: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).not.toHaveProperty("confirmationNote");
    calls.length = 0;
    expect(await runSave(env({ sheet: "ent", mode: "add", f: { kind: "", day: "Dec 18", stat: "tentative" } }, { data: d }))).toMatchObject({ done: false, err: { kind: expect.any(String) } });
    expect(await runSave(env({ sheet: "ent", mode: "add", f: { kind: "install", day: "soon", stat: "tentative" } }, { data: d }))).toMatchObject({ done: false, err: { day: expect.any(String) } });
    expect(await runSave(env({ sheet: "ent", mode: "add", f: { kind: "install", day: "Dec 18", time: "9 to 11", stat: "tentative" } }, { data: d }))).toMatchObject({ done: false, err: { time: expect.any(String) } });
    expect(calls).toEqual([]);
  });

  it("confirms the head with the same dates and crew, confirmed, with the note and no reason", async () => {
    answer(201, { entry: {} });
    await runSave(env({ sheet: "ent", mode: "confirm", entId: "e1", f: { note: "Customer agreed by phone" } }));
    expect(calls).toEqual([{
      method: "POST", path: path("/schedule-entries"),
      body: { idempotencyKey: "key-12345678", kind: "install", expectedHeadEntryId: "e1", startsOn: "2026-12-14", endsOn: "2026-12-15", status: "confirmed", crewMemberId: "cm1", confirmationNote: "Customer agreed by phone" },
    }]);
    // a blank note goes to the server, which warns (Gates 3)
    await runSave(env({ sheet: "ent", mode: "confirm", entId: "e1", f: { note: " " } }));
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).not.toHaveProperty("confirmationNote");
  });

  it("an acknowledge_required answer comes back as warnings, and the same request is sent again with the fingerprint", async () => {
    const w = { key: "schedule.reason_missing", text: "A move names its reason, and none is given.", values: {}, fingerprint: "f".repeat(64), acknowledged: null };
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "acknowledge_required", message: w.text, warnings: [w] }) }));
    const first = await runSave(env({ sheet: "move", entId: "e1", f: { date: "2026-12-20", reason: "" } }));
    expect(first).toEqual({ done: false, warnings: [w], msg: w.text });
    expect(afterAnswer(env({ sheet: "move" }).ui, first, true)).toMatchObject({ warnings: [w], msg: "" });
    answer(201, { entry: {} });
    await runSave({ ...env({ sheet: "move", entId: "e1", f: { date: "2026-12-20", reason: "" } }), ack: [w.fingerprint] });
    expect(calls[0]!.body).toMatchObject({ acknowledge: [w.fingerprint] });
    expect(calls[0]!.body).not.toHaveProperty("rescheduleReason");
  });

  it("moves the install: new day keeps the span and the crew, goes back to tentative and names the reason", async () => {
    answer(201, { entry: {} });
    await runSave(env({ sheet: "move", entId: "e1", f: { date: "2026-12-20", reason: "weather" } }));
    expect(calls).toEqual([{
      method: "POST", path: path("/schedule-entries"),
      body: { idempotencyKey: "key-12345678", kind: "install", expectedHeadEntryId: "e1", startsOn: "2026-12-20", endsOn: "2026-12-21", status: "tentative", crewMemberId: "cm1", rescheduleReason: "weather" },
    }]);
  });

  it("a move needs a different day and a reason that is one of the four when one is given; no reason is the server's warning", async () => {
    answer(201, {});
    expect(await runSave(env({ sheet: "move", entId: "e1", f: { date: "2026-12-20", reason: "holiday" } }))).toMatchObject({ done: false, err: { reason: expect.any(String) } });
    expect(await runSave(env({ sheet: "move", entId: "e1", f: { date: "2026-12-14", reason: "crew" } }))).toMatchObject({ done: false, err: { date: expect.any(String) } });
    expect(await runSave(env({ sheet: "move", entId: "e1", f: { date: "nope", reason: "crew" } }))).toMatchObject({ done: false, err: { date: expect.any(String) } });
    expect(calls).toEqual([]);
  });

  it("an entry that is no longer the head asks for a new read and sends nothing", async () => {
    answer(201, {});
    expect(await runSave(env({ sheet: "move", entId: "gone", f: { date: "2026-12-20", reason: "crew" } }))).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
  });

  it("a schedule that moved (409) reloads and shows the server's sentence", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "schedule_moved", message: "The schedule changed since you read it; reload and try again." }) }));
    expect(await runSave(env({ sheet: "move", entId: "e1", f: { date: "2026-12-20", reason: "crew" } }))).toEqual({ done: false, msg: "The schedule changed since you read it; reload and try again.", reload: true });
  });
});

describe("publish a work order (PG-80)", () => {
  it("names the head it was read on and sends the notes, one per line", async () => {
    answer(201, { workOrder: {} });
    expect(await runSave(env({ sheet: "wo", f: { notes: "Gate code on the fence\n\n  Dog in the yard " } }))).toMatchObject({ done: true });
    expect(calls).toEqual([{ method: "POST", path: path("/work-orders"), body: { idempotencyKey: "key-12345678", expectedHeadWorkOrderId: "w2", notes: ["Gate code on the fence", "Dog in the yard"] } }]);
  });

  it("the first work order names a null head, never a missing one", async () => {
    answer(201, { workOrder: {} });
    await runSave(env({ sheet: "wo", f: {} }, { data: data({ workOrders: { headId: null, workOrders: [] } }) }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", expectedHeadWorkOrderId: null, notes: [] });
  });

  it("refuses an amount in a note before any call", async () => {
    answer(201, {});
    expect(await runSave(env({ sheet: "wo", f: { notes: "Pay $500" } }))).toMatchObject({ done: false, err: { notes: expect.any(String) } });
    expect(calls).toEqual([]);
  });
});

describe("record a decision (PG-81)", () => {
  it("the Owner records for the install's crew member, with their own name typed", async () => {
    answer(201, { decision: {} });
    await runSave(env({ sheet: "dec", f: { state: "accepted" } }));
    expect(calls).toEqual([{ method: "POST", path: "/api/work-orders/w2/decisions", body: { idempotencyKey: "key-12345678", decision: "accepted", typedName: "Wren Tester", crewMemberId: "cm1" } }]);
    calls.length = 0;
    await runSave(env({ sheet: "dec", f: { state: "rejected", note: "Crew is booked" } }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", decision: "rejected", typedName: "Wren Tester", reason: "Crew is booked", crewMemberId: "cm1" });
  });

  it("the General contractor sends no crew member id: the server reads his own record", async () => {
    answer(201, { decision: {} });
    await runSave(env({ sheet: "dec", f: { state: "accepted" } }, { role: "general_contractor" }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", decision: "accepted", typedName: "Wren Tester" });
  });

  it("asks for a choice, and for a reason when declining, before any call", async () => {
    answer(201, {});
    expect(await runSave(env({ sheet: "dec", f: {} }))).toMatchObject({ done: false, err: { state: expect.any(String) } });
    expect(await runSave(env({ sheet: "dec", f: { state: "rejected", note: " " } }))).toMatchObject({ done: false, err: { note: expect.any(String) } });
    expect(await runSave(env({ sheet: "dec", f: { state: "accepted" } }, { me: null }))).toMatchObject({ done: false, msg: expect.any(String) });
    expect(calls).toEqual([]);
  });
});

describe("assign crew (PG-87) and end an assignment", () => {
  it("assigns the chosen phone, with no idempotency key", async () => {
    answer(201, { created: true });
    expect(await runSave(env({ sheet: "crew", f: { pick: "c1" } }))).toMatchObject({ done: true });
    expect(calls).toEqual([{ method: "POST", path: path("/crew"), body: { userId: "c1" } }]);
    expect(await runSave(env({ sheet: "crew", f: {} }))).toMatchObject({ done: false, err: { pick: expect.any(String) } });
    expect(calls).toHaveLength(1);
  });

  it("ends an assignment with a DELETE and no body", async () => {
    answer(200, { ended: {} });
    expect(await runCrewEnd(JOB, "c1")).toMatchObject({ done: true });
    expect(calls).toEqual([{ method: "DELETE", path: path("/crew/c1"), body: {} }]);
  });
});

describe("work days (PG-WD)", () => {
  it("proposes a day with an optional note", async () => {
    answer(201, { proposal: {} });
    await runSave(env({ sheet: "wd", f: { day: "2026-12-11", note: "Tear-off" } }, { role: "general_contractor" }));
    await runSave(env({ sheet: "wd", f: { day: "Dec 11" } }, { role: "general_contractor" }));
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["POST", path("/work-day-proposals"), { idempotencyKey: "key-12345678", day: "2026-12-11", note: "Tear-off" }],
      ["POST", path("/work-day-proposals"), { idempotencyKey: "key-12345678", day: "2026-12-11" }],
    ]);
    expect(await runSave(env({ sheet: "wd", f: { day: "x" } }, { role: "general_contractor" }))).toMatchObject({ done: false, err: { day: expect.any(String) } });
  });

  it("withdraws a proposal by its id and key", async () => {
    answer(200, { proposal: {} });
    await runWorkDayWithdraw("p1", "key-abcdefgh");
    expect(calls).toEqual([{ method: "POST", path: "/api/work-day-proposals/p1/withdraw", body: { idempotencyKey: "key-abcdefgh" } }]);
  });

  it("the Owner accepts, or returns with a reason", async () => {
    answer(200, { proposal: {} });
    await runWorkDayDecision("p1", "accepted", "", "key-abcdefgh");
    await runWorkDayDecision("p1", "returned", "Not that day", "key-abcdefgi");
    expect(calls.map((c) => c.body)).toEqual([{ idempotencyKey: "key-abcdefgh", decision: "accepted" }, { idempotencyKey: "key-abcdefgi", decision: "returned", reason: "Not that day" }]);
    expect(await runWorkDayDecision("p1", "returned", " ", "key-abcdefgj")).toMatchObject({ done: false });
    expect(calls).toHaveLength(2);
  });
});

describe("the press guards", () => {
  const pressEnv = (over: Record<string, unknown> = {}) => {
    const out = { said: [] as string[], reloads: 0 };
    return Object.assign(out, {
      what: "Signing off", online: true, busy: { current: false }, run: () => runSave(env({ sheet: "sign", sha: SHA })),
      say: (x: string) => out.said.push(x), reload: () => { out.reloads += 1; }, ...over,
    });
  };

  it("offline sends nothing and says it needs a connection", async () => {
    answer(201, {});
    const e = pressEnv({ online: false });
    expect(await press(e)).toEqual({ done: false, msg: "Signing off needs a connection. Nothing was saved." });
    expect(calls).toEqual([]);
    expect(e.busy.current).toBe(false);
  });

  it("two quick presses send one request", async () => {
    answer(201, {});
    const e = pressEnv();
    const [a, b] = await Promise.all([press(e), press(e)]);
    expect(calls).toHaveLength(1);
    expect([a, b].filter((x) => x === null)).toHaveLength(1);
    expect(e.busy.current).toBe(false);
    await press(e);
    expect(calls).toHaveLength(2);
  });

  it("an unexpected error ends the press with the generic sentence and clears the busy flag", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new RangeError("boom");
    });
    const e = pressEnv();
    expect(await press(e)).toEqual({ done: false, msg: "That could not be saved. Try again." });
    expect(e.busy.current).toBe(false);
  });

  it("a control with no sheet says the answer and reads again after a save or a 409, and says offline without a call", async () => {
    answer(200, { proposal: {} });
    const e = pressEnv({ what: "Withdrawing the proposal", run: () => runWorkDayWithdraw("p1", "key-abcdefgh") });
    await pressAct(e);
    expect(e.said).toEqual(["Proposal withdrawn."]);
    expect(e.reloads).toBe(1);
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "already_decided", message: "This proposal is accepted." }) }));
    await pressAct(e);
    expect(e.said.at(-1)).toBe("This proposal is accepted.");
    expect(e.reloads).toBe(2);
    const off = pressEnv({ online: false, run: () => runWorkDayWithdraw("p1", "key-abcdefgh") });
    calls.length = 0;
    await pressAct(off);
    expect(calls).toEqual([]);
    expect(off.said).toEqual(["Signing off needs a connection. Nothing was saved."]);
  });
});

describe("an answer comes back to the page (afterAnswer)", () => {
  const sending: UiState = { ...NO_UI, sheet: "wd", busy: true, f: { day: "Dec 11" }, msg: "" };

  it("a press that sent nothing because another was running leaves the busy flag to the first press, until it answers", () => {
    expect(afterAnswer(sending, null, true)).toBe(sending);
  });

  it("a saved answer closes the sheet and a refusal shows under it with the busy flag cleared", () => {
    expect(afterAnswer(sending, { done: true, notice: "ok" }, true)).toEqual(NO_UI);
    expect(afterAnswer(sending, { done: false, err: { day: "Enter the day." }, msg: "Nope" }, true)).toEqual({ ...sending, busy: false, err: { day: "Enter the day." }, msg: "Nope" });
  });

  it("an answer for a sheet that is no longer the open one changes nothing", () => {
    const newer: UiState = { ...NO_UI, sheet: "crew" };
    expect(afterAnswer(newer, { done: true, notice: "ok" }, false)).toBe(newer);
    expect(afterAnswer(newer, { done: false, msg: "Nope" }, false)).toBe(newer);
    expect(afterAnswer(newer, null, false)).toBe(newer);
  });
});
