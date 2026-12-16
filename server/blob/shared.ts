import type { Readable } from "node:stream";

/**
 * The blob store's shared part (G1, T8, A52b): the interface both adapters implement, its errors and the key an
 * original is stored under. Originals are content-addressed by SHA-256 inside each company's own namespace and are
 * never overwritten (photo-contract.md).
 */
export interface BlobStore {
  /** Which adapter this is: the phone sends chunks to the app (disk) or the whole photo to an upload link (s3). */
  readonly kind: "disk" | "s3";
  /** Bytes already received for a partial upload (0 when there is none). */
  partialSize(companyId: string, uploadId: string): Promise<number>;
  /** Writes a chunk at an offset of a partial upload, dropping anything after it. */
  writePartial(companyId: string, uploadId: string, offset: number, bytes: Buffer): Promise<void>;
  /** Checks the partial's SHA-256 and moves it into place under its hash. Returns the blob key. */
  commitPartial(companyId: string, uploadId: string, sha256: string, areaId?: string | null): Promise<string>;
  discardPartial(companyId: string, uploadId: string): Promise<void>;
  /**
   * Stores one whole original the server itself received (a job file, the model file sent in the POST, a Roof Layer
   * Studio file; owner 8, 2026-12-15). Checks the bytes against `sha256`, then writes them under the content-addressed
   * key, never over an object already there: the same bytes stored twice are one original. Returns the blob key.
   * Both adapters take it, so these files work the same on disk and in the S3 bucket.
   */
  put(companyId: string, sha256: string, bytes: Buffer, areaId?: string | null): Promise<string>;
  /** The stored size of a blob, or null when it is missing. */
  size(key: string): Promise<number | null>;
  read(key: string): Readable;
  /** The first bytes of a blob, enough to check the photo type. */
  readHead(key: string, bytes: number): Promise<Buffer>;
  /**
   * Removes one stored original (sample 2: removing the sample job deletes its files, and only those nothing else names). True when it was
   * there. The S3 store sends DeleteObject, which on the versioned bucket leaves a delete marker; the role may lack the right (it throws then).
   */
  delete(key: string): Promise<boolean>;
  /** The stored size and SHA-256 of a blob, or null when it is missing. The S3 store reads them from the bucket. */
  stat(key: string): Promise<BlobStat | null>;
  /**
   * An upload link for exactly one original (S3 store only; the disk store has none). The company comes from the
   * session, so a link can only name that company's folder.
   */
  uploadLink?(input: { companyId: string; sha256: string; sizeBytes: number; mime: string; areaId?: string | null }): Promise<UploadLink>;
}

export interface BlobStat {
  size: number;
  sha256: string;
  /** "bucket": the bucket's own verified SHA-256. "read_back": the bucket gave none, so the object was read and hashed. */
  source: "bucket" | "read_back" | "disk";
}

/** A presigned PUT for one object. The phone sends the whole file to `url` with exactly `headers`. */
export interface UploadLink {
  method: "PUT";
  url: string;
  /** The headers the phone must send. Content-Length is set by the browser and must equal `contentLength`. */
  headers: Record<string, string>;
  contentLength: number;
  expiresAt: string;
}

export class UnsupportedOnStoreError extends Error {}

export class HashMismatchError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super(`The upload's SHA-256 is ${actual}, not ${expected}.`);
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const KEY = /^companies\/[0-9a-f-]{36}\/(?:areas\/[0-9a-f-]{36}\/)?photos\/[0-9a-f]{2}\/[0-9a-f]{64}$/;

export function checkId(kind: string, id: string): string {
  if (!UUID.test(id)) throw new Error(`blob store: ${kind} must be a UUID`);
  return id.toLowerCase();
}

/**
 * The key an original is stored under: the company's namespace, then the area's when it is known (A60a), then its SHA-256.
 * With no area the key is the older shape, `companies/<company>/photos/<aa>/<sha256>`.
 */
export function photoKey(companyId: string, sha256: string, areaId?: string | null): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("blob store: sha256 must be 64 hex characters");
  const area = areaId ? `areas/${checkId("area id", areaId)}/` : "";
  return `companies/${checkId("company id", companyId)}/${area}photos/${sha256.slice(0, 2)}/${sha256}`;
}

