/**
 * The canvass phone's queue and sync (A42c T2). A door result is turned into its exact POST text once, stored as a string, and every send uses that
 * same text, so a resend is a replay on the server and never `key_reused`. Only the signed-in member's items are ever sent.
 */
import { fingerprintText } from "@rooftec/domain";

import type { CanvassStore, OutboxItem } from "./canvass-store";
import { linkBackoffMs } from "./uploader";

export type FetchFn = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; credentials?: "same-origin"; signal?: AbortSignal }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

/** How long one send may take before it is given up as a network error (kept, and tried again after a backoff). */
export const SEND_TIMEOUT_MS = 30_000;

/**
 * Wraps a sender so that no request can stall for ever: after `ms` the request is aborted and the call rejects, which sync() treats as a network error
 * (decide(null): keep, back off). The timer also covers reading the error body, and is cleared as soon as a successful answer has arrived.
 */
export function withTimeout(fetchFn: FetchFn, ms: number = SEND_TIMEOUT_MS): FetchFn {
  return async (url, init) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetchFn(url, { ...init, signal: ctl.signal });
      if (res.status < 400) clearTimeout(timer);
      return {
        status: res.status,
        json: async () => {
          try {
            return await res.json();
          } finally {
            clearTimeout(timer);
          }
        },
      };
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  };
}

export type Decision =
  | { action: "remove" }
  | { action: "hold"; clearDoors: boolean }
  | { action: "keep"; backoff: boolean }
  | { action: "signin" };

/**
 * What to do with the server's answer. `status` is null for a network error. Pure.
 * 201 and 200 (replayed) leave the queue; a refusal is held; 403 is held and the doors cache goes (access ended); 401 asks for a sign-in;
 * 429, 5xx, a timeout and a network error keep the item and wait.
 */
export function decide(status: number | null, _errorCode?: string | null): Decision {
  if (status === null) return { action: "keep", backoff: true };
  if (status === 201 || status === 200) return { action: "remove" };
  if (status === 403) return { action: "hold", clearDoors: true };
  if (status === 401) return { action: "signin" };
  if (status === 409) return { action: "hold", clearDoors: false }; // the four named codes, and any other conflict: a retry would only repeat it
  if (status === 400 || status === 404) return { action: "hold", clearDoors: false };
  if (status === 429 || status === 408 || status >= 500) return { action: "keep", backoff: true };
  if (status >= 400) return { action: "hold", clearDoors: false };
  return { action: "keep", backoff: true };
}

export type EnqueueResult = { ok: true; item: OutboxItem } | { ok: false; refusal: "dnk_queued" | "dnk_reason_required" };

export interface EnqueueInput {
  membershipId: string;
  buildingId: string;
  status: string;
  dnkReason?: string | null;
  /** Warning fingerprints the person acknowledged (Gates 3): sent with the queued write, so a later sync needs no second question. */
  acknowledge?: readonly string[];
}

/** The server's warning for Not visited over a recorded door (server/canvass/routes.ts), as the phone can name it before the write is sent. */
export const NOT_VISITED_WARNING_KEY = "canvass.not_visited_after_recorded";

/**
 * The fingerprint of that warning for a door whose latest result is `from`: sha256 of the same text the server hashes (packages/domain acknowledge.ts).
 * If the server's latest result differs when the item syncs, the server answers 409 acknowledge_required and the item is held with the warning's
 * words (decide: a 409 is held, never dropped), so nothing is lost and nothing is sent twice.
 */
export const notVisitedFingerprint = (buildingId: string, from: string): Promise<string> =>
  ackFingerprint(buildingId, NOT_VISITED_WARNING_KEY, { from, to: "not_visited" });

/** The server's warning for a Do not knock with no reason (migration 364 lets the null reason through once it is acknowledged). */
export const DNK_WITHOUT_REASON_KEY = "canvass.dnk_without_reason";
export const dnkWithoutReasonFingerprint = (buildingId: string): Promise<string> => ackFingerprint(buildingId, DNK_WITHOUT_REASON_KEY, {});

