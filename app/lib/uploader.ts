import { nextChunk } from "@rooftec/domain";

import { getOriginal, type LocalError, type LocalPhoto, listPhotos, patchPhoto, removePhoto, setMeta } from "./photo-store";
import type { RoleKey } from "./people";

/**
 * The phone's upload loop (T8, photo-contract.md items 2–6, FX12).
 *
 *   1. Ask the server about photos already synced: a durable one leaves the phone; one the server no longer
 *      has (a wiped server, A10) is queued again.
 *   2. Send each queued photo: announce it by its id and fingerprint, then send its bytes in 1 MiB chunks from
 *      the server's offset. A cut connection stops the loop; the next run resumes where the server left off.
 *
 * When the server's photo store is S3, the register answer also carries an upload link (A52b): the phone sends the
 * whole file to that link with the given headers, then calls confirm. A cut upload starts again from byte 0 (the
 * photo's name is its fingerprint, so it still ends as one original). The disk path above stays as it is.
 *
 * One loop runs at a time per phone (Web Locks where available). Every state change is written to IndexedDB
 * before it is shown, so a restart shows the truth.
 */

export interface Me {
  userId: string;
  companyId: string;
  role: RoleKey;
}

export const CHUNK_BYTES = 1024 * 1024;

type Listener = (event: { kind: "changed" | "signed_out" | "offline" | "done" }) => void;
const listeners = new Set<Listener>();
export function onUploadEvent(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (kind: "changed" | "signed_out" | "offline" | "done") => listeners.forEach((fn) => fn({ kind }));

class Offline extends Error {}
class SignedOut extends Error {}

interface Answer {
  status: number;
  body: any;
}

async function call(method: string, path: string, init: { json?: unknown; bytes?: ArrayBuffer; range?: string; timeoutMs: number }): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: init.bytes
        ? { accept: "application/json", "content-type": "application/octet-stream", "content-range": init.range! }
        : init.json === undefined
          ? { accept: "application/json" }
          : { accept: "application/json", "content-type": "application/json" },
      body: init.bytes ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
      signal: AbortSignal.timeout(init.timeoutMs),
    });
  } catch {
    throw new Offline(); // no connection, a cut, or a timeout: all resume later
  }
  if (res.status === 401) throw new SignedOut();
  const text = await res.text().catch(() => "");
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  return { status: res.status, body };
}

/** Link-path retry waits: 30 s, 2 min, 10 min, then hourly (A52b). The disk path keeps its own 30 s timer. */
const LINK_BACKOFF_MS = [30_000, 120_000, 600_000];
const LINK_BACKOFF_LAST_MS = 3_600_000;
/** After this many failed link attempts a person must look: the photo is kept for the Owner. */
export const LINK_MAX_ATTEMPTS = 6;

/** The wait after the n-th failed link attempt (n starts at 1). */
export function linkBackoffMs(attempts: number): number {
  return LINK_BACKOFF_MS[attempts - 1] ?? LINK_BACKOFF_LAST_MS;
}

/** The PUT's time limit: five minutes, or longer for a big file on a slow connection (100 kB a second). */
export function putTimeoutMs(sizeBytes: number): number {
  return Math.max(300_000, Math.ceil(sizeBytes / 100_000) * 1000);
}

/** What the server's register answer carries on the S3 store: a presigned PUT for this one photo (A52b). */
export interface UploadLink {
  url: string;
  headers: Record<string, string>;
  contentLength: number;
  expiresAt: string;
}

/**
 * Sends the whole file to its link, exactly as signed. The link's address is another origin (the bucket): no cookie
 * goes with it, and the service worker leaves the request alone (it handles GET only). Content-Length is the
 * browser's own, from the body. Resolves with the bucket's status; a cut connection throws Offline.
 */
async function putToLink(link: UploadLink, bytes: ArrayBuffer): Promise<number> {
  try {
    const res = await fetch(link.url, { method: "PUT", headers: link.headers, body: bytes, credentials: "omit", signal: AbortSignal.timeout(putTimeoutMs(bytes.byteLength)) });
    await res.arrayBuffer().catch(() => undefined);
    return res.status;
  } catch {
    throw new Offline();
  }
}

/** The photos this member uploads: their own, or, for Owner/Admin, every photo of the company left on this phone. */
export function isMine(me: Me, p: LocalPhoto): boolean {
  return p.companyId === me.companyId && (me.role === "owner_admin" || p.userId === me.userId);
}

