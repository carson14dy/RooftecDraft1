import { PHOTO_MAX_BYTES, sniffPhotoType } from "@rooftec/domain";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, HttpError } from "./authorize";
import { type BlobStore, photoKey, type UploadLink } from "./blob";
import { randomUUID } from "node:crypto";
import { withTenant } from "./db";
import { type Handler, headersOf, idParam } from "./http";
import { assertJobVisible } from "./job-scope";
import { sha256Hex } from "./quote-pdf";

/**
 * A job's model file (A28, migration 100): one picture (PNG, JPEG or WebP) the Owner or an Admin attaches, shown on the
 * house card as an illustration. No area, quantity or price is read from it.
 *
 *   * Owner or an Admin only, checked here on the server (403 for every other role).
 *   * The type is read from the bytes' first bytes, never from the name or the sent type.
 *   * The bytes sit in the blob store under the photos' content-addressed key (company, then SHA-256), never overwritten,
 *     and never in git. They are written the way photos are on both stores: the disk store takes the bytes in the POST;
 *     the S3 store answers the POST with an upload link for the one object, and POST .../confirm reads the object's size
 *     and SHA-256 from the bucket before the row is made (server/photos.ts).
 *   * One live row per job. A replacement ends the earlier row in the same transaction and keeps it.
 *   * Idempotent: attaching the file the job already holds live (same SHA-256) answers with that row and changes nothing.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/**
 * The most a model file may be: PHO-3, the largest single photo (docs/spec/constants.md, 50 MB). It is stored the way a photo is (the
 * same content-addressed key), so it follows the photo cap from the generated constants, not a number of its own.
 */
export const MODEL_FILE_MAX_BYTES = PHOTO_MAX_BYTES;
const MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
type ModelMedia = (typeof MEDIA_TYPES)[number];

interface ModelRow {
  id: string;
  project_id: string;
  blob_key: string;
  sha256: string;
  byte_size: number;
  file_name: string;
  media_type: ModelMedia;
  attached_by: string;
  attached_at: Date;
  revision: number;
}
const COLS = "id, project_id, blob_key, sha256, byte_size, file_name, media_type, attached_by, attached_at, revision";

export interface ModelFileRecord {
  id: string;
  projectId: string;
  sha256: string;
  byteSize: number;
  fileName: string;
  mediaType: string;
  attachedBy: string;
  attachedAt: string;
  revision: number;
}
const viewOf = (r: ModelRow): ModelFileRecord => ({
  id: r.id,
  projectId: r.project_id,
  sha256: r.sha256,
  byteSize: r.byte_size,
  fileName: r.file_name,
  mediaType: r.media_type,
  attachedBy: r.attached_by,
  attachedAt: r.attached_at.toISOString(),
  revision: r.revision,
});

const tooLarge = () => new HttpError(413, "too_large", `A model file is at most ${MODEL_FILE_MAX_BYTES / 1_000_000} MB (PHO-3).`);
const notAnImage = () => new HttpError(415, "not_an_image", "The model file must be a PNG, JPEG or WebP picture. Its bytes are not one. Nothing was saved.");

/** A file name for display: no path, no control characters, at most 200 characters. */
function cleanName(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "";
  const base = s.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  return base || "model";
}

/** A store call that fails other than "missing" is "the store did not answer" (503), with no bucket detail. */
async function storeCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
    console.error(`model file store: ${e?.name ?? "error"} (HTTP ${e?.$metadata?.httpStatusCode ?? "none"})`);
    throw new HttpError(503, "store_unavailable", "The file store did not answer. Try again later.");
  }
}