async function ackFingerprint(buildingId: string, key: string, values: Record<string, unknown>): Promise<string> {
  const text = fingerprintText({ table: "building_index", id: buildingId }, { key, values });
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Queues one door result. The POST body is built here, once. A second result on a door that already has a queued Do not knock is refused: the
 * server would only hold it (the page shows the refusal).
 */
export async function enqueue(store: CanvassStore, input: EnqueueInput, now: () => Date = () => new Date()): Promise<EnqueueResult> {
  const isDnk = input.status === "do_not_knock";
  if (isDnk && !input.dnkReason && !input.acknowledge?.length) return { ok: false, refusal: "dnk_reason_required" };
  const queued = await store.listOutbox();
  if (queued.some((q) => q.buildingId === input.buildingId && q.dnk)) return { ok: false, refusal: "dnk_queued" };
  const id = crypto.randomUUID();
  const at = now().toISOString();
  const body = JSON.stringify({
    kind: "status",
    idempotencyKey: id,
    status: input.status,
    ...(isDnk && input.dnkReason ? { dnkReason: input.dnkReason } : {}),
    ...(input.acknowledge?.length ? { acknowledge: [...input.acknowledge] } : {}),
    observedAt: at,
  });
  const item = await store.addOutbox({
    id,
    membershipId: input.membershipId,
    buildingId: input.buildingId,
    status: input.status,
    dnk: isDnk,
    body,
    queuedAt: at,
    attempts: 0,
    nextTryAt: null,
  });
  return { ok: true, item };
}

export interface SyncSummary {
  sent: number;
  held: number;
  kept: number;
  needsSignIn: boolean;
  /** Items saved under another member on this phone: untouched, waiting for them. */
  othersWaiting: number;
}

export const eventUrl = (buildingId: string): string => `/api/canvass/buildings/${buildingId}/events`;

async function errorOf(res: { json(): Promise<unknown> }): Promise<{ code: string; message: string }> {
  try {
    const d = (await res.json()) as { error?: unknown; code?: unknown; message?: unknown } | null;
    const code = typeof d?.error === "string" ? d.error : typeof d?.code === "string" ? d.code : "";
    return { code, message: typeof d?.message === "string" ? d.message : "" };
  } catch {
    return { code: "", message: "" };
  }
}

/**
 * Sends the signed-in member's outbox, oldest first, and stops at the first item it keeps (so the order per building holds). Each item goes as
 * stored. `kept` is the number of this member's items still queued after the run.
 */
export async function sync(store: CanvassStore, fetchFn: FetchFn, membershipId: string, now: () => number = Date.now): Promise<SyncSummary> {
  const all = await store.listOutbox();
  const mine = all.filter((i) => i.membershipId === membershipId).sort((a, b) => a.seq - b.seq);
  const summary: SyncSummary = { sent: 0, held: 0, kept: 0, needsSignIn: false, othersWaiting: all.length - mine.length };
  for (let n = 0; n < mine.length; n++) {
    const item = mine[n]!;
    if (item.nextTryAt && Date.parse(item.nextTryAt) > now()) {
      summary.kept = mine.length - n;
      return summary;
    }
    let status: number | null = null;
    let err = { code: "", message: "" };
    try {
      const res = await fetchFn(eventUrl(item.buildingId), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: item.body,
        credentials: "same-origin",
      });
      status = res.status;
      if (status >= 400) err = await errorOf(res);
    } catch {
      status = null;
    }
    const d = decide(status, err.code);
    if (d.action === "remove") {
      await store.removeOutbox(item.id);
      summary.sent++;
    } else if (d.action === "hold") {
      await store.addHeld({
        id: item.id,
        membershipId: item.membershipId,
        buildingId: item.buildingId,
        status: item.status,
        body: item.body,
        code: err.code || `http_${status}`,
        message: err.message,
        heldAt: new Date(now()).toISOString(),
      });
      await store.removeOutbox(item.id);
      if (d.clearDoors) await store.clearDoors();
      summary.held++;
    } else if (d.action === "signin") {
      summary.needsSignIn = true;
      summary.kept = mine.length - n;
      return summary;
    } else {
      const attempts = item.attempts + 1;
      await store.updateOutbox(item.id, { attempts, nextTryAt: new Date(now() + linkBackoffMs(attempts)).toISOString() });
      summary.kept = mine.length - n;
      return summary;
    }
  }
  return summary;
}
