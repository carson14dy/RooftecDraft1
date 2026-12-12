import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const { fakeReact } = await import("./hook-driver");
  const useEffect = (fn: () => (() => void) | void, deps?: unknown[]) =>
    fakeReact.useEffect(() => {
      let off: (() => void) | void;
      queueMicrotask(() => {
        off = fn();
      });
      return () => off?.();
    }, deps);
  return { ...fakeReact, useEffect, useCallback: <T>(f: T) => f };
});
vi.mock("../../app/lib/api", async (orig) => ({ ...(await orig<typeof import("../../app/lib/api")>()), api: vi.fn() }));

import { api } from "../../app/lib/api";
import { readsReadiness, useMaterialsData } from "../../app/pages/project/materials/data";
import { mountHook } from "./hook-driver";

// Bug 6: the Materials page sends the readiness read only to a role the server answers (readiness.read), so a refusal never logs a console error.
const get = vi.mocked(api);
const flush = () => new Promise((r) => setTimeout(r, 0));
const JOB = "11111111-1111-1111-1111-111111111111";
const READINESS = `GET /api/projects/${JOB}/readiness`;

async function requests(role: string, readinessGrant = false): Promise<string[]> {
  get.mockImplementation((async (_m: string, path: string) => (path === "/api/me/access" ? { areas: [] } : path === "/api/me" ? { userId: "u1", readinessGrant } : { ok: true })) as never);
  const h = mountHook(() => useMaterialsData(JOB, role));
  await flush();
  await flush();
  h.unmount();
  return get.mock.calls.map((c) => `${c[0]} ${c[1]}`);
}

afterEach(() => get.mockReset());

describe("the Materials page's readiness read, by role", () => {
  it("is answered for the Owner or an Admin, the Project manager and the General contractor, and for Sales only with the grant", () => {
    expect(["owner_admin", "project_manager", "general_contractor"].map((r) => readsReadiness(r, null))).toEqual([true, true, true]);
    expect(readsReadiness("estimator", false)).toBe(false);
    expect(readsReadiness("estimator", null)).toBe(false);
    expect(readsReadiness("estimator", true)).toBe(true);
    expect(readsReadiness("crew", null)).toBe(false);
  });

  it("Sales without the grant send no readiness read", async () => {
    expect(await requests("estimator", false)).not.toContain(READINESS);
  });

  it("Sales with the grant, the Project manager and the Owner send it", async () => {
    expect(await requests("estimator", true)).toContain(READINESS);
    expect(await requests("project_manager")).toContain(READINESS);
    expect(await requests("owner_admin")).toContain(READINESS);
  });
});
