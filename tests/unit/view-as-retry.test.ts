// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../app/lib/api";
import { currentOffer, dismissLeaveOffer, leaveAndRepeat, offerLeavePreview } from "../../app/lib/view-as-retry";

// Gates 3: the server keeps refusing writes while previewing; the client offers one button that leaves the preview and repeats the request.
const answer = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

afterEach(() => {
  dismissLeaveOffer();
  vi.unstubAllGlobals();
});

describe("Leave the preview and do this", () => {
  it("api() raises the offer on a view_as_read_only 403 and still throws the refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(403, { error: "view_as_read_only", message: "Viewing as Gabe: read only" })));
    await expect(api("POST", "/api/things", { a: 1 })).rejects.toMatchObject({ status: 403, code: "view_as_read_only" });
    expect(currentOffer()?.message).toBe("Viewing as Gabe: read only");
  });
  it("no offer for any other refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(403, { error: "forbidden", message: "No." })));
    await expect(api("POST", "/api/things", {})).rejects.toMatchObject({ status: 403 });
    expect(currentOffer()).toBeNull();
  });
  it("the button ends the preview, repeats the same request, then reloads", async () => {
    const f = vi.fn(async (url: string, init: { method: string }) => (url === "/api/view-as" ? answer(200, {}) : init.method === "POST" && f.mock.calls.length === 1 ? answer(403, { error: "view_as_read_only", message: "read only" }) : answer(201, { ok: true })));
    vi.stubGlobal("fetch", f);
    await expect(api("POST", "/api/things", { a: 1 })).rejects.toBeDefined();
    const reload = vi.fn();
    await leaveAndRepeat(currentOffer()!, reload);
    expect(f.mock.calls.map((c) => `${(c[1] as { method: string }).method} ${c[0]}`)).toEqual(["POST /api/things", "DELETE /api/view-as", "POST /api/things"]);
    expect(JSON.parse((f.mock.calls[2]![1] as unknown as { body: string }).body)).toEqual({ a: 1 });
    expect(reload).toHaveBeenCalledOnce();
    expect(currentOffer()).toBeNull();
  });
  it("an offer with nothing to repeat only leaves the preview", async () => {
    const f = vi.fn(async () => answer(200, {}));
    vi.stubGlobal("fetch", f);
    offerLeavePreview({ message: "Nothing changes while you view as someone else.", repeat: null });
    const reload = vi.fn();
    await leaveAndRepeat(currentOffer()!, reload);
    expect(f).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
  });
});
