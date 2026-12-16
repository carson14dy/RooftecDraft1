// Customers (A45): the one client of the engine routes under /api/customers (server/customers.ts). Plain async functions over app/lib/api.ts
// (cookies, authorize() and View as apply); nothing is cached. A read that fails is "unavailable" (never "none", invariant 6).
import { withAcknowledged } from "../../../lib/acknowledge";
import { api, ApiError, newKey } from "../../../lib/api";
import type { Channel, CustomerDetail, CustomerRow, LoadState } from "./panel";

export interface ListLoad {
  state: LoadState;
  customers: CustomerRow[];
}

/** The customer panel's read: `missing` is a 404 (the customer is not on this person's list), which is not a failed read. */
export interface DetailLoad {
  state: LoadState | "missing";
  detail: CustomerDetail | null;
}

export async function loadList(): Promise<ListLoad> {
  try {
    const r = await api<{ customers: CustomerRow[] }>("GET", "/api/customers");
    return { state: "ready", customers: r.customers };
  } catch {
    return { state: "unavailable", customers: [] };
  }
}

export async function loadDetail(id: string): Promise<DetailLoad> {
  try {
    return { state: "ready", detail: await api<CustomerDetail>("GET", `/api/customers/${encodeURIComponent(id)}`) };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return { state: "missing", detail: null };
    return { state: "unavailable", detail: null };
  }
}

const path = (id: string) => `/api/customers/${encodeURIComponent(id)}`;

/** Records a stop on these channels. The revision is the one read; a stale one is a 409. */
export async function recordStop(id: string, revision: number, channels: Channel[]): Promise<void> {
  await api("POST", `${path(id)}/do-not-contact`, { channels, revision });
}

/** Clears the stop on these channels (Owner or Admin). A recorded opt-out is a 409. */
export async function clearStop(id: string, revision: number, channels: Channel[]): Promise<void> {
  await api("DELETE", `${path(id)}/do-not-contact`, { channels, revision });
}

/** Merges customer `id` into `into`. One key stands for one attempt: a retry sends the same key. */
export async function mergeInto(id: string, into: string, revision: number, idempotencyKey: string, acknowledged: readonly string[] = []): Promise<{ id: string; mergedInto: string; revision: number }> {
  return api("POST", `${path(id)}/merge`, acknowledged.length ? withAcknowledged({ into, revision, idempotencyKey }, acknowledged) : { into, revision, idempotencyKey });
}

/** Undoes a merge of `id`; `revision` is the one the merge answered with. */
export async function undoMerge(id: string, revision: number): Promise<void> {
  await api("POST", `${path(id)}/merge/undo`, { revision });
}

export { newKey };
