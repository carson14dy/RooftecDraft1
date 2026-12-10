// The Activity tab's paging (A23): "Show older activity" asks for the same filter the page read, never the answer's echo of it
// (the engine's `filter` is the rows' kind, "cust", "appr" or "paper", for Customers, Approvals and Paperwork, which it then refuses with a 400).
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadActivity, loadMoreActivity } from "../../app/pages/tools/client";
import type { ActivityAnswer } from "../../app/pages/tools/values";

const page = (over: Partial<ActivityAnswer>): ActivityAnswer => ({
  filter: "all", rows: [], nextBefore: null, today: "2026-12-10", timeZone: "America/Chicago", can: { money: true, audit: false, filters: ["all", "customers"] }, ...over,
});
const row = (id: string) => ({ id, kind: "cust", code: "app.activity-delivery-sent", params: {}, jobNumber: "P-0042", projectId: "p", at: "2026-12-10T00:00:00.000000Z", actorName: null });

afterEach(() => vi.unstubAllGlobals());

function stubEngine() {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    const q = new URL(url, "http://x").searchParams;
    const filter = q.get("filter");
    // The engine's own check: only its filter names are accepted, and the answer echoes the rows' kind for some.
    if (!["all", "customers", "team", "approvals", "paperwork", "money", "needs", "audit"].includes(filter ?? "")) {
      return new Response(JSON.stringify({ error: "invalid", message: "filter is all, customers, team, approvals, paperwork, money, needs or audit." }), { status: 400 });
    }
    const body = q.get("before") ? page({ filter: "cust", rows: [row("1")] }) : page({ filter: "cust", rows: [row("3"), row("2")], nextBefore: "2" });
    return new Response(JSON.stringify(body), { status: 200 });
  });
  return urls;
}

describe("paging the Activity feed with a filter that is not All", () => {
  it("asks for the next page with the filter the read asked for, not the answer's own echo", async () => {
    const urls = stubEngine();
    const first = await loadActivity("customers");
    expect(first).toMatchObject({ state: "ready", filter: "customers" });
    expect(first.answer!.filter).toBe("cust");
    const all = await loadMoreActivity(first.answer!, first.filter!);
    expect(urls[1]).toBe("/api/tools/activity?filter=customers&before=2");
    expect(all.rows.map((r) => r.id)).toEqual(["3", "2", "1"]);
    expect(all.nextBefore).toBeNull();
  });
  it("an echo is what the engine refuses (the bug this guards)", async () => {
    stubEngine();
    const first = await loadActivity("customers");
    await expect(loadMoreActivity(first.answer!, first.answer!.filter!)).rejects.toMatchObject({ status: 400 });
  });
});
