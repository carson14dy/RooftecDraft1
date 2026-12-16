import { afterEach, describe, expect, it, vi } from "vitest";

import { createMemoryCanvassStore } from "../../app/lib/canvass-store";
import { decide, enqueue, type FetchFn, dnkWithoutReasonFingerprint, DNK_WITHOUT_REASON_KEY, notVisitedFingerprint, NOT_VISITED_WARNING_KEY, sync, withTimeout } from "../../app/lib/canvass-sync";
import { fingerprintOf } from "../../server/warnings";

const reply = (status: number, body: unknown = {}) => ({ status, json: async () => body });
const scripted = (...answers: Array<ReturnType<typeof reply> | Error>) => {
  const calls: Array<{ url: string; body: string }> = [];
  const fn: FetchFn = async (url, init) => {
    calls.push({ url, body: init.body });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    if (a instanceof Error) throw a;
    return a;
  };
  return { fn, calls };
};
const doorsAnswer = { asOf: "2026-12-12T15:00:00Z", me: { membershipId: "m1", name: "", role: "sales", timeZone: "UTC", licence: {} }, doors: [], dnk: {} };

describe("decide", () => {
  it.each([
    [201, "remove"],
    [200, "remove"],
    [409, "hold", "peddler_licence_required"],
    [409, "hold", "do_not_knock_permanent"],
    [409, "hold", "dnk_reason_required"],
    [409, "hold", "key_reused"],
    [409, "hold", "acknowledge_required"],
    [400, "hold"],
    [404, "hold"],
    [403, "hold"],
    [401, "signin"],
    [429, "keep"],
    [500, "keep"],
    [503, "keep"],
    [null, "keep"],
  ] as Array<[number | null, string, string?]>)("%s %s", (status, action, code) => {
    expect(decide(status, code).action).toBe(action);
  });
  it("only 403 clears the doors", () => {
    expect(decide(403)).toEqual({ action: "hold", clearDoors: true });
    expect(decide(409)).toEqual({ action: "hold", clearDoors: false });
  });
});

describe("enqueue", () => {
  it("builds the POST body once with key, status, reason and phone time", async () => {
    const s = createMemoryCanvassStore();
    const r = await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "do_not_knock", dnkReason: "sign_posted" }, () => new Date("2026-12-12T10:00:00Z"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const body = JSON.parse(r.item.body);
    expect(body).toEqual({ kind: "status", idempotencyKey: r.item.id, status: "do_not_knock", dnkReason: "sign_posted", observedAt: "2026-12-12T10:00:00.000Z" });
    expect(typeof r.item.body).toBe("string");
  });
  it("omits dnkReason for other results and refuses Do not knock without one", async () => {
    const s = createMemoryCanvassStore();
    const r = await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "no_answer" });
    expect(r.ok && "dnkReason" in JSON.parse(r.item.body)).toBe(false);
    expect(await enqueue(s, { membershipId: "m1", buildingId: "b2", status: "do_not_knock" })).toEqual({ ok: false, refusal: "dnk_reason_required" });
  });
  it("refuses a second result on a door with a queued Do not knock", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "do_not_knock", dnkReason: "sign_posted" });
    expect(await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "no_answer" })).toEqual({ ok: false, refusal: "dnk_queued" });
    expect((await enqueue(s, { membershipId: "m1", buildingId: "b2", status: "no_answer" })).ok).toBe(true);
    expect(await s.listOutbox()).toHaveLength(2);
  });
});

