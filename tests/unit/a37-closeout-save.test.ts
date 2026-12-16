import { afterEach, describe, expect, it, vi } from "vitest";

import { NO_UI, type UiState } from "../../app/pages/project/closeout/bag";
import type { CloseoutBody } from "../../app/pages/project/closeout/data";
import { pressStorm, runSave, runWatch, type SaveEnv, type StormPress, walkNote } from "../../app/pages/project/closeout/save";

// A37 screen: what each sheet's Save sends. Synthetic data only. fetch is replaced, so no network is used.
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

const closeout = (over: Partial<CloseoutBody> = {}): CloseoutBody => ({
  flags: { physical: false, paperwork: false, paid: { known: true, value: true } }, callback: false, records: { physical: null, paperwork: null, closed: null }, stages: { present: [], missing: [] },
  punch: [{ id: "p1", text: "Loose strap, north corner", status: "open", photoId: null }], checks: [], documents: [{ id: "d1", kind: "completion_certificate", contractVersionId: "v", sha256: "x", createdAt: "2026-12-10T00:00:00Z" }],
  laborWarranty: { years: 5, display: "5 years" }, permit: null, warranty: null, callbacks: [], closeAllowed: { ok: true }, commission: null, money: null, note: "", ...over,
});
const env = (ui: Partial<UiState>, c: CloseoutBody = closeout()): SaveEnv => ({ jobId: JOB, ui: { ...NO_UI, ...ui }, c, today: "2026-12-11", key: "key-1", contact: "skipped", dayText: (d) => d });
const path = (tail: string) => `/api/projects/${JOB}${tail}`;

