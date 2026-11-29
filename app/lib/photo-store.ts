import type { PhotoStage } from "@rooftec/domain";

/**
 * The phone's own copy of every photo (T8, photo-contract.md items 1–4). IndexedDB, one database per origin:
 *
 *   * "photos" holds the small records: the capture context, the fingerprint, the upload state and a preview;
 *   * "bytes" holds each original, apart, so listing a hundred photos never loads their originals;
 *   * "meta" holds the last signed-in member and the morning pre-sync of today's jobs, for offline use.
 *
 * A photo and its original are written in one transaction, before any upload. A photo leaves the phone only
 * once the server reports it durable (inside a completed backup); nothing here deletes it before then.
 */

export type LocalState = "queued" | "uploading" | "failed" | "synced";

/** Why a photo failed, and what happens next: retried on its own, kept for the Owner, or waiting on a person. */
export interface LocalError {
  code: string;
  message: string;
  /** "retry": tried again at the next sync. "recover": access ended; kept for the Owner. "fix": a person must act. */
  next: "retry" | "recover" | "fix";
}

export interface LocalPhoto {
  id: string;
  companyId: string;
  /** Who took it. An Owner/Admin recovering it uploads it under this person's name. */
  userId: string;
  projectId: string;
  stage: PhotoStage;
  sectionId: string | null;
  capturedAt: string;
  mime: string;
  size: number;
  sha256: string;
  name: string;
  state: LocalState;
  /** Bytes the server holds, as far as the phone knows. */
  sent: number;
  error: LocalError | null;
  syncedAt: string | null;
  /** Failed sends to the server's upload link so far (S3 store). Zero or missing on the disk path. */
  attempts?: number;
  /** Earliest time the loop tries this photo again after a link failure (ISO time); missing when none is waiting. */
  nextTryAt?: string | null;
  /** A small JPEG preview, when the browser could decode the photo. */
  thumb: ArrayBuffer | null;
}

const DB_NAME = "rooftec";
const DB_VERSION = 1;
let opened: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      if (!db.objectStoreNames.contains("bytes")) db.createObjectStore("bytes");
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        opened = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      opened = null;
      reject(req.error ?? new Error("This phone's storage for Rooftec could not be opened."));
    };
    req.onblocked = () => reject(new Error("Close Rooftec's other tabs, then try again."));
  });
  return opened;
}

/** Runs `work` in one transaction and resolves once the transaction has committed. */
async function inTx<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => T): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("The phone's storage refused the change."));
    result = work(tx);
  });
}

const read = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** Saves a new photo and its original together. Throws QuotaExceededError when the phone is full. */
export function savePhoto(photo: LocalPhoto, original: ArrayBuffer): Promise<void> {
  return inTx(["photos", "bytes"], "readwrite", (tx) => {
    tx.objectStore("bytes").put(original, photo.id);
    tx.objectStore("photos").put(photo);
  });
}

export async function listPhotos(): Promise<LocalPhoto[]> {
  const db = await openDb();
  return read(db.transaction("photos").objectStore("photos").getAll() as IDBRequest<LocalPhoto[]>);
}

export async function getOriginal(id: string): Promise<ArrayBuffer | undefined> {
  const db = await openDb();
  return read(db.transaction("bytes").objectStore("bytes").get(id) as IDBRequest<ArrayBuffer | undefined>);
}

/** Changes a photo's record in one read-and-write transaction. Missing photos are left missing. */
export async function patchPhoto(id: string, patch: Partial<LocalPhoto>): Promise<void> {
  await inTx(["photos"], "readwrite", (tx) => {
    const store = tx.objectStore("photos");
    const req = store.get(id);
    req.onsuccess = () => {
      if (req.result) store.put({ ...(req.result as LocalPhoto), ...patch, id });
    };
  });
}

/** Removes a photo and its original: only once the server reports it durable. */
export function removePhoto(id: string): Promise<void> {
  return inTx(["photos", "bytes"], "readwrite", (tx) => {
    tx.objectStore("photos").delete(id);
    tx.objectStore("bytes").delete(id);
  });
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return read(db.transaction("meta").objectStore("meta").get(key) as IDBRequest<T | undefined>);
}

export function setMeta(key: string, value: unknown): Promise<void> {
  return inTx(["meta"], "readwrite", (tx) => {
    tx.objectStore("meta").put(value, key);
  });
}
