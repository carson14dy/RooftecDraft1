import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LocalPhoto } from "../../app/lib/photo-store";

// A52b review: a failed send on the S3 link path waits out an exponential backoff (30 s, 2 min, 10 min, then hourly)
// and, after six failures, is kept for the Owner. The phone's storage is stubbed; the rules are the uploader's own.
const patches: Array<Partial<LocalPhoto>> = [];
vi.mock("../../app/lib/photo-store", () => ({
  getOriginal: vi.fn(),
  listPhotos: vi.fn(async () => []),
  patchPhoto: vi.fn(async (_id: string, patch: Partial<LocalPhoto>) => {
    patches.push(patch);
  }),
  removePhoto: vi.fn(),
  setMeta: vi.fn(),
}));

const { LINK_MAX_ATTEMPTS, due, linkBackoffMs, linkFailure, putTimeoutMs } = await import("../../app/lib/uploader");

const photo = (over: Partial<LocalPhoto> = {}): LocalPhoto => ({
  id: "p1", companyId: "c", userId: "u", projectId: "j", stage: "before_work", sectionId: null, capturedAt: "2026-11-29T00:00:00Z",
  mime: "image/jpeg", size: 1000, sha256: "0".repeat(64), name: "a.jpg", state: "queued", sent: 0, error: null, syncedAt: null, thumb: null, ...over,
});
const me = { userId: "u", companyId: "c", role: "crew" as const };
const retry = { code: "upload_cut", next: "retry" as const, message: "Cut." };

beforeEach(() => {
  patches.length = 0;
  vi.useRealTimers();
});

describe("A52b: link-path retry backoff", () => {
  it("waits 30 s, 2 min and 10 min, then an hour", () => {
    expect([1, 2, 3, 4, 5, 9].map(linkBackoffMs)).toEqual([30_000, 120_000, 600_000, 3_600_000, 3_600_000, 3_600_000]);
  });

  it("counts a failure, shows why, and sets the next try time", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-29T12:00:00Z") });
    await linkFailure(photo({ attempts: 1 }), retry);
    expect(patches[0]).toMatchObject({ state: "failed", attempts: 2, nextTryAt: "2026-11-29T12:02:00.000Z", error: retry });
  });

  it("is not due while it waits, and due after", () => {
    vi.useFakeTimers({ now: new Date("2026-11-29T12:00:00Z") });
    const waiting = photo({ state: "failed", error: retry, attempts: 1, nextTryAt: "2026-11-29T12:00:30.000Z" });
    expect(due(me, waiting, new Set())).toBe(false);
    expect(due(me, photo({ state: "queued", nextTryAt: "2026-11-29T12:00:30.000Z" }), new Set())).toBe(false);
    vi.setSystemTime(new Date("2026-11-29T12:00:31Z"));
    expect(due(me, waiting, new Set())).toBe(true);
    // The disk path has no attempts or wait: a failed photo with a retry error is due at once, as before.
    expect(due(me, photo({ state: "failed", error: retry }), new Set())).toBe(true);
  });

  it("after six failures asks a person to look: kept for the Owner, no more tries", async () => {
    await linkFailure(photo({ attempts: LINK_MAX_ATTEMPTS - 1 }), retry);
    expect(patches[0]).toMatchObject({ state: "failed", attempts: LINK_MAX_ATTEMPTS, nextTryAt: null, error: { code: "upload_cut", next: "fix" } });
    expect((patches[0]!.error as { message: string }).message).toMatch(/failed 6 times.*tell the Owner/);
    expect(due(me, photo({ state: "failed", attempts: 6, error: patches[0]!.error as LocalPhoto["error"] }), new Set())).toBe(false);
  });

  it("the PUT's time limit is five minutes, or 100 kB a second for a big file", () => {
    expect(putTimeoutMs(5_000_000)).toBe(300_000);
    expect(putTimeoutMs(50_000_000)).toBe(500_000);
  });
});