/** Whether the loop sends this photo without a tap. */
export function due(me: Me, p: LocalPhoto, jobIds: ReadonlySet<string>): boolean {
  if (p.nextTryAt && Date.parse(p.nextTryAt) > Date.now()) return false; // waiting out a link failure's backoff
  if (p.state === "queued" || p.state === "uploading") return true;
  if (p.state !== "failed" || !p.error) return false;
  if (p.error.next === "retry") return true;
  // Kept for recovery: the Owner's own sync recovers it; Crew retry once the job is theirs again.
  if (p.error.next === "recover") return me.role === "owner_admin" || jobIds.has(p.projectId);
  return false;
}

/** The server's refusal, sorted by what happens next. */
function refusal(answer: Answer): LocalError {
  const code = String(answer.body?.error ?? answer.status);
  const message = String(answer.body?.message ?? `The server answered ${answer.status}.`);
  if (answer.status === 403 || answer.status === 404) {
    return { code, next: "recover", message: answer.status === 404 ? "This job is not available to you. The photo stays on this phone for the Owner." : message };
  }
  if (code === "photo_id_conflict") return { code, next: "fix", message };
  if (answer.status === 507 || answer.status >= 500 || answer.status === 409 || answer.status === 422) return { code, next: "retry", message };
  return { code, next: "fix", message };
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fail(p: LocalPhoto, error: LocalError): Promise<void> {
  await patchPhoto(p.id, { state: "failed", error });
  emit("changed");
}

async function markSynced(p: LocalPhoto): Promise<void> {
  await patchPhoto(p.id, { state: "synced", sent: p.size, error: null, syncedAt: new Date().toISOString(), attempts: 0, nextTryAt: null });
  emit("changed");
}

/**
 * A failed attempt on the link path: the photo stays on the phone, shows why, and waits out an exponential backoff
 * (30 s, 2 min, 10 min, then hourly) instead of being tried every 30 seconds. After LINK_MAX_ATTEMPTS a person must
 * look: it is kept for the Owner. `next` "recover" keeps its meaning (kept until the job or the Owner takes it).
 */
export async function linkFailure(p: LocalPhoto, error: LocalError): Promise<void> {
  const attempts = (p.attempts ?? 0) + 1;
  if (attempts >= LINK_MAX_ATTEMPTS) {
    await patchPhoto(p.id, {
      state: "failed",
      attempts,
      nextTryAt: null,
      error: { code: error.code, next: "fix", message: `${error.message} It failed ${attempts} times. The photo is kept on this phone; tell the Owner.` },
    });
  } else {
    await patchPhoto(p.id, { state: "failed", attempts, nextTryAt: new Date(Date.now() + linkBackoffMs(attempts)).toISOString(), error });
  }
  emit("changed");
}

/** Step 1: what the server says about photos already synced. */
async function checkServer(me: Me, photos: LocalPhoto[]): Promise<void> {
  const synced = photos.filter((p) => p.state === "synced" && isMine(me, p));
  for (let i = 0; i < synced.length; i += 100) {
    const batch = synced.slice(i, i + 100);
    const answer = await call("GET", `/api/photos?ids=${batch.map((p) => p.id).join(",")}`, { timeoutMs: 20_000 });
    if (answer.status !== 200) return;
    const known = new Map<string, { durableAt: string | null; originalStored: boolean | null; bytesReceived: number }>(
      (answer.body as Array<{ id: string; durableAt: string | null; originalStored: boolean | null; bytesReceived: number }>).map((s) => [s.id, s]),
    );
    for (const p of batch) {
      const s = known.get(p.id);
      if (s?.durableAt) await removePhoto(p.id); // inside a completed backup: the phone may let go (A10/A11)
      else if (!s) await patchPhoto(p.id, { state: "queued", sent: 0, error: null }); // the server lost it: send again
      else if (s.originalStored === false) await patchPhoto(p.id, { state: "queued", sent: s.bytesReceived, error: null });
      else continue;
      emit("changed");
    }
  }
}

/** Step 2 for one photo. Throws Offline or SignedOut to stop the loop. */
async function uploadOne(me: Me, p: LocalPhoto): Promise<void> {
  await patchPhoto(p.id, { state: "uploading", error: null });
  emit("changed");
  const announced = await call("POST", "/api/photos", {
    timeoutMs: 20_000,
    json: {
      id: p.id,
      projectId: p.projectId,
      stage: p.stage,
      sectionId: p.sectionId,
      capturedAt: p.capturedAt,
      mime: p.mime,
      sizeBytes: p.size,
      sha256: p.sha256,
      ...(p.userId !== me.userId ? { capturedBy: p.userId } : {}),
    },
  });
  if (announced.status === 503 && announced.body?.error === "store_unavailable") return linkFailure(p, refusal(announced));
  if (announced.status !== 200 && announced.status !== 201) return fail(p, refusal(announced));
  const status = announced.body.photo as { state: string; bytesReceived: number; originalStored: boolean | null };
  if (status.state === "synced" && status.originalStored !== false) return markSynced(p);

  const original = await getOriginal(p.id);
  if (!original) return fail(p, { code: "missing_original", next: "fix", message: "This photo's original is missing from the phone. Tell the Owner." });
  const first = announced.body.upload as UploadLink | undefined;
  if (first) return uploadViaLink(me, p, first, original);
  let offset = status.bytesReceived;
  let mismatches = 0;
  for (;;) {
    const chunk = nextChunk(offset, p.size, CHUNK_BYTES);
    if (!chunk) return markSynced(p);
    const answer = await call("PUT", `/api/photos/${p.id}/content`, {
      timeoutMs: 120_000,
      bytes: original.slice(chunk.start, chunk.end),
      range: `bytes ${chunk.start}-${chunk.end - 1}/${p.size}`,
    });
    if (answer.status === 200) {
      offset = answer.body.bytesReceived;
      if (answer.body.state === "synced" && answer.body.originalStored !== false && offset === p.size) return markSynced(p);
      await patchPhoto(p.id, { sent: offset });
      emit("changed");
      continue;
    }
    if (answer.status === 409 && answer.body?.error === "offset_mismatch") {
      offset = Number(answer.body.offset);
      continue;
    }
    if (answer.status === 422 && answer.body?.error === "hash_mismatch") {
      // Either the bytes were damaged on the way (send again) or the phone's copy changed (a person must look).
      if ((await sha256Hex(original)) !== p.sha256) {
        return fail(p, { code: "changed_on_phone", next: "fix", message: "The copy on this phone changed after it was taken, so it cannot be sent as evidence. Keep the phone and tell the Owner." });
      }
      if (++mismatches >= 2) return fail(p, refusal(answer));
      offset = 0;
      continue;
    }
    return fail(p, refusal(answer));
  }
}

/**
 * The S3 path for one photo: the whole file to the link, then confirm. Two tries (the second with a fresh link, after
 * a refusal by the bucket, an expired link or a photo the server did not find). A cut connection restarts from byte 0
 * at the next run, after a backoff. Every failure is counted (linkFailure); a success resets the count.
 */
async function uploadViaLink(me: Me, p: LocalPhoto, first: UploadLink, original: ArrayBuffer): Promise<void> {
  let link = first;
  let last: LocalError = { code: "upload_refused", next: "retry", message: "The photo did not reach the server. It stays on the phone and is tried again." };
  // The copy on the phone must still be the photo it was when taken.
  const changedOnPhone = async () => original.byteLength !== p.size || (await sha256Hex(original)) !== p.sha256;
  const changed: LocalError = { code: "changed_on_phone", next: "fix", message: "The copy on this phone changed after it was taken, so it cannot be sent as evidence. Keep the phone and tell the Owner." };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      const again = await call("POST", "/api/photos", {
        timeoutMs: 20_000,
        json: {
          id: p.id,
          projectId: p.projectId,
          stage: p.stage,
          sectionId: p.sectionId,
          capturedAt: p.capturedAt,
          mime: p.mime,
          sizeBytes: p.size,
          sha256: p.sha256,
          ...(p.userId !== me.userId ? { capturedBy: p.userId } : {}),
        },
      });
      if (again.status === 503 && again.body?.error === "store_unavailable") return linkFailure(p, refusal(again));
      if (again.status !== 200 && again.status !== 201) return fail(p, refusal(again));
      if (again.body.photo?.state === "synced" && again.body.photo?.originalStored !== false) return markSynced(p);
      if (!again.body.upload) return linkFailure(p, last);
      link = again.body.upload as UploadLink;
    }
    let putStatus: number;
    try {
      putStatus = await putToLink(link, original);
    } catch (error) {
      if (!(error instanceof Offline) || (typeof navigator !== "undefined" && navigator.onLine === false)) throw error;
      // Online, yet the send threw: an S3 error answer without CORS headers looks like this, and the bytes may have
      // landed (only the answer was lost). Ask the server once before treating it as a cut.
      const asked = await call("POST", `/api/photos/${p.id}/confirm`, { timeoutMs: 60_000 });
      if (asked.status === 200 && asked.body.state === "synced" && asked.body.originalStored !== false) return markSynced(p);
      return linkFailure(p, { code: "upload_cut", next: "retry", message: "The connection to the photo store was cut. The photo stays on the phone and is tried again." });
    }
    if (putStatus === 400 || putStatus === 403) {
      // The bucket refused the bytes or the signature: if this phone's copy no longer matches what it announced, that
      // is the cause and a person must look; otherwise ask again with a fresh link.
      if (await changedOnPhone()) return fail(p, changed);
    }
    // 412: the bucket already holds this photo (the link says if-none-match: *), so go straight to confirm.
    if ((putStatus < 200 || putStatus >= 300) && putStatus !== 412) {
      last = { code: "bucket_refused", next: "retry", message: `The photo store refused the upload (${putStatus}). It stays on the phone and is tried again.` };
      continue;
    }
    const confirmed = await call("POST", `/api/photos/${p.id}/confirm`, { timeoutMs: 60_000 });
    if (confirmed.status === 200 && confirmed.body.state === "synced" && confirmed.body.originalStored !== false) return markSynced(p);
    if (confirmed.status === 422 && (confirmed.body?.error === "hash_mismatch" || confirmed.body?.error === "size_mismatch")) {
      // Either the bytes were damaged on the way (send again) or the phone's copy changed (a person must look).
      if (await changedOnPhone()) return fail(p, changed);
      last = refusal(confirmed);
      continue;
    }
    if (confirmed.status === 409 && confirmed.body?.error === "not_uploaded") {
      last = refusal(confirmed);
      continue;
    }
    if (confirmed.status === 409 && confirmed.body?.error === "existing_object") {
      // These bytes are already in the bucket under another person's photo: the Owner's recovery confirms it.
      return linkFailure(p, { code: "existing_object", next: "recover", message: String(confirmed.body.message) });
    }
    if (confirmed.status === 503) return linkFailure(p, refusal(confirmed));
    return fail(p, refusal(confirmed));
  }
  return linkFailure(p, last);
}