describe("what a sheet's Save sends", () => {
  it("records physical completion with today's day and the sheet's idempotency key, and paperwork with no day", async () => {
    answer(201, { record: {} });
    expect(await runSave(env({ sheet: "rec", which: "physical" }))).toMatchObject({ done: true });
    expect(await runSave(env({ sheet: "rec", which: "paperwork" }))).toMatchObject({ done: true });
    expect(calls).toEqual([
      { method: "POST", path: path("/completion"), body: { idempotencyKey: "key-1", kind: "physical", completedOn: "2026-12-11" } },
      { method: "POST", path: path("/completion"), body: { idempotencyKey: "key-1", kind: "paperwork" } },
    ]);
  });

  it("a warning the server asks to have acknowledged is handed to the page, and the same request goes again with the fingerprints", async () => {
    const warnings = [{ key: "closeout.punch_open", text: "Closeout needs the punch list finished, and an open punch item remains.", values: {}, fingerprint: "f".repeat(64), acknowledged: null }];
    answer(409, { error: "acknowledge_required", message: warnings[0]!.text, warnings });
    expect(await runSave(env({ sheet: "rec", which: "physical" }))).toEqual({ done: false, warnings });
    answer(201, { record: {} });
    expect(await runSave(env({ sheet: "rec", which: "physical", ack: ["f".repeat(64)] }))).toMatchObject({ done: true });
    expect(calls[1]!.body).toEqual({ idempotencyKey: "key-1", kind: "physical", completedOn: "2026-12-11", acknowledge: ["f".repeat(64)] });
    await runSave(env({ sheet: "cb", f: { what: "Leak at the vent", date: "" }, ack: ["a".repeat(64)] }));
    expect(calls[2]!.body).toEqual({ idempotencyKey: "key-1", nextAction: "Leak at the vent", acknowledge: ["a".repeat(64)] });
  });

  it("closes the job and says who follows up and when, from the server's answer", async () => {
    answer(201, { record: {}, followUp: { assignee: { name: "Wren Tester" }, due: "2027-01-10" } });
    const o = await runSave(env({ sheet: "close" }));
    expect(o).toEqual({ done: true, notice: "Job closed and moved to Paid. Follow-up task for Wren Tester on 2027-01-10." });
    expect(calls[0]).toEqual({ method: "POST", path: path("/completion"), body: { idempotencyKey: "key-1", kind: "closed" } });
    answer(201, { record: {}, followUp: null, followUpReason: "No active member could take it." });
    expect(await runSave(env({ sheet: "close" }))).toEqual({ done: true, notice: "Job closed and moved to Paid. No follow-up task was written." });
  });

  it("shows the server's own refusal under the sheet, and asks for a new read when the record moved", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "not_paid", message: "A balance, a pending payment or a held payment remains." }) }));
    expect(await runSave(env({ sheet: "close" }))).toEqual({ done: false, msg: "A balance, a pending payment or a held payment remains.", reload: true });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await runSave(env({ sheet: "close" }))).toEqual({ done: false, msg: "There was no answer from the server. Nothing was saved." });
  });

  it("stores a document by kind, and a replacement names the stored one", async () => {
    answer(201, { document: {} });
    await runSave(env({ sheet: "doc", doc: "certificate", rep: false }));
    await runSave(env({ sheet: "doc", doc: "certificate", rep: true }));
    await runSave(env({ sheet: "doc", doc: "warranty", rep: false }));
    expect(calls.map((c) => c.body)).toEqual([
      { idempotencyKey: "key-1", kind: "completion_certificate" },
      { idempotencyKey: "key-1", kind: "completion_certificate", supersedesId: "d1" },
      { idempotencyKey: "key-1", kind: "warranty" },
    ]);
  });

  it("marks a checklist line done with its note, and the walkthrough with who, when and what was said; an empty note is refused before any call", async () => {
    answer(201, { check: {} });
    expect(await runSave(env({ sheet: "md", line: "cleanup", lineName: "Cleanup", f: { note: "  " } }))).toEqual({ done: false, err: { note: "Write the note." } });
    expect(calls).toEqual([]);
    await runSave(env({ sheet: "md", line: "cleanup", lineName: "Cleanup", f: { note: " Magnet sweep done " } }));
    await runSave(env({ sheet: "walk", f: { who: "customer,office", when: "Sat Nov 14, 3:00 pm", said: "Looks good" } }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-1", lineKey: "cleanup", done: true, note: "Magnet sweep done" });
    expect(calls[1]!.body).toEqual({ idempotencyKey: "key-1", lineKey: "customer_walkthrough", done: true, note: walkNote(["customer", "office"], "Sat Nov 14, 3:00 pm", "Looks good") });
    expect(walkNote(["customer"], "Sat Nov 14, 3:00 pm", "")).toBe("There at the walkthrough: Customer · Sat Nov 14, 3:00 pm");
    expect(await runSave(env({ sheet: "walk", f: { who: "", when: "later" } }))).toMatchObject({ done: false, err: { who: "Choose who was there.", when: "Enter when, like Sat Nov 14, 3:00 pm." } });
  });

  it("adds a punch item as open and resolves one as a new row that supersedes it", async () => {
    answer(201, { item: {} });
    await runSave(env({ sheet: "punch", f: { what: "Loose strap", where: "NE corner" } }));
    await runSave(env({ sheet: "fix", punchId: "p1", f: { note: "Re-nailed" } }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-1", text: "Loose strap, NE corner", status: "open" });
    expect(calls[1]!.body).toEqual({ idempotencyKey: "key-1", text: "Loose strap, north corner · Re-nailed", status: "done", supersedesId: "p1" });
    expect(await runSave(env({ sheet: "punch", f: { what: "", where: "" } }))).toMatchObject({ done: false, err: { what: "Say what needs doing.", where: "Say where it is." } });
  });

  it("opens a callback with what was reported and an optional day, and refuses a day that is not one", async () => {
    answer(201, { callback: { id: "x" } });
    await runSave(env({ sheet: "cb", f: { what: "Water at the chimney", date: "2026-12-14" } }));
    await runSave(env({ sheet: "cb", f: { what: "Water at the chimney" } }));
    expect(calls.map((c) => c.body)).toEqual([{ idempotencyKey: "key-1", nextAction: "Water at the chimney", nextActionDue: "2026-12-14" }, { idempotencyKey: "key-1", nextAction: "Water at the chimney" }]);
    expect(await runSave(env({ sheet: "cb", f: { what: "x", date: "Tue Nov 17" } }))).toMatchObject({ done: false, err: { date: expect.any(String) } });
  });

  it("hands over the review request only with the customer's phone number read, no money in the text", async () => {
    answer(201, { reviewRequest: { handedToName: "Wren Tester" } });
    const withContact = { ...env({ sheet: "rev", f: { text: "Thank you." } }), contact: { name: "Synthetic Customer", phone: "(605) ***-0199", pointId: "pt-1" } };
    expect((await runSave(withContact)).done).toBe(true);
    expect(calls[0]).toEqual({ method: "POST", path: path("/review-request"), body: { body: "Thank you.", contactPointId: "pt-1" } });
    expect(await runSave(env({ sheet: "rev", f: { text: "Thank you." } }))).toMatchObject({ done: false });
    expect(await runSave({ ...withContact, ui: { ...withContact.ui, f: { text: "Take $20 off" } } })).toMatchObject({ done: false, err: { text: expect.stringContaining("amount") } });
    expect(calls).toHaveLength(1);
  });
});

describe("the storm-watch switch", () => {
  it("starts a watch on the job's property, and stops the running one by its id", async () => {
    answer(201, {});
    expect(await runWatch({ propertyId: "pr1", watching: false, id: null, since: null }, true)).toMatchObject({ done: true });
    expect(await runWatch({ propertyId: "pr1", watching: true, id: "w 1", since: "2026-12-01T12:00:00.000Z" }, false)).toMatchObject({ done: true });
    expect(calls).toEqual([
      { method: "POST", path: "/api/maps/watched", body: { propertyId: "pr1" } },
      { method: "POST", path: "/api/maps/watched/w%201/stop", body: {} },
    ]);
  });

  it("says the server's refusal and sends nothing to stop a watch it has no id for", async () => {
    answer(403, { error: { code: "forbidden", message: "Your role does not allow this." } });
    expect(await runWatch({ propertyId: "pr1", watching: false, id: null, since: null }, true)).toMatchObject({ done: false });
    calls.length = 0;
    expect(await runWatch({ propertyId: "pr1", watching: true, id: null, since: null }, false)).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
  });

  const stormEnv = (over: Partial<StormPress> = {}): StormPress & { said: string[]; reloads: number } => {
    const out = { said: [] as string[], reloads: 0 };
    return Object.assign(out, {
      storm: { propertyId: "pr1", watching: true, id: "w1", since: "2026-12-01T12:00:00.000Z" }, start: false, online: true, busy: { current: false },
      say: (x: string) => out.said.push(x), reload: () => { out.reloads += 1; }, ...over,
    });
  };

  it("offline sends nothing and says it needs a connection", async () => {
    answer(200, {});
    const e = stormEnv({ online: false });
    await pressStorm(e);
    expect(calls).toEqual([]);
    expect(e.said).toEqual(["Changing the storm watch needs a connection. Nothing was saved."]);
    expect(e.reloads).toBe(0);
    expect(e.busy.current).toBe(false);
  });

  it("two quick presses send one request: the second, made while the first is running, does nothing", async () => {
    answer(200, {});
    const e = stormEnv();
    await Promise.all([pressStorm(e), pressStorm(e)]);
    expect(calls).toEqual([{ method: "POST", path: "/api/maps/watched/w1/stop", body: {} }]);
    expect(e.said).toEqual(["Storm watch stopped for this address."]);
    expect(e.reloads).toBe(1);
    expect(e.busy.current).toBe(false);
    await pressStorm(e); // once the first is done, a press is a new press
    expect(calls).toHaveLength(2);
  });
});

describe("an unexpected error", () => {
  it("ends the press with the generic sentence instead of throwing, so the page is never left busy", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new RangeError("boom");
    });
    expect(await runSave(env({ sheet: "close" }))).toEqual({ done: false, msg: "That could not be saved. Try again." });
    const e = { busy: { current: false }, said: [] as string[], reloads: 0 };
    await pressStorm({ storm: { propertyId: "pr1", watching: false, id: null, since: null }, start: true, online: true, busy: e.busy, say: (x) => e.said.push(x), reload: () => { e.reloads += 1; } });
    expect(e.said).toEqual(["That could not be saved. Try again."]);
    expect(e.busy.current).toBe(false);
    expect(e.reloads).toBe(0);
  });
});
