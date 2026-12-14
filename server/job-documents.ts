import { randomUUID } from "node:crypto";

import { canonicalJson } from "@rooftec/domain";
import type express from "express";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError } from "./authorize";
import { assertGcScope, assertJobVisible, jobFacts, SALES_NOT_YOURS } from "./job-scope";
import { memberNames } from "./agreements";
import type { BlobStore } from "./blob";
import { withTenant } from "./db";
import { headersOf, idParam } from "./http";
import { type MediaType, rawUpload } from "./raw-upload";
import { sha256Hex } from "./quote-pdf";

/**
 * Job documents (T15, migration 028; A10): receipts, delivery and return photos, shift code photos, inspection papers,
 * warranty registrations and field forms of a project, and a crew member's insurance, W-9, subcontract, workers'
 * compensation and exemption papers. The bytes live in the blob store (content-addressed, never overwritten); the row
 * keeps the key, the SHA-256, the media type and the size. A W-9 is only a file: no taxpayer number is read or kept.
 */

type Route = (action: Action, handler: (req: Request, actor: Actor, db: pg.PoolClient) => Promise<{ status?: number; body: unknown }>) => express.RequestHandler;

/** Kinds a project's document may have ("permit" is a permit file, A10; Crew never files one) (the crew member's kinds belong to /crew-members/:id/documents). */
export const PROJECT_DOCUMENT_KINDS = ["receipt", "return_photo", "delivery_photo", "shift_code_photo", "inspection_document", "warranty_registration", "field_form", "permit", "other", "insurance_paper", "supplier_file"] as const;
/** What assigned Crew may file (the 028 guard is the backstop). */
export const CREW_DOCUMENT_KINDS: readonly string[] = ["delivery_photo", "return_photo", "shift_code_photo", "field_form"];

const EXT: Record<MediaType, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
/** The extension a stored file's download name carries (the per-kind route and the Document screen's file route share it). */
export const fileExtensionOf = (mediaType: string): string => EXT[mediaType as MediaType] ?? "bin";

export interface StoredDocument {
  readonly id: string;
  readonly kind: string;
  readonly projectId: string | null;
  readonly crewMemberId: string | null;
  readonly sha256: string;
  readonly mediaType: string;
  readonly byteSize: number;
  readonly fileName: string | null;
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
  file_name: string | null;
  request_sha256: string;
  created_at: Date;
  created_by: string;
}
const COLS = "id, kind, project_id, crew_member_id, blob_key, sha256, media_type, byte_size, file_name, request_sha256, created_at, created_by";

const viewOf = (r: DocumentRow): StoredDocument => ({
  id: r.id,
  kind: r.kind,
  projectId: r.project_id,
  crewMemberId: r.crew_member_id,
  sha256: r.sha256,
  mediaType: r.media_type,
  byteSize: r.byte_size,
  fileName: r.file_name,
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
  /** The plain name the uploader typed (A28 S3); null when none. */
  readonly fileName?: string | null;
}

/**
 * Writes the blob (the photos' content-addressed key, so the same bytes are stored once), then the row. A replay by the
 * same key and request returns the stored row; the same key for another request is refused. The row's guard decides who
 * may file which kind.
 */
export async function storeJobDocument(c: pg.PoolClient, blobs: BlobStore, i: StoreInput): Promise<{ document: StoredDocument; created: boolean }> {
  if ((i.projectId === undefined) === (i.crewMemberId === undefined)) throw new TypeError("a document belongs to a project or to a crew member");
  // Concurrent requests with one idempotency key run one after the other, so the later ones find the first's row and replay it.
  await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [i.key]);
  const { rows: replay } = await c.query<DocumentRow>(`select ${COLS} from job_document where idempotency_key = $1`, [i.key]);
  if (replay[0]) {
    if (replay[0].request_sha256 !== i.requestSha256) throw keyReused();
    return { document: viewOf(replay[0]), created: false };
  }
  const sha256 = sha256Hex(i.bytes);
  const { rows: company } = await c.query<{ id: string }>("select app_company_id() as id");
  const uploadId = randomUUID();
  await blobs.writePartial(company[0]!.id, uploadId, 0, i.bytes);
  // A project's file is keyed under the job's area (A60a); a crew member's document has none.
  const areaId = i.projectId ? ((await c.query<{ area_id: string | null }>("select area_id from project where id = $1", [i.projectId])).rows[0]?.area_id ?? null) : null;
  const blobKey = await blobs.commitPartial(company[0]!.id, uploadId, sha256, areaId);
  const { rows } = await c.query<DocumentRow>(
    `insert into job_document (company_id, project_id, crew_member_id, kind, blob_key, sha256, media_type, byte_size, file_name, idempotency_key, request_sha256)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning ${COLS}`,
    [i.projectId ?? null, i.crewMemberId ?? null, i.kind, blobKey, sha256, i.mediaType, i.bytes.length, i.fileName ?? null, i.key, i.requestSha256],
  );
  return { document: viewOf(rows[0]!), created: true };
}