let running: Promise<void> | null = null;

/**
 * Runs the loop once: server check, then uploads. Safe to call often (after a capture, on reconnect, on a timer):
 * a second call while one runs waits for it.
 */
export function syncPhotos(me: Me, jobIds: ReadonlySet<string> = new Set()): Promise<void> {
  if (running) return running;
  const run = async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      emit("offline");
      return;
    }
    try {
      await checkServer(me, await listPhotos());
      for (const p of (await listPhotos()).filter((x) => isMine(me, x) && due(me, x, jobIds)).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))) {
        await uploadOne(me, p);
      }
      await setMeta("lastSync", new Date().toISOString());
    } catch (error) {
      // Leave an interrupted photo queued, with what the server last confirmed.
      for (const p of await listPhotos()) if (p.state === "uploading") await patchPhoto(p.id, { state: "queued" });
      emit("changed");
      if (error instanceof SignedOut) emit("signed_out");
      else if (error instanceof Offline) emit("offline");
      else throw error;
    }
  };
  const locked = () =>
    typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request("rooftec-photo-upload", { ifAvailable: true }, async (lock) => {
          if (lock) await run();
        })
      : run();
  running = (async () => {
    try {
      await locked();
    } finally {
      running = null;
      emit("done");
    }
  })();
  return running;
}

/** A tap on "Upload now": waiting out a backoff is skipped (the failure count stays), then the loop runs. */
export async function uploadNow(me: Me, jobIds: ReadonlySet<string>): Promise<void> {
  for (const p of await listPhotos()) if (p.nextTryAt) await patchPhoto(p.id, { nextTryAt: null });
  await syncPhotos(me, jobIds);
}

/** A tap on Retry: the photo goes back in the queue and the loop runs. */
export async function retryPhoto(me: Me, id: string, jobIds: ReadonlySet<string>): Promise<void> {
  await patchPhoto(id, { state: "queued", error: null, attempts: 0, nextTryAt: null });
  emit("changed");
  await syncPhotos(me, jobIds);
}
