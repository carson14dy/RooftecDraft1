import { randomUUID } from "node:crypto";

import { canonicalJson, PHOTO_MAX_BYTES } from "@rooftec/domain";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError } from "./authorize";
import type { BlobStore } from "./blob";
import { withTenant } from "./db";
import { headersOf, idParam } from "./http";
import { sha256Hex } from "./quote-pdf";

/**
 * Job documents (T15, migration 028): receipts, delivery and return photos, shift code photos, inspection papers,
 * warranty registrations and field forms of a project, and a crew member's insurance, W-9, subcontract, workers'
 * compensation and exemption papers. The bytes live in the blob store (content-addressed, never overwritten); the row
 * keeps the key, the SHA-256, the media type and the size. A W-9 is only a file: no taxpayer number is read or kept.
 */

type Route = (action: Action, handler: (req: Request, actor: Actor, db: pg.PoolClient) => Promise<{ status?: number; body: unknown }>) => express.RequestHandler;

/** Kinds a project's document may have (the crew member's kinds belong to /crew-members/:id/documents). */
export const PROJECT_DOCUMENT_KINDS = ["receipt", "return_photo", "delivery_photo", "shift_code_photo", "inspection_document", "warranty_registration", "field_form", "other"] as const;
/** What assigned Crew may file (the 028 guard is the backstop). */
export const CREW_DOCUMENT_KINDS: readonly string[] = ["delivery_photo", "return_photo", "shift_code_photo", "field_form"];

export const MEDIA = ["application/pdf", "image/jpeg", "image/png"] as const;
export type MediaType = (typeof MEDIA)[number];
const MAGIC: Record<MediaType, number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};
const EXT: Record<MediaType, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export interface StoredDocument {
  readonly id: string;
  readonly kind: string;
  readonly projectId: string | null;
  readonly crewMemberId: string | null;
  readonly sha256: string;
  readonly mediaType: string;
  readonly byteSize: number;
  readonly createdAt: string;
}

interface DocumentRow {
  id: string;
  kind: string;
  project_id: string | null;
  crew_member_id: string | null;
  blob_key: string;
  sha256: string;
  media_type: string;
  byte_size: number;
  request_sha256: string;
  created_at: Date;
}
const COLS = "id, kind, project_id, crew_member_id, blob_key, sha256, media_type, byte_size, request_sha256, created_at";

const viewOf = (r: DocumentRow): StoredDocument => ({
  id: r.id,
  kind: r.kind,
  projectId: r.project_id,
  crewMemberId: r.crew_member_id,
  sha256: r.sha256,
  mediaType: r.media_type,
  byteSize: r.byte_size,
  createdAt: r.created_at.toISOString(),
});

export const keyReused = () => new HttpError(409, "key_reused", "This key was already used for a different request.");

export interface StoreInput {
  readonly projectId?: string;
  readonly crewMemberId?: string;
  readonly kind: string;
  readonly bytes: Buffer;
  readonly mediaType: MediaType;
  readonly key: string;
  readonly requestSha256: string;
}

/**
 * Writes the blob (the photos' content-addressed key, so the same bytes are stored once), then the row. A replay by the
 * same key and request returns the stored row; the same key for another request is refused. The row's guard decides who
 * may file which kind.
 */
export async function storeJobDocument(c: pg.PoolClient, blobs: BlobStore, i: StoreInput): Promise<{ document: StoredDocument; created: boolean }> {
  if ((i.projectId === undefined) === (i.crewMemberId === undefined)) throw new TypeError("a document belongs to a project or to a crew member");
  const { rows: replay } = await c.query<DocumentRow>(`select ${COLS} from job_document where idempotency_key = $1`, [i.key]);
  if (replay[0]) {
    if (replay[0].request_sha256 !== i.requestSha256) throw keyReused();
    return { document: viewOf(replay[0]), created: false };
  }
  const sha256 = sha256Hex(i.bytes);
  const { rows: company } = await c.query<{ id: string }>("select app_company_id() as id");
  const uploadId = randomUUID();
  await blobs.writePartial(company[0]!.id, uploadId, 0, i.bytes);
  const blobKey = await blobs.commitPartial(company[0]!.id, uploadId, sha256);
  const { rows } = await c.query<DocumentRow>(
    `insert into job_document (company_id, project_id, crew_member_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${COLS}`,
    [i.projectId ?? null, i.crewMemberId ?? null, i.kind, blobKey, sha256, i.mediaType, i.bytes.length, i.key, i.requestSha256],
  );
  return { document: viewOf(rows[0]!), created: true };
}

/** The request fingerprint of one upload: where it belongs, its kind and the bytes' hash, never the key. */
export const uploadFingerprint = (owner: { projectId?: string; crewMemberId?: string }, kind: string, bytes: Buffer, mediaType: string, extra: Record<string, unknown> = {}) =>
  sha256Hex(canonicalJson({ ...owner, kind, mediaType, sha256: sha256Hex(bytes), ...extra }));

export interface UploadedFile {
  readonly bytes: Buffer;
  readonly mediaType: MediaType;
  readonly key: string;
}

const tooLarge = () => new HttpError(413, "too_large", `A document is at most ${PHOTO_MAX_BYTES / 1_000_000} MB (PHO-3): send it at a lower resolution, or as separate files.`);

