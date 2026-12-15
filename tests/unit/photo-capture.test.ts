import { beforeEach, describe, expect, it, vi } from "vitest";

const saved: Array<{ photo: Record<string, unknown>; bytes: ArrayBuffer }> = [];
vi.mock("../../app/lib/photo-store", () => ({ savePhoto: vi.fn(async (photo: Record<string, unknown>, bytes: ArrayBuffer) => void saved.push({ photo, bytes })) }));

import { queuePhoto } from "../../app/lib/photo-capture";

const me = { userId: "u1", companyId: "c1", role: "owner_admin" as const };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3]);

describe("queuePhoto (the crew phone's and the Overview's shared step)", () => {
  beforeEach(() => void (saved.length = 0));

  it("queues a JPEG with its hash, stage and the file's modified time as captured time", async () => {
    const file = new File([JPEG], "roof.jpg", { lastModified: Date.parse("2026-12-01T10:00:00Z") });
    const r = await queuePhoto(file, { me, projectId: "j1", stage: "finished_cleanup" });
    expect(r.ok).toBe(true);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.photo).toMatchObject({ companyId: "c1", userId: "u1", projectId: "j1", stage: "finished_cleanup", sectionId: null, mime: "image/jpeg", size: JPEG.byteLength, state: "queued", capturedAt: "2026-12-01T10:00:00.000Z" });
    expect(String(saved[0]!.photo.sha256)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uses now when the modified time is in the future, and refuses a file that is not a photo", async () => {
    const future = await queuePhoto(new File([JPEG], "f.jpg", { lastModified: Date.now() + 86_400_000 }), { me, projectId: "j1", stage: "before_work" });
    expect(future.ok && Date.parse(future.photo.capturedAt)).toBeLessThanOrEqual(Date.now());
    const no = await queuePhoto(new File([new Uint8Array(20)], "x.pdf"), { me, projectId: "j1", stage: "before_work" });
    expect(no).toMatchObject({ ok: false, message: expect.stringContaining("x.pdf: not a photo Rooftec takes") });
    expect(saved).toHaveLength(1);
  });
});