describe("the Not visited acknowledgement (Gates 3)", () => {
  it("the phone's fingerprint is the server's own, so the queued write needs no second question", async () => {
    const id = "6f1c1c2e-0000-4000-8000-000000000001";
    expect(await notVisitedFingerprint(id, "no_answer")).toBe(fingerprintOf({ table: "building_index", id }, { key: NOT_VISITED_WARNING_KEY, values: { from: "no_answer", to: "not_visited" } }));
  });
  it("Do not knock with no reason queues once acknowledged, with no dnkReason in the body, and the fingerprint is the server's", async () => {
    const id = "6f1c1c2e-0000-4000-8000-000000000002";
    const fp = await dnkWithoutReasonFingerprint(id);
    expect(fp).toBe(fingerprintOf({ table: "building_index", id }, { key: DNK_WITHOUT_REASON_KEY, values: {} }));
    const s = createMemoryCanvassStore();
    const r = await enqueue(s, { membershipId: "m1", buildingId: id, status: "do_not_knock", acknowledge: [fp] }, () => new Date("2026-12-12T10:00:00Z"));
    expect(r.ok && JSON.parse(r.item.body)).toMatchObject({ status: "do_not_knock", acknowledge: [fp] });
    expect(r.ok && "dnkReason" in JSON.parse(r.item.body)).toBe(false);
  });
  it("travels with the queued body, and is left out when there is none", async () => {
    const s = createMemoryCanvassStore();
    const r = await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "not_visited", acknowledge: ["ab"] }, () => new Date("2026-12-12T10:00:00Z"));
    expect(r.ok && JSON.parse(r.item.body)).toEqual({ kind: "status", idempotencyKey: r.ok && r.item.id, status: "not_visited", acknowledge: ["ab"], observedAt: "2026-12-12T10:00:00.000Z" });
    const n = await enqueue(s, { membershipId: "m1", buildingId: "b2", status: "not_visited", acknowledge: [] });
    expect(n.ok && "acknowledge" in JSON.parse(n.item.body)).toBe(false);
  });
  it("a later acknowledge_required answer holds the item with its warning, and loses nothing", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "not_visited", acknowledge: ["stale"] });
    const r = await sync(s, scripted(reply(409, { error: "acknowledge_required", message: "This door already has a result." })).fn, "m1");
    expect(r).toMatchObject({ sent: 0, held: 1, kept: 0 });
    expect(await s.listHeld()).toMatchObject([{ code: "acknowledge_required", message: "This door already has a result.", buildingId: "b1" }]);
  });
});