/**
 * A raw-bytes POST (a PDF, JPEG or PNG): authorized before the body is read, a declared length over PHO-3 refused before
 * reading, the media type and magic bytes checked, then the handler runs in the caller's tenant context. The idempotency
 * key is the header x-rooftec-idempotency-key; x-rooftec-sha256, when sent, must match the bytes.
 */
export function rawUpload(
  deps: { db: pg.Pool; auth: Auth },
  action: Action,
  handler: (req: Request, actor: Actor, c: pg.PoolClient, file: UploadedFile) => Promise<{ status?: number; body: unknown }>,
): express.RequestHandler {
  const parse = express.raw({ type: [...MEDIA], limit: PHOTO_MAX_BYTES });
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(deps.auth, deps.db, headersOf(req)), action);
      const declared = Number(req.headers["content-length"] ?? Number.NaN);
      if (Number.isFinite(declared) && declared > PHOTO_MAX_BYTES) throw tooLarge();
      await new Promise<void>((resolve, reject) =>
        parse(req, res, (err?: unknown) => (err ? reject((err as { type?: string }).type === "entity.too.large" ? tooLarge() : err) : resolve())),
      );
      const mediaType = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase() as MediaType;
      const bytes = req.body as unknown;
      if (!MEDIA.includes(mediaType) || !Buffer.isBuffer(bytes) || bytes.length < 5) throw new HttpError(400, "invalid", "Send the document as a PDF, JPEG or PNG.");
      if (!MAGIC[mediaType].every((byte, n) => bytes[n] === byte)) throw new HttpError(400, "invalid", `The bytes are not a ${mediaType} file.`);
      const claimed = req.headers["x-rooftec-sha256"];
      if (claimed !== undefined && claimed !== sha256Hex(bytes)) throw new HttpError(400, "hash_mismatch", "x-rooftec-sha256 must be the SHA-256 of the bytes sent; the file changed on the way.");
      const key = req.headers["x-rooftec-idempotency-key"];
      if (typeof key !== "string" || key.length < 8 || key.length > 190) throw new HttpError(400, "invalid", "x-rooftec-idempotency-key must be 8 to 190 characters.");
      const out = await withTenant(deps.db, { companyId: actor.companyId, userId: actor.userId }, (c) => handler(req, actor, c, { bytes, mediaType, key }));
      res.status(out.status ?? 200).json(out.body);
    } catch (error) {
      next(error);
    }
  };
}

export function registerJobDocumentRoutes(api: express.Router, _route: Route, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;

  // A project's document. Owner/Admin any kind; Crew only the four field kinds and only on a job assigned to them.
  api.post(
    "/projects/:id/job-documents",
    rawUpload({ db, auth }, "photo.upload", async (req, actor, c, file) => {
      const projectId = idParam(req);
      const kind = String(req.headers["x-rooftec-kind"] ?? "");
      if (actor.role === "crew" && !CREW_DOCUMENT_KINDS.includes(kind)) {
        throw new HttpError(403, "forbidden", "Crew file only delivery, return and shift code photos and field forms.");
      }
      if (!(PROJECT_DOCUMENT_KINDS as readonly string[]).includes(kind)) {
        throw new HttpError(400, "invalid", `x-rooftec-kind must be one of ${PROJECT_DOCUMENT_KINDS.join(", ")}.`);
      }
      const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
      if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
      if (actor.role === "crew") {
        const { rows } = await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [projectId, actor.userId]);
        if (!rows[0]) throw new HttpError(403, "not_assigned", "This job is not assigned to you.");
      }
      const out = await storeJobDocument(c, blobs, {
        projectId,
        kind,
        bytes: file.bytes,
        mediaType: file.mediaType,
        key: file.key,
        requestSha256: uploadFingerprint({ projectId }, kind, file.bytes, file.mediaType),
      });
      return { status: out.created ? 201 : 200, body: { document: out.document } };
    }),
  );

  // The bytes, as stored. A project's document needs photo.read; a crew member's needs crew.manage. Never cached.
  api.get("/job-documents/:id", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "company.read");
      const id = idParam(req);
      const row = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        const { rows } = await c.query<DocumentRow>(`select ${COLS} from job_document where id = $1`, [id]);
        return rows[0];
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      if (!can(actor, row.crew_member_id ? "crew.manage" : "photo.read")) throw new HttpError(403, "forbidden", "Your role does not allow this.");
      const size = await blobs.size(row.blob_key);
      if (size !== row.byte_size) throw new HttpError(410, "original_missing", "The file is not on the server. A backup holds it.");
      res.status(200);
      res.setHeader("content-type", row.media_type);
      res.setHeader("content-length", String(size));
      res.setHeader("content-disposition", `attachment; filename="${row.id}.${EXT[row.media_type as MediaType] ?? "bin"}"`);
      res.setHeader("content-security-policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("x-content-type-options", "nosniff");
      res.setHeader("x-rooftec-document-sha256", row.sha256);
      res.setHeader("etag", `"${row.sha256}"`);
      const stream = blobs.read(row.blob_key);
      stream.on("error", next);
      stream.pipe(res);
    } catch (error) {
      next(error);
    }
  });
}
