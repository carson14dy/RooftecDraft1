import { afterEach, describe, expect, it, vi } from "vitest";

import { acknowledgeRequired } from "../../app/lib/acknowledge";
import { deleteJob } from "../../app/pages/index/client";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

describe("Index delete client (Gates 3: an open job is warned, not refused)", () => {
  it("sends no acknowledge list the first time, and the pressed fingerprints the second time", async () => {
    const f = vi.fn(async () => reply(201, { job: null }));
    vi.stubGlobal("fetch", f);
    await deleteJob("J1", "note", "key-1");
    await deleteJob("J1", "note", "key-1", ["fp1"]);
    const bodies = (f.mock.calls as unknown as Array<[string, RequestInit]>).map((c) => JSON.parse(String(c[1].body)));
    expect(bodies[0]).toEqual({ idempotencyKey: "key-1", note: "note" });
    expect(bodies[1]).toEqual({ idempotencyKey: "key-1", note: "note", acknowledge: ["fp1"] });
  });

  it("the server's 409 acknowledge_required carries its warnings to the page", async () => {
    const warnings = [{ key: "index.delete_not_retired", text: "This job is still open.", values: {}, fingerprint: "fp1", acknowledged: null }];
    vi.stubGlobal("fetch", vi.fn(async () => reply(409, { error: "acknowledge_required", message: "This job is still open.", warnings })));
    const err = await deleteJob("J1", "", "k").then(() => null, (e: unknown) => e);
    expect(acknowledgeRequired(err)).toEqual(warnings);
  });
});