describe("sync", () => {
  it("a retry sends byte-for-byte the same body", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "no_answer" });
    const { fn, calls } = scripted(new Error("offline"), reply(200, { replayed: true }));
    const t = 1_000_000;
    expect((await sync(s, fn, "m1", () => t)).kept).toBe(1);
    const r = await sync(s, fn, "m1", () => t + 3_600_001);
    expect(r.sent).toBe(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toBe(calls[0]!.body);
    expect(calls[0]!.url).toBe("/api/canvass/buildings/b1/events");
    expect(await s.listOutbox()).toEqual([]);
  });

  it("201 and 200 replayed remove; summary counts sent", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "no_answer" });
    await enqueue(s, { membershipId: "m1", buildingId: "b2", status: "interested" });
    const { fn } = scripted(reply(201), reply(200, { replayed: true }));
    expect(await sync(s, fn, "m1")).toEqual({ sent: 2, held: 0, kept: 0, needsSignIn: false, othersWaiting: 0 });
    expect(await s.listOutbox()).toEqual([]);
  });

  it("a licence refusal is held with its words and not counted as sent", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    const { fn } = scripted(reply(409, { error: "peddler_licence_required", message: "A peddler licence is needed." }));
    const r = await sync(s, fn, "m1");
    expect(r).toMatchObject({ sent: 0, held: 1, kept: 0 });
    expect(await s.listOutbox()).toEqual([]);
    expect(await s.listHeld()).toMatchObject([{ code: "peddler_licence_required", message: "A peddler licence is needed.", membershipId: "m1" }]);
  });

  it.each([400, 404])("%s is held", async (code) => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    expect((await sync(s, scripted(reply(code, { error: "invalid", message: "no" })).fn, "m1")).held).toBe(1);
  });

  it("403 holds the item and clears the doors", async () => {
    const s = createMemoryCanvassStore();
    await s.saveDoors(doorsAnswer);
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    const r = await sync(s, scripted(reply(403, { error: "forbidden", message: "No." })).fn, "m1");
    expect(r.held).toBe(1);
    expect(await s.getDoors()).toBeNull();
    expect(await s.listHeld()).toHaveLength(1);
  });

  it("401 keeps everything and asks to sign in, without backoff", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    const r = await sync(s, scripted(reply(401)).fn, "m1");
    expect(r).toMatchObject({ sent: 0, kept: 1, needsSignIn: true });
    expect((await s.listOutbox())[0]!.nextTryAt).toBeNull();
  });

  it.each([429, 500, 502])("%s keeps with a backoff", async (code) => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    await sync(s, scripted(reply(code)).fn, "m1", () => 0);
    const [item] = await s.listOutbox();
    expect(item!.attempts).toBe(1);
    expect(item!.nextTryAt).toBe(new Date(30_000).toISOString());
  });

  it("stops at the first kept item and sends nothing after it", async () => {
    const s = createMemoryCanvassStore();
    for (const b of ["b1", "b2", "b3"]) await enqueue(s, { membershipId: "m1", buildingId: b, status: "interested" });
    const { fn, calls } = scripted(reply(201), reply(503), reply(201));
    const r = await sync(s, fn, "m1", () => 0);
    expect(calls).toHaveLength(2);
    expect(r).toMatchObject({ sent: 1, kept: 2 });
    expect((await s.listOutbox()).map((i) => i.buildingId)).toEqual(["b2", "b3"]);
  });

  it("waits out a backoff without sending", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    const { fn, calls } = scripted(reply(503), reply(201));
    await sync(s, fn, "m1", () => 0);
    const r = await sync(s, fn, "m1", () => 10_000);
    expect(calls).toHaveLength(1);
    expect(r.kept).toBe(1);
  });

  it("never sends another member's items and counts them", async () => {
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m2", buildingId: "b9", status: "interested" });
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    const { fn, calls } = scripted(reply(201));
    const r = await sync(s, fn, "m1");
    expect(calls.map((c) => c.url)).toEqual(["/api/canvass/buildings/b1/events"]);
    expect(r).toMatchObject({ sent: 1, othersWaiting: 1 });
    expect((await s.listOutbox()).map((i) => i.membershipId)).toEqual(["m2"]);
  });
});

describe("withTimeout", () => {
  afterEach(() => vi.useRealTimers());
  /** A sender that never answers, and rejects only when its request is aborted (as fetch does). */
  const stalled: FetchFn = (_url, init) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

  it("a request that never answers is aborted at the limit and sync keeps the item with a backoff", async () => {
    vi.useFakeTimers();
    const s = createMemoryCanvassStore();
    await enqueue(s, { membershipId: "m1", buildingId: "b1", status: "interested" });
    let done = false;
    const run = sync(s, withTimeout(stalled, 30_000), "m1", () => Date.now()).then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const r = await run;
    expect(r).toMatchObject({ sent: 0, held: 0, kept: 1, needsSignIn: false });
    const [item] = await s.listOutbox();
    expect(item!.attempts).toBe(1);
    expect(item!.nextTryAt).not.toBeNull();
  });

  it("passes an answer through, and the abort does not touch a finished request", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fn = withTimeout(async (_url, init) => ((signal = init.signal), reply(201)), 30_000);
    const res = await fn("/x", { method: "POST", headers: {}, body: "{}" });
    expect(res.status).toBe(201);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signal?.aborted).toBe(false);
  });

  it("an error answer whose body never arrives is aborted too", async () => {
    vi.useFakeTimers();
    const fn = withTimeout(async (_url, init) => ({ status: 500, json: () => new Promise((_r, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))) }), 30_000);
    const res = await fn("/x", { method: "POST", headers: {}, body: "{}" });
    const body = res.json();
    const caught = body.then(() => "answered", () => "rejected");
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await caught).toBe("rejected");
  });
});
