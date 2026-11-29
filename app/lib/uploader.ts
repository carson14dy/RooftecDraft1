import { nextChunk } from "@rooftec/domain";

import { getOriginal, type LocalError, type LocalPhoto, listPhotos, patchPhoto, removePhoto, setMeta } from "./photo-store";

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
  role: "owner_admin" | "estimator" | "crew";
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
    const res = await fetch(link.url, { method: "PUT", headers: link.headers, body: bytes, credentials: "omit", signal: AbortSignal.timeout(300_000) });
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
function due(me: Me, p: LocalPhoto, jobIds: ReadonlySet<string>): boolean {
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
  await patchPhoto(p.id, { state: "synced", sent: p.size, error: null, syncedAt: new Date().toISOString() });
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
 * a refusal by the bucket, an expired link or a photo the server did not find); a cut connection stops the loop and the
 * next run starts this photo again from byte 0.
 */
async function uploadViaLink(me: Me, p: LocalPhoto, first: UploadLink, original: ArrayBuffer): Promise<void> {
  let link = first;
  let last: LocalError = { code: "upload_refused", next: "retry", message: "The photo did not reach the server. It stays on the phone and is tried again." };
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
      if (again.status !== 200 && again.status !== 201) return fail(p, refusal(again));
      if (again.body.photo?.state === "synced" && again.body.photo?.originalStored !== false) return markSynced(p);
      if (!again.body.upload) return fail(p, last);
      link = again.body.upload as UploadLink;
    }
    const putStatus = await putToLink(link, original);
    // 412: the bucket already holds this photo (the link says if-none-match: *), so go straight to confirm.
    if ((putStatus < 200 || putStatus >= 300) && putStatus !== 412) {
      last = { code: "bucket_refused", next: "retry", message: `The photo store refused the upload (${putStatus}). It stays on the phone and is tried again.` };
      continue;
    }
    const confirmed = await call("POST", `/api/photos/${p.id}/confirm`, { timeoutMs: 60_000 });
    if (confirmed.status === 200 && confirmed.body.state === "synced" && confirmed.body.originalStored !== false) return markSynced(p);
    if (confirmed.status === 422 && (confirmed.body?.error === "hash_mismatch" || confirmed.body?.error === "size_mismatch")) {
      // Either the bytes were damaged on the way (send again) or the phone's copy changed (a person must look).
      if ((await sha256Hex(original)) !== p.sha256) {
        return fail(p, { code: "changed_on_phone", next: "fix", message: "The copy on this phone changed after it was taken, so it cannot be sent as evidence. Keep the phone and tell the Owner." });
      }
      last = refusal(confirmed);
      continue;
    }
    if (confirmed.status === 409 && confirmed.body?.error === "not_uploaded") {
      last = refusal(confirmed);
      continue;
    }
    return fail(p, refusal(confirmed));
  }
  return fail(p, last);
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

/** A tap on Retry: the photo goes back in the queue and the loop runs. */
export async function retryPhoto(me: Me, id: string, jobIds: ReadonlySet<string>): Promise<void> {
  await patchPhoto(id, { state: "queued", error: null });
  emit("changed");
  await syncPhotos(me, jobIds);
}