/** The request fingerprint of one upload: where it belongs, its kind and the bytes' hash, never the key. */
export const uploadFingerprint = (owner: { projectId?: string; crewMemberId?: string }, kind: string, bytes: Buffer, mediaType: string, extra: Record<string, unknown> = {}) =>
  sha256Hex(canonicalJson({ ...owner, kind, mediaType, sha256: sha256Hex(bytes), ...extra }));

/** What the uploader typed as the file's name (A28 S3): URL-decoded, trimmed, 1 to 200 characters, a plain name (no path, no control character). */
export function fileNameOf(header: string | string[] | undefined): string | null {
  if (header === undefined) return null;
  let name: string;
  try {
    name = decodeURIComponent(String(header)).trim();
  } catch {
    throw new HttpError(400, "invalid", "x-rooftec-file-name must be a URL-encoded name.");
  }
  if (name === "") return null;
  // eslint-disable-next-line no-control-regex
  if (name.length > 200 || /[\\/\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, "invalid", "A file name is a plain name of at most 200 characters, with no slash or control character.");
  return name;
}

/** The four kinds a job file may have since A28 (W34, permissions.md "Job files"); every other kind is an older operational kind. */
const W34_KINDS: readonly string[] = ["permit", "insurance_paper", "other", "supplier_file"];
export const isW34Kind = (kind: string): boolean => W34_KINDS.includes(kind);

/**
 * Who opens a project file. The four W34 kinds follow permissions.md "Job files" (A28; the design's pgFileMay): a permit, everyone who
 * may open the job; the General contractor, only files he filed himself besides; a supplier file, the Owner or an Admin; Insurance and
 * Other, the Owner or an Admin and whoever owns the job (the Project manager, Sales on a job they sold). Every older operational kind
 * (receipt, delivery, return and shift code photos, inspection papers, warranty registrations, field forms) keeps the rule it had before
 * A28: the company's photos right (photo.read: the Owner or an Admin and the General contractor); Crew are refused on the download route.
 */
export async function mayOpenProjectFile(c: pg.PoolClient, actor: Actor, projectId: string, kind: string, createdBy: string): Promise<boolean> {
  if (!W34_KINDS.includes(kind)) return can(actor, "photo.read");
  if (kind === "permit") return true;
  if (actor.role === "general_contractor") return createdBy === actor.userId;
  if (actor.role === "crew") return false;
  if (kind === "supplier_file") return actor.role === "owner_admin";
  if (actor.role === "owner_admin") return true;
  return (await jobFacts(c, actor, projectId)).own;
}

export function registerJobDocumentRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;

  // A project's document (A28 S3, W34: Add file). Owner/Admin any kind. Of the four W34 kinds the Project manager files any but a supplier file,
  // Sales on a job they sold, the General contractor on a job assigned to him; an older kind only the Owner/Admin and Crew; Crew only the four field kinds and only on a job assigned to them. The database's
  // guard (102) asks the same again. Every role holds company.read; the role and job checks below and in the guard decide.
  api.post(
    "/projects/:id/job-documents",
    rawUpload({ db, auth }, "company.read", async (req, actor, c, file) => {
      const projectId = idParam(req);
      const kind = String(req.headers["x-rooftec-kind"] ?? "");
      if (actor.role === "crew" && !CREW_DOCUMENT_KINDS.includes(kind)) {
        throw new HttpError(403, "forbidden", "Crew file only delivery, return and shift code photos and field forms.");
      }
      if (!(PROJECT_DOCUMENT_KINDS as readonly string[]).includes(kind)) {
        throw new HttpError(400, "invalid", `x-rooftec-kind must be one of ${PROJECT_DOCUMENT_KINDS.join(", ")}.`);
      }
      // An older operational kind keeps its pre-A28 filers: the Owner or an Admin, and Crew (the four field kinds) on an assigned job.
      if (!isW34Kind(kind) && actor.role !== "owner_admin" && actor.role !== "crew") throw new HttpError(403, "forbidden", "Your role does not add this kind of file.");
      if (kind === "supplier_file" && actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin adds a supplier file.");
      const fileName = fileNameOf(req.headers["x-rooftec-file-name"]);
      const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
      if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
      await assertJobVisible(c, actor, projectId);
      await assertGcScope(c, actor, projectId, "assigned"); // W34: the job assigned to him
      if (actor.role === "estimator" && !(await jobFacts(c, actor, projectId)).own) throw new HttpError(403, "not_your_job", SALES_NOT_YOURS);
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
        fileName,
        requestSha256: uploadFingerprint({ projectId }, kind, file.bytes, file.mediaType, fileName === null ? {} : { fileName }),
      });
      return { status: out.created ? 201 : 200, body: { document: out.document } };
    }),
  );

  // A28: a job's files the caller may open (no bytes). A file a person may not open is not listed for them.
  api.get(
    "/projects/:id/job-documents",
    route("company.read", async (req, actor, c) => {
      if (actor.role === "crew") throw new HttpError(403, "forbidden", "Your role does not allow this.");
      const projectId = idParam(req);
      const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
      if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
      await assertJobVisible(c, actor, projectId);
      const { rows } = await c.query<DocumentRow>(`select ${COLS} from job_document where project_id = $1 order by created_at desc, id`, [projectId]);
      const visible: DocumentRow[] = [];
      for (const r of rows) if (await mayOpenProjectFile(c, actor, projectId, r.kind, r.created_by)) visible.push(r);
      const names = await memberNames(c, visible.map((r) => r.created_by));
      return { body: { documents: visible.map((r) => ({ id: r.id, kind: r.kind, fileName: r.file_name, createdBy: names.get(r.created_by) ?? null, createdAt: r.created_at.toISOString() })) } };
    }),
  );

  // The bytes, as stored. A project file opens by its kind (mayOpenProjectFile); a crew member's needs crew.manage. Never cached.
  api.get("/job-documents/:id", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "company.read");
      const id = idParam(req);
      const row = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        const { rows } = await c.query<DocumentRow>(`select ${COLS} from job_document where id = $1`, [id]);
        await assertJobVisible(c, actor, rows[0]?.project_id); // A47: a deleted job's document is 404 for all but the Owner or an Admin
        // A28: a project file is opened by its kind's rule (mayOpenProjectFile); one a person may not open answers as one that is not there (Crew keep the refusal below).
        if (rows[0]?.project_id && actor.role !== "crew" && isW34Kind(rows[0].kind) && !(await mayOpenProjectFile(c, actor, rows[0].project_id, rows[0].kind, rows[0].created_by))) return undefined;
        return rows[0];
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      // A W34 kind was filtered above (404). An older kind keeps its pre-A28 refusal: photo.read (403); Crew are refused on every project file (403).
      const refused = row.crew_member_id ? !can(actor, "crew.manage") : actor.role === "crew" || (!isW34Kind(row.kind) && !can(actor, "photo.read"));
      if (refused) throw new HttpError(403, "forbidden", "Your role does not allow this.");
      const size = await blobs.size(row.blob_key);
      if (size !== row.byte_size) throw new HttpError(410, "original_missing", "The file is not on the server. A backup holds it.");
      res.status(200);
      res.setHeader("content-type", row.media_type);
      res.setHeader("content-length", String(size));
      res.setHeader("content-disposition", `attachment; filename="${row.id}.${fileExtensionOf(row.media_type)}"`);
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
