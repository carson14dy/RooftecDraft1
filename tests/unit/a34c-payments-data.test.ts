import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const { fakeReact } = await import("./hook-driver");
  // The driver registers an effect's cleanup after the effect returns, so an effect that sets state at once (this hook's first line) would run again without end:
  // the effect body is run one microtask later, as the page's own effect timing never depends on.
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
import { usePaymentsData } from "../../app/pages/project/payments/data";
import { mountHook } from "./hook-driver";

// A34c review: the ledger reads (payments, agreement page, deliveries) are sent for the Owner or an Admin alone; every other office role sends the balance
// read and nothing of the ledger. The Crew role sends no read of the job at all.
const get = vi.mocked(api);
const flush = () => new Promise((r) => setTimeout(r, 0));
const JOB = "11111111-1111-1111-1111-111111111111";

async function requests(role: string, ownLines: string[] = [JOB]): Promise<string[]> {
  get.mockImplementation((async (_method: string, path: string) =>
    path === "/api/me/access" ? { areas: [] } : path === "/api/commission" ? { commission: { lines: ownLines.map((projectId) => ({ projectId })) } } : { ok: true }) as never);
  const h = mountHook(() => usePaymentsData(JOB, role));
  await flush();
  h.unmount();
  return get.mock.calls.map((c) => `${c[0]} ${c[1]}`).sort();
}

afterEach(() => get.mockReset());

describe("the Payments page's reads, by role", () => {
  const COMMON = [`GET /api/projects/${JOB}`, `GET /api/projects/${JOB}/overview`, "GET /api/me/access"];
  const LEDGER = [`GET /api/projects/${JOB}/payments`, `GET /api/projects/${JOB}/agreement`, `GET /api/projects/${JOB}/deliveries`];
  const BALANCE = `GET /api/projects/${JOB}/balance`;
  // A34d1: the commission read goes to the Owner or an Admin and to Sales (the server refuses a job that is not theirs), never to the Project manager, the General contractor or the Crew.
  const COMMISSION = `GET /api/projects/${JOB}/commission`;

  it("the Owner and an Admin read the payments, the agreement page and the deliveries, and not the balance", async () => {
    expect(await requests("owner_admin")).toEqual([...COMMON, ...LEDGER, COMMISSION].sort());
  });

  it.each(["estimator", "project_manager", "general_contractor"])("%s reads the balance and nothing of the ledger", async (role) => {
    const sent = await requests(role);
    expect(sent).toEqual([...COMMON, BALANCE, ...(role === "estimator" ? ["GET /api/commission", COMMISSION] : [])].sort());
    for (const l of LEDGER) expect(sent).not.toContain(l);
  });

  // Bug 6: the job's commission read answers 403 for Sales on a job that is not theirs; it is sent only when their own lines name the job.
  it("Sales do not send the job's commission read on a job none of their lines name", async () => {
    const sent = await requests("estimator", ["99999999-9999-9999-9999-999999999999"]);
    expect(sent).not.toContain(COMMISSION);
    expect(sent).toContain(BALANCE);
  });

  it("the Crew role sends no read", async () => {
    expect(await requests("crew")).toEqual([]);
  });
});