export function registerProjectModelRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;

  async function liveJob(c: pg.PoolClient, projectId: string): Promise<void> {
    const { rows } = await c.query("select 1 from project where id = $1 and deleted_at is null", [projectId]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  }

  async function live(c: pg.PoolClient, projectId: string): Promise<ModelRow | undefined> {
    const { rows } = await c.query<ModelRow>(`select ${COLS} from job_model_file where project_id = $1 and ended_at is null`, [projectId]);
    return rows[0];
  }

  /** Crew open a job only when it is assigned to them (the same rule as their job view). */
  async function assertMayOpen(c: pg.PoolClient, actor: Actor, projectId: string): Promise<void> {
    await assertJobVisible(c, actor, projectId);
    const { rows: job } = await c.query("select 1 from project where id = $1", [projectId]);
    if (!job[0]) throw new HttpError(404, "not_found", "Not found.");
    if (actor.role === "crew") {
      const { rows } = await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [projectId, actor.userId]);
      if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    }
  }

  /** The Owner or an Admin, before any body is read. */
  async function ownerOrAdmin(req: Request): Promise<Actor> {
    const actor = authorize(await resolveActor(auth, db, headersOf(req)), "company.read");
    if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin attaches a model file.");
    return actor;
  }

  /** The job's area (A60a), which its new file's key carries; null when the job has none. */
  async function areaOf(c: pg.PoolClient, projectId: string): Promise<string | null> {
    const { rows } = await c.query<{ area_id: string | null }>("select area_id from project where id = $1", [projectId]);
    return rows[0]?.area_id ?? null;
  }

  interface Meta {
    sha256: string;
    sizeBytes: number;
    fileName: string;
    mime: ModelMedia;
  }

  /**
   * The object is in the store under the company's key. Its size and SHA-256 are read from the store and must match what the
   * request said, and its first bytes must be the declared picture type. Then, in this transaction, the earlier live row is
   * ended and the new one made. The same file already live answers as it is.
   */
  async function attach(c: pg.PoolClient, actor: Actor, projectId: string, m: Meta): Promise<{ status: number; body: { modelFile: ModelFileRecord; created: boolean } }> {
    await liveJob(c, projectId);
    await c.query("select pg_advisory_xact_lock(hashtextextended('model-file:' || $1::text, 0))", [projectId]);
    const current = await live(c, projectId);
    if (current && current.sha256 === m.sha256) return { status: 200, body: { modelFile: viewOf(current), created: false } };
    // The key with the job's area, then the older key without it (a link issued before areas).
    const areaId = await areaOf(c, projectId);
    let key = photoKey(actor.companyId, m.sha256, areaId);
    let found = await storeCall(() => blobs.stat(key));
    if (!found && areaId) {
      key = photoKey(actor.companyId, m.sha256);
      found = await storeCall(() => blobs.stat(key));
    }
    if (!found) throw new HttpError(409, "not_uploaded", "The store does not hold this file yet. Send it again from the start.");
    if (found.size !== m.sizeBytes) throw new HttpError(422, "size_mismatch", `The file in the store is ${found.size} bytes, not ${m.sizeBytes}. Nothing was saved.`);
    if (found.sha256 !== m.sha256) throw new HttpError(422, "hash_mismatch", "The bytes in the store do not match the file's fingerprint. Nothing was saved.");
    const head = await storeCall(() => blobs.readHead(key, 12));
    if (sniffPhotoType(head) !== m.mime) throw notAnImage();
    if (current) await c.query("update job_model_file set ended_by = $2, ended_at = now() where id = $1", [current.id, actor.userId]);
    const { rows } = await c.query<ModelRow>(
      `insert into job_model_file (company_id, project_id, blob_key, sha256, byte_size, file_name, media_type, attached_by)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning ${COLS}`,
      [projectId, key, m.sha256, m.sizeBytes, m.fileName, m.mime, actor.userId],
    );
    return { status: 201, body: { modelFile: viewOf(rows[0]!), created: true } };
  }

  const tenant = <T>(actor: Actor, work: (c: pg.PoolClient) => Promise<T>) => withTenant(db, { companyId: actor.companyId, userId: actor.userId }, work);
  const rawBody = express.raw({ type: [...MEDIA_TYPES, "application/octet-stream"], limit: MODEL_FILE_MAX_BYTES });

  /** The declared request of the S3 path, checked before a link is made. */
  function metaFrom(body: unknown): Meta {
    const b = (body ?? {}) as Record<string, unknown>;
    const mime = typeof b.mime === "string" ? b.mime : "";
    if (!(MEDIA_TYPES as readonly string[]).includes(mime)) throw new HttpError(400, "invalid", "mime must be image/png, image/jpeg or image/webp.");
    const sizeBytes = typeof b.sizeBytes === "number" ? b.sizeBytes : NaN;
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 12) throw new HttpError(400, "invalid", "sizeBytes must be the file's size in bytes.");
    if (sizeBytes > MODEL_FILE_MAX_BYTES) throw tooLarge();
    const sha256 = typeof b.sha256 === "string" ? b.sha256 : "";
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new HttpError(400, "invalid", "sha256 must be the file's SHA-256 in lower-case hex.");
    return { sha256, sizeBytes, mime: mime as ModelMedia, fileName: cleanName(b.fileName) };
  }

  // Attach (or replace). Disk store: the bytes in the body. S3 store: a JSON request that is answered with an upload link.
  api.post("/projects/:id/model-file", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = await ownerOrAdmin(req);
      const projectId = idParam(req);
      const declared = Number(req.headers["content-length"] ?? Number.NaN);
      if (Number.isFinite(declared) && declared > MODEL_FILE_MAX_BYTES && !blobs.uploadLink) throw tooLarge();

      if (blobs.uploadLink) {
        const m = metaFrom(req.body);
        const out = await tenant(actor, async (c): Promise<{ status: number; body: unknown }> => {
          await liveJob(c, projectId);
          const current = await live(c, projectId);
          if (current && current.sha256 === m.sha256) return { status: 200, body: { modelFile: viewOf(current), created: false } };
          const areaId = await areaOf(c, projectId);
          const upload: UploadLink = await storeCall(() => blobs.uploadLink!({ companyId: actor.companyId, sha256: m.sha256, sizeBytes: m.sizeBytes, mime: m.mime, areaId }));
          return { status: 200, body: { upload, created: false } };
        });
        res.status(out.status).json(out.body);
        return;
      }

      await new Promise<void>((resolve, reject) =>
        rawBody(req, res, (err?: unknown) => (err ? reject((err as { type?: string }).type === "entity.too.large" ? tooLarge() : err) : resolve())),
      );
      const bytes = req.body as unknown;
      if (!Buffer.isBuffer(bytes) || bytes.length < 12) throw new HttpError(400, "invalid", "Send the model file's bytes as image/png, image/jpeg or image/webp.");
      if (bytes.length > MODEL_FILE_MAX_BYTES) throw tooLarge();
      const mime = sniffPhotoType(bytes.subarray(0, 12));
      if (!mime || !(MEDIA_TYPES as readonly string[]).includes(mime)) throw notAnImage();
      const claimed = req.headers["x-rooftec-sha256"];
      const sha256 = sha256Hex(bytes);
      if (claimed !== undefined && claimed !== sha256) throw new HttpError(400, "hash_mismatch", "x-rooftec-sha256 must be the SHA-256 of the bytes sent; the file changed on the way.");
      let name: unknown = req.headers["x-rooftec-file-name"];
      try {
        if (typeof name === "string") name = decodeURIComponent(name);
      } catch {
        /* a name that does not decode is shown as sent */
      }
      const out = await tenant(actor, async (c) => {
        await liveJob(c, projectId);
        // Written the way a job document is: a partial, then moved into place under the content-addressed key.
        const uploadId = randomUUID();
        await blobs.writePartial(actor.companyId, uploadId, 0, bytes);
        await blobs.commitPartial(actor.companyId, uploadId, sha256, await areaOf(c, projectId));
        return attach(c, actor, projectId, { sha256, sizeBytes: bytes.length, fileName: cleanName(name), mime: mime as ModelMedia });
      });
      res.status(out.status).json(out.body);
    } catch (error) {
      next(error);
    }
  });

  // S3 store: the Owner's word that the whole file went to its link. The size and SHA-256 are read back from the bucket.
  api.post("/projects/:id/model-file/confirm", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = await ownerOrAdmin(req);
      const projectId = idParam(req);
      if (!blobs.uploadLink) throw new HttpError(400, "no_upload_links", "This server takes the model file in the POST itself, so there is nothing to confirm.");
      const m = metaFrom(req.body);
      const out = await tenant(actor, (c) => attach(c, actor, projectId, m));
      res.status(out.status).json(out.body);
    } catch (error) {
      next(error);
    }
  });

  // The live record, or null. Anyone who may open the job.
  api.get("/projects/:id/model-file", route("company.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await assertMayOpen(c, actor, projectId);
    const row = await live(c, projectId);
    if (!row) return { body: { modelFile: null } };
    const { rows: names } = await c.query<{ name: string }>("select name from company_member_names() where user_id = $1", [row.attached_by]);
    return { body: { modelFile: { ...viewOf(row), attachedByName: names[0]?.name ?? null } } };
  }));

  // The bytes, with the stored type. Never cached; the type is the one read from the bytes at attach.
  api.get("/projects/:id/model-file/content", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "company.read");
      const projectId = idParam(req);
      const row = await tenant(actor, async (c) => {
        await assertMayOpen(c, actor, projectId);
        return live(c, projectId);
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      const size = await storeCall(() => blobs.size(row.blob_key));
      if (size !== row.byte_size) throw new HttpError(410, "original_missing", "The file is not on the server. A backup holds it.");
      res.status(200);
      res.setHeader("content-type", row.media_type);
      res.setHeader("content-length", String(size));
      res.setHeader("content-disposition", "inline");
      res.setHeader("content-security-policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("x-content-type-options", "nosniff");
      res.setHeader("etag", `"${row.sha256}"`);
      const stream = blobs.read(row.blob_key);
      stream.on("error", next);
      stream.pipe(res);
    } catch (error) {
      next(error);
    }
  });
}
