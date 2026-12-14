import {
  PHOTO_CAP_BYTES,
  PHOTO_STAGES,
  type PhotoStage,
  type UploadStage,
  parseContentRange,
  photoProblems,
  photoTypeMatches,
  WORK_TYPES,
} from "@rooftec/domain";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { orderGate } from "./agreements";
import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError, mayListPhotos } from "./authorize";
import { type BlobStore, HashMismatchError, photoKey, type UploadLink } from "./blob";
import { isUuid, withTenant } from "./db";
import { type Handler, headersOf, idParam } from "./http";
import { assertGcScope, assertJobVisible, jobFacts, SALES_NOT_YOURS } from "./job-scope";
import { registerJobDocumentRoutes } from "./job-documents";
import { registerCrewRecordRoutes } from "./crew-records";
import { registerWorkOrderRoutes, workOrderStatuses } from "./work-orders";

/**
 * Photos and crew assignments (T8, photo-contract.md).
 *
 *   * The phone names each photo with a UUID at capture and sends its SHA-256 first (POST /photos), so a retry
 *     or a second attempt after a restart finds the same record: never a second photo.
 *   * The bytes follow in chunks (PUT /photos/:id/content, Content-Range). A cut upload resumes from the
 *     server's offset; a chunk at the wrong offset answers 409 with the offset to resume from.
 *   * The last chunk is checked against the SHA-256. Only then is the original moved into place, and in the
 *     same transaction the photo gets its one evidence record and its synced state (FX12).
 *   * On the S3 store (A52b) the register answer also carries an upload link for the one object, and the phone
 *     sends the whole file straight to it, then calls POST /photos/:id/confirm. The app reads the object's size and
 *     SHA-256 from the bucket before it marks the photo synced. A cut upload starts again from byte 0.
 *   * Crew upload only their own captures, and only on a job assigned to them. When access ends, the server
 *     refuses at the next connection and the phone keeps the photos for the Owner's recovery.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** A transport limit, not a product setting: the phone sends 1 MiB chunks, so 8 MiB leaves room. */
export const MAX_CHUNK_BYTES = 8 * 1024 * 1024;

interface PhotoRow {
  id: string;
  project_id: string;
  stage: UploadStage;
  section_id: string | null;
  captured_by: string;
  captured_at: Date;
  mime: string;
  size_bytes: string;
  sha256: string;
  bytes_received: string;
  state: "pending" | "synced";
  blob_key: string | null;
  evidence_id: string | null;
  synced_at: Date | null;
  durable_at: Date | null;
  area_id: string | null;
}

/**
 * The area a photo's original is keyed under (A60a): its own area, unless an original already stored under the older key shape
 * (a photo made before areas) is meant, which keeps that shape.
 */
const keyAreaOf = (row: PhotoRow): string | null => (row.blob_key !== null && !row.blob_key.includes("/areas/") ? null : row.area_id);

const PHOTO_COLS = `id, project_id, stage, section_id, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state,
  blob_key, evidence_id, synced_at, durable_at, area_id`;

export interface PhotoStatus {
  id: string;
  projectId: string;
  stage: UploadStage;
  state: "pending" | "synced";
  sizeBytes: number;
  /** Where an upload resumes. */
  bytesReceived: number;
  /** For a synced photo: whether the server still holds the original (false after a wiped disk). */
  originalStored: boolean | null;
  syncedAt: string | null;
  durableAt: string | null;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

const recover = "The photo stays on the phone.";

export function registerPhotoRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;

  async function statusOf(companyId: string, row: PhotoRow): Promise<PhotoStatus> {
    const size = Number(row.size_bytes);
    const synced = row.state === "synced";
    // On the S3 store the record is the truth (state = 'synced'): the role has no delete and the bucket is versioned, so
    // no HeadObject runs per photo for a list or a poll. On disk the file is checked, as a wiped disk can lose it.
    const originalStored = synced ? (blobs.uploadLink ? true : (await blobs.size(row.blob_key!)) === size) : null;
    // Where an upload resumes: the partial's end, never past what the record says arrived. A synced photo whose
    // original went missing resumes from its partial too, so the phone sends the bytes again.
    const partial = originalStored ? size : await blobs.partialSize(companyId, row.id);
    return {
      id: row.id,
      projectId: row.project_id,
      stage: row.stage,
      state: row.state,
      sizeBytes: size,
      bytesReceived: synced ? partial : Math.min(Number(row.bytes_received), partial),
      originalStored,
      syncedAt: row.synced_at?.toISOString() ?? null,
      durableAt: row.durable_at?.toISOString() ?? null,
    };
  }

  /**
   * The register answer: the photo's state, and on the S3 store an upload link for its one object while the original
   * is not in the bucket. The link names the actor's company (from the session) and the photo's own fingerprint, size
   * and type, which the PHO-3 and PHO-1 checks and the type check have already passed. A fresh link on every answer:
   * the phone that lost its link asks again.
   */
  async function withLink(c: pg.PoolClient, actor: Actor, row: PhotoRow, created: boolean): Promise<{ photo: PhotoStatus; created: boolean; upload?: UploadLink }> {
    // A pending photo asked about again: when its object is already in the bucket with the right size and fingerprint
    // (only the confirm was lost), finish it here and issue no link, which saves a full upload. A refusal, or a store
    // that does not answer, falls through to a link.
    if (!created && row.state === "pending" && blobs.uploadLink) {
      try {
        const out = await confirmFromBucket(c, actor, row.id);
        if ((out.status ?? 200) === 200) return { photo: out.body as PhotoStatus, created };
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
      }
    }
    const photo = await statusOf(actor.companyId, row);
    const done = photo.state === "synced" && photo.originalStored !== false;
    if (!blobs.uploadLink || done) return { photo, created };
    const upload = await blobs.uploadLink({ companyId: actor.companyId, sha256: row.sha256, sizeBytes: Number(row.size_bytes), mime: row.mime, areaId: keyAreaOf(row) });
    return { photo, created, upload };
  }

  async function isAssigned(c: pg.PoolClient, projectId: string, userId: string): Promise<boolean> {
    const { rows } = await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [projectId, userId]);
    return rows.length > 0;
  }

  /** Crew reach a photo only when they captured it; anyone else's photo answers 404, as a missing one does. */
  function visibleTo(actor: Actor, row: PhotoRow): boolean {
    return actor.role === "owner_admin" || row.captured_by === actor.userId;
  }

  /** Who may send a photo's bytes: Owner/Admin, or the Crew member who captured it while the job is still theirs. */
  async function checkUploader(c: pg.PoolClient, actor: Actor, row: PhotoRow): Promise<void> {
    if (!visibleTo(actor, row)) throw new HttpError(404, "not_found", "Not found.");
    if (actor.role === "crew" && !(await isAssigned(c, row.project_id, actor.userId))) {
      throw new HttpError(403, "not_assigned", `This job is no longer assigned to you. ${recover} The Owner can recover it.`);
    }
    await assertGcScope(c, actor, row.project_id, "assigned");
  }

  // ---------- crew assignments (Owner/Admin) ----------
  api.get("/projects/:id/crew", route("crew.assign", async (req, _a, c) => {
    const id = idParam(req);
    const { rows: project } = await c.query("select id from project where id = $1", [id]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query<{ user_id: string; name: string; assigned_at: Date | null }>(
      `select m.user_id, n.name, a.assigned_at
         from membership m
         join company_member_names() n on n.user_id = m.user_id
         left join crew_assignment a on a.project_id = $1 and a.user_id = m.user_id and a.ended_at is null
        where m.role = 'crew' and m.revoked_at is null
        order by n.name`,
      [id],
    );
    return {
      body: {
        assigned: rows.filter((r) => r.assigned_at).map((r) => ({ userId: r.user_id, name: r.name, assignedAt: r.assigned_at })),
        available: rows.filter((r) => !r.assigned_at).map((r) => ({ userId: r.user_id, name: r.name })),
      },
    };
  }));

  api.post("/projects/:id/crew", route("crew.assign", async (req, actor, c) => {
    const id = idParam(req);
    const userId = (req.body as { userId?: unknown }).userId;
    if (typeof userId !== "string" || !userId) throw new HttpError(400, "invalid", "userId is required.");
    const { rows: project } = await c.query("select id from project where id = $1", [id]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    const { rows: member } = await c.query("select 1 from membership where user_id = $1 and role = 'crew' and revoked_at is null", [userId]);
    if (!member[0]) throw new HttpError(400, "invalid", "Only an active Crew member of this company can be assigned.");
    const inserted = await c.query(
      `insert into crew_assignment (company_id, project_id, user_id, assigned_by) values (app_company_id(), $1, $2, $3)
       on conflict (company_id, project_id, user_id) where ended_at is null do nothing
       returning id, project_id, user_id, assigned_at`,
      [id, userId, actor.userId],
    );
    if (inserted.rows[0]) return { status: 201, body: { assignment: inserted.rows[0], created: true } };
    const { rows } = await c.query(
      "select id, project_id, user_id, assigned_at from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null",
      [id, userId],
    );
    return { body: { assignment: rows[0], created: false } };
  }));

  api.delete("/projects/:id/crew/:userId", route("crew.assign", async (req, actor, c) => {
    const id = idParam(req);
    const { rows } = await c.query(
      `update crew_assignment set ended_at = now(), ended_by = $3 where project_id = $1 and user_id = $2 and ended_at is null
       returning id, ended_at`,
      [id, req.params.userId, actor.userId],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "No current assignment.");
    return { body: { ended: rows[0] } };
  }));

  // ---------- the crew job view: no prices, no contact details (permissions.md open item 3) ----------
  api.get("/crew/jobs", route("job.read", async (_req, actor, c) => {
    const crew = actor.role === "crew";
    const { rows: jobs } = await c.query<{
      id: string;
      work_type: keyof typeof WORK_TYPES;
      property_id: string;
      address_line: string | null;
      unit: string | null;
      city: string | null;
      lat: number | null;
      lng: number | null;
    }>(
      `select p.id, p.work_type, p.property_id, pr.address_line, pr.unit, pr.city,
              st_y(pr.location::geometry) as lat, st_x(pr.location::geometry) as lng
         from project p join property pr on pr.company_id = p.company_id and pr.id = p.property_id
        where p.status = 'open'
          ${crew ? "and exists (select 1 from crew_assignment a where a.project_id = p.id and a.user_id = $1 and a.ended_at is null)" : ""}
        order by pr.address_line nulls last, p.created_at
        limit 200`,
      crew ? [actor.userId] : [],
    );
    const ids = jobs.map((j) => j.id);
    const { rows: counts } = await c.query<{ project_id: string; stage: UploadStage; synced: string }>(
      `select project_id, stage, count(*) filter (where state = 'synced') as synced from photo where project_id = any($1) group by 1, 2`,
      [ids],
    );
    const { rows: sections } = await c.query<{ id: string; name: string; structure: string; property_id: string }>(
      `select s.id, s.name, st.name as structure, st.property_id
         from roof_section s join structure st on st.company_id = s.company_id and st.id = s.structure_id
        where st.property_id = any($1) and not s.excluded_from_scope
        order by st.name, s.name`,
      [jobs.map((j) => j.property_id)],
    );
    // T15: Crew see the status of their own work order on each job (no money); the Owner's list and a Crew login with no crew member carry no workOrder key.
    let statuses: Awaited<ReturnType<typeof workOrderStatuses>> | null = null;
    // A15: the order hold is a word on the crew phone ("On hold" or "Clear"), never its reasons or a dollar amount.
    const holds = new Map<string, string>();
    if (crew) for (const id of ids) holds.set(id, (await orderGate(c, id)).allowed ? "Clear" : "On hold");
    if (crew) {
      const { rows: me } = await c.query<{ id: string }>("select id from crew_member where user_id = $1", [actor.userId]);
      if (me[0]) statuses = await workOrderStatuses(c, ids, me[0].id);
    }
    return {
      body: jobs.map((j) => ({
        id: j.id,
        // Present only for a Crew actor with a crew member (t8-photos pins the job's exact keys for everyone else).
        ...(statuses ? { workOrder: statuses.get(j.id) ?? null } : {}),
        ...(crew ? { hold: holds.get(j.id) ?? "Clear" } : {}),
        workType: WORK_TYPES[j.work_type] ?? j.work_type,
        address: [j.address_line, j.unit].filter(Boolean).join(", ") || (j.lat !== null ? `Pin at ${Number(j.lat).toFixed(5)}, ${Number(j.lng).toFixed(5)}` : "No address"),
        city: j.city,
        point: j.lat !== null && j.lng !== null ? { lat: Number(j.lat), lng: Number(j.lng) } : null,
        sections: sections.filter((s) => s.property_id === j.property_id).map((s) => ({ id: s.id, name: `${s.structure}: ${s.name}` })),
        stages: (Object.keys(PHOTO_STAGES) as PhotoStage[]).map((stage) => ({
          stage,
          label: PHOTO_STAGES[stage],
          synced: Number(counts.find((n) => n.project_id === j.id && n.stage === stage)?.synced ?? 0),
        })),
      })),
    };
  }));

  // ---------- photos ----------
  api.post("/photos", route("photo.upload", async (req, actor, c) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    // A30 (Carson, 2026-12-10): Crew do not use the inspection stage.
    if (actor.role === "crew" && b.stage === "inspection") throw new HttpError(403, "forbidden", "Crew do not use the inspection stage.");
    const id = typeof b.id === "string" && isUuid(b.id) ? b.id.toLowerCase() : null;
    if (!id) throw new HttpError(400, "invalid", "id must be the UUID the phone gave the photo.");
    const projectId = typeof b.projectId === "string" && isUuid(b.projectId) ? b.projectId : null;
    if (!projectId) throw new HttpError(400, "invalid", "projectId is required.");
    const sectionId = b.sectionId === undefined || b.sectionId === null ? null : typeof b.sectionId === "string" && isUuid(b.sectionId) ? b.sectionId : undefined;
    if (sectionId === undefined) throw new HttpError(400, "invalid", "sectionId must be a section's id.");
    const mime = typeof b.mime === "string" ? b.mime : "";
    const sizeBytes = typeof b.sizeBytes === "number" ? b.sizeBytes : NaN;
    const sha256 = typeof b.sha256 === "string" ? b.sha256 : "";
    const stage = typeof b.stage === "string" ? b.stage : "";
    const problems = photoProblems({ mime, sizeBytes, sha256, stage });
    if (problems.length) {
      const tooLarge = problems.some((p) => p.field === "size" && sizeBytes > 0);
      throw new HttpError(tooLarge ? 413 : 400, tooLarge ? "photo_too_large" : "invalid", `${problems.map((p) => p.message).join(" ")} ${recover}`);
    }
    const capturedAt = typeof b.capturedAt === "string" ? new Date(b.capturedAt) : new Date(NaN);
    if (Number.isNaN(capturedAt.getTime()) || capturedAt.getTime() > Date.now() + 86_400_000 || capturedAt.getFullYear() < 2000) {
      throw new HttpError(400, "invalid", "capturedAt must be the time the photo was taken.");
    }

    // Who took it: the actor, unless an Owner/Admin is recovering a photo left on a phone by someone else.
    let capturedBy = actor.userId;
    if (b.capturedBy !== undefined && b.capturedBy !== actor.userId) {
      if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only Owner/Admin recovers someone else's photos.");
      if (typeof b.capturedBy !== "string") throw new HttpError(400, "invalid", "capturedBy must be a member's id.");
      const { rows } = await c.query("select 1 from membership where user_id = $1", [b.capturedBy]);
      if (!rows[0]) throw new HttpError(400, "invalid", "capturedBy is not a member of this company.");
      capturedBy = b.capturedBy;
    }

    const { rows: project } = await c.query<{ property_id: string }>("select property_id from project where id = $1", [projectId]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    if (actor.role === "crew" && !(await isAssigned(c, projectId, actor.userId))) {
      throw new HttpError(403, "not_assigned", `This job is not assigned to you. ${recover} The Owner can recover it.`);
    }
    // A15: the General contractor adds photos only on a job assigned to him, with one General contractor or many.
    await assertGcScope(c, actor, projectId, "assigned");
    if (sectionId) {
      const { rows } = await c.query(
        "select 1 from roof_section s join structure st on st.company_id = s.company_id and st.id = s.structure_id where s.id = $1 and st.property_id = $2",
        [sectionId, project[0].property_id],
      );
      if (!rows[0]) throw new HttpError(400, "invalid", "That section is not on this job's property.");
    }

    // The same id again: the same photo, so answer with its state (a retry, a restart or a second tab).
    const existing = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = $1`, [id]);
    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (!visibleTo(actor, row)) throw new HttpError(409, "photo_id_conflict", "Another photo already has this id.");
      const same = row.project_id === projectId && row.stage === stage && row.sha256 === sha256 && Number(row.size_bytes) === sizeBytes && row.mime === mime;
      if (!same) throw new HttpError(409, "photo_id_conflict", "Another photo already has this id.");
      return { body: await withLink(c, actor, row, false) };
    }

    // PHO-1: the company's store stops taking new photos at the cap. One check at a time per company; the new
    // record counts, and passing the cap rolls the insert back.
    await c.query("select pg_advisory_xact_lock(hashtextextended('photo-cap:' || app_company_id()::text, 0))");
    const { rows } = await c.query<PhotoRow>(
      `insert into photo (id, company_id, project_id, stage, section_id, captured_by, captured_at, mime, size_bytes, sha256)
       values ($1, app_company_id(), $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (id) do nothing
       returning ${PHOTO_COLS}`,
      [id, projectId, stage, sectionId, capturedBy, capturedAt, mime, sizeBytes, sha256],
    );
    if (rows[0]) {
      const { rows: used } = await c.query<{ bytes: string }>("select coalesce(sum(size_bytes), 0) as bytes from photo");
      if (Number(used[0]!.bytes) > PHOTO_CAP_BYTES) {
        throw new HttpError(507, "photo_cap_reached", `The company's photo store is full (PHO-1, ${PHOTO_CAP_BYTES / 1e9} GB). ${recover} Ask the Owner to make room or raise the cap.`);
      }
      return { status: 201, body: await withLink(c, actor, rows[0], true) };
    }
    // A second request with the same id got here first (two tabs, or a retry racing the first try).
    const raced = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = $1`, [id]);
    const row = raced.rows[0];
    if (!row || !visibleTo(actor, row) || row.sha256 !== sha256 || row.project_id !== projectId) {
      throw new HttpError(409, "photo_id_conflict", "Another photo already has this id.");
    }
    return { body: await withLink(c, actor, row, false) };
  }));

  // The bytes, in chunks. Authorized before the body is read, so a stranger cannot make the server buffer it.
  const rawBody = express.raw({ type: "application/octet-stream", limit: MAX_CHUNK_BYTES });
  api.put("/photos/:id/content", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "photo.upload");
      await new Promise<void>((resolve, reject) => rawBody(req, res, (err?: unknown) => (err ? reject(err) : resolve())));
      const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, (c) => putContent(req, actor, c));
      res.status(out.status ?? 200).json(out.body);
    } catch (error) {
      next(error);
    }
  });

  async function putContent(req: Request, actor: Actor, c: pg.PoolClient): Promise<{ status?: number; body: unknown }> {
    const id = idParam(req);
    if (blobs.uploadLink) {
      throw new HttpError(400, "use_upload_link", `This server takes a photo through its upload link, not in chunks. Ask for the link with POST /photos. ${recover}`);
    }
    if (!Buffer.isBuffer(req.body)) throw new HttpError(415, "unsupported_media_type", "Send the photo's bytes as application/octet-stream.");
    const range = parseContentRange(req.header("content-range"));
    if (!range) throw new HttpError(400, "invalid", "Content-Range must read: bytes start-end/total.");
    const { rows } = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = $1 for update`, [id]);
    const row = rows[0];
    if (!row) throw new HttpError(404, "not_found", "Not found.");
    await checkUploader(c, actor, row);

    const size = Number(row.size_bytes);
    const synced = row.state === "synced";
    // Done already: a retry is a no-op. A synced photo whose original went missing (a wiped disk) takes the same
    // bytes again; its hash proves they are the same photo, and its record does not change.
    if (synced && (await blobs.size(row.blob_key!)) === size) return { body: await statusOf(actor.companyId, row) };
    if (range.total !== size) throw new HttpError(400, "size_mismatch", `This photo is ${size} bytes; the upload says ${range.total}.`);
    const offset = Math.min(synced ? size : Number(row.bytes_received), await blobs.partialSize(actor.companyId, id));
    if (range.start !== offset) {
      return { status: 409, body: { error: "offset_mismatch", message: `Resume from byte ${offset}.`, offset } };
    }
    if (req.body.length !== range.end - range.start + 1) throw new HttpError(400, "length_mismatch", "The chunk's length does not match its Content-Range.");
    if (range.start === 0 && (req.body.length < Math.min(12, size) || !photoTypeMatches(row.mime, req.body.subarray(0, 12)))) {
      return {
        status: 415,
        body: { error: "not_a_photo", message: `The file's bytes are not a ${EXTENSIONS[row.mime]?.toUpperCase() ?? "photo"}. Nothing was saved. ${recover}` },
      };
    }

    await blobs.writePartial(actor.companyId, id, range.start, req.body);
    const received = range.end + 1;
    if (received < size) {
      if (!synced) await c.query("update photo set bytes_received = $2 where id = $1", [id, received]);
      return { body: { ...(await statusOf(actor.companyId, row)), bytesReceived: received } };
    }

    // The last chunk: check the fingerprint, then place the original.
    let key: string;
    try {
      key = await blobs.commitPartial(actor.companyId, id, row.sha256, keyAreaOf(row));
    } catch (error) {
      if (!(error instanceof HashMismatchError)) throw error;
      await blobs.discardPartial(actor.companyId, id);
      if (!synced) await c.query("update photo set bytes_received = 0 where id = $1", [id]);
      return {
        status: 422,
        body: { error: "hash_mismatch", message: `The bytes that arrived do not match the photo's fingerprint. Nothing was saved. ${recover} Send it again from the start.`, offset: 0 },
      };
    }

    return finishUpload(c, actor, row, key);
  }

  /**
   * The original is in place under `key` and its fingerprint is checked. A photo whose original had gone missing gets
   * an audit line and keeps its record; a new one gets its one evidence record and its synced state, in this
   * transaction (FX12).
   */
  async function finishUpload(c: pg.PoolClient, actor: Actor, row: PhotoRow, key: string): Promise<{ status?: number; body: unknown }> {
    const id = row.id;
    const size = Number(row.size_bytes);
    if (row.state === "synced") {
      // The original is back in place under the same key; record that in the audit trail.
      await c.query(
        `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after)
         values (app_company_id(), app_user_id(), 'update', 'photo', $1, $2)`,
        [id, JSON.stringify({ originalRestored: key })],
      );
      return { body: await statusOf(actor.companyId, row) };
    }

    // One evidence record and the synced state, in this transaction (FX12).
    const { rows: evidence } = await c.query<{ id: string }>(
      `insert into evidence (company_id, kind, capability_mode, captured_at, captured_by, subject_table, subject_id, detail)
       values (app_company_id(), 'photo', 'live', $1, $2, 'photo', $3, $4) returning id`,
      [
        row.captured_at,
        row.captured_by,
        id,
        JSON.stringify({ sha256: row.sha256, sizeBytes: size, mime: row.mime, stage: row.stage, projectId: row.project_id, sectionId: row.section_id, blobKey: key, uploadedBy: actor.userId }),
      ],
    );
    const { rows: done } = await c.query<PhotoRow>(
      `update photo set bytes_received = $2, state = 'synced', blob_key = $3, evidence_id = $4, uploaded_by = $5, synced_at = now()
       where id = $1 returning ${PHOTO_COLS}`,
      [id, size, key, evidence[0]!.id, actor.userId],
    );
    return { body: await statusOf(actor.companyId, done[0]!) };
  }


  /**
   * The phone's word that it sent the whole photo to its link (S3 store). The app reads the object's size and SHA-256
   * from the bucket and marks the photo synced only when both match the record. Anything else is refused with the
   * photo still pending, so it stays on the phone and the recovery path shows. Asking twice is harmless: a synced
   * photo with its original in place answers as it is, and a second evidence record is never made.
   */
  api.post("/photos/:id/confirm", route("photo.upload", async (req, actor, c) => {
    if (!blobs.uploadLink) throw new HttpError(400, "no_upload_links", "This server takes a photo in chunks (PUT /photos/:id/content), so there is nothing to confirm.");
    return confirmFromBucket(c, actor, idParam(req));
  }));

  /** A store call: a missing object is null from the adapter; any other failure is "the store did not answer" (503). */
  async function storeCall<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      // The log names the kind of failure only: no bucket name, key or message reaches the client.
      const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      console.error(`photo store: ${e?.name ?? "error"} (HTTP ${e?.$metadata?.httpStatusCode ?? "none"})`);
      throw new HttpError(503, "store_unavailable", `The photo store did not answer. ${recover} It is tried again later.`);
    }
  }

  /**
   * The S3 confirm: read the object's size and SHA-256 from the bucket and mark the photo synced only when both match
   * the record (and the bytes are the declared photo type). Anything else is refused with the photo still pending, so
   * it stays on the phone and the recovery path shows. A synced photo answers as it is (the record is the truth: the
   * role has no delete and the bucket is versioned), and a second evidence record is never made.
   *
   * One more rule: when the object was already there before this photo (another photo of the company holds the same
   * key) a Crew member who did not capture that other photo cannot claim it, since holding the same bytes proves
   * nothing about who took them; the Owner's recovery confirms it (409 existing_object). The phone's own report of a
   * 412 adds nothing the server can check, so the record of the other photo is what decides.
   */
  async function confirmFromBucket(c: pg.PoolClient, actor: Actor, id: string): Promise<{ status?: number; body: unknown }> {
    const { rows } = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = $1 for update`, [id]);
    const row = rows[0];
    if (!row) throw new HttpError(404, "not_found", "Not found.");
    await checkUploader(c, actor, row);
    const size = Number(row.size_bytes);
    if (row.state === "synced") return { body: await statusOf(actor.companyId, row) };

    // The key with the photo's area, and the older key without it (a link issued before areas, or a photo made before them).
    const areaKey = photoKey(actor.companyId, row.sha256, row.area_id);
    const legacyKey = photoKey(actor.companyId, row.sha256);
    if (actor.role === "crew") {
      const { rows: other } = await c.query<{ captured_by: string }>("select captured_by from photo where blob_key = any($1) and id <> $2", [[areaKey, legacyKey], id]);
      if (other.some((o) => o.captured_by !== actor.userId)) {
        return {
          status: 409,
          body: { error: "existing_object", message: `The bucket already holds a photo with these bytes, taken by someone else. ${recover} The Owner can recover it.`, offset: 0 },
        };
      }
    }
    let key = areaKey;
    let found = await storeCall(() => blobs.stat(key));
    if (!found && legacyKey !== areaKey) {
      key = legacyKey;
      found = await storeCall(() => blobs.stat(key));
    }
    if (!found) {
      return { status: 409, body: { error: "not_uploaded", message: `The bucket does not hold this photo yet. ${recover} Send it again from the start.`, offset: 0 } };
    }
    if (found.size !== size) {
      return { status: 422, body: { error: "size_mismatch", message: `The photo in the bucket is ${found.size} bytes, not ${size}. Nothing was saved. ${recover} Send it again from the start.`, offset: 0 } };
    }
    if (found.sha256 !== row.sha256) {
      return {
        status: 422,
        body: { error: "hash_mismatch", message: `The bytes in the bucket do not match the photo's fingerprint. Nothing was saved. ${recover} Send it again from the start.`, offset: 0 },
      };
    }
    const head = await storeCall(() => blobs.readHead(key, 12));
    if (head.length < Math.min(12, size) || !photoTypeMatches(row.mime, head)) {
      return {
        status: 415,
        body: { error: "not_a_photo", message: `The file's bytes are not a ${EXTENSIONS[row.mime]?.toUpperCase() ?? "photo"}. Nothing was saved. ${recover}` },
      };
    }
    return finishUpload(c, actor, row, key);
  }

  api.get("/photos/:id", route("photo.upload", async (req, actor, c) => {
    const { rows } = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = $1`, [idParam(req)]);
    if (!rows[0] || !visibleTo(actor, rows[0])) throw new HttpError(404, "not_found", "Not found.");
    return { body: await statusOf(actor.companyId, rows[0]) };
  }));

  /** Several photos' states at once, for the phone's check on what is synced and what is durable. Unknown ids are left out. */
  api.get("/photos", route("photo.upload", async (req, actor, c) => {
    const ids = String(req.query.ids ?? "").split(",").filter(Boolean);
    if (ids.length > 200 || ids.some((i) => !isUuid(i))) throw new HttpError(400, "invalid", "ids must be up to 200 photo ids, separated by commas.");
    const { rows } = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = any($1)`, [ids]);
    return { body: await Promise.all(rows.filter((r) => visibleTo(actor, r)).map((r) => statusOf(actor.companyId, r))) };
  }));

  // company.read is every role's; mayListPhotos decides: photo.read holders as on main (the GC's stored Pipeline setting never takes it), the Project manager and Sales on their own via project.read.
  api.get("/projects/:id/photos", route("company.read", async (req, actor, c) => {
    const id = idParam(req);
    const { rows: project } = await c.query("select id from project where id = $1", [id]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    if (!can(actor, "photo.read")) {
      const own = can(actor, "project.read") ? (await jobFacts(c, actor, id)).own : false;
      if (!mayListPhotos(actor, own)) {
        const yours = actor.role === "estimator" && can(actor, "project.read");
        throw new HttpError(403, yours ? "not_your_job" : "forbidden", yours ? SALES_NOT_YOURS : "Your role does not allow this.");
      }
    }
    const { rows } = await c.query<PhotoRow & { captured_by_name: string | null }>(
      `select ${PHOTO_COLS.replace(/(\w+)/g, "p.$1")}, n.name as captured_by_name
         from photo p left join company_member_names() n on n.user_id = p.captured_by
        where p.project_id = $1 order by p.stage, p.captured_at, p.id`,
      [id],
    );
    return {
      body: await Promise.all(
        rows.map(async (r) => ({
          ...(await statusOf(actor.companyId, r)),
          capturedAt: r.captured_at.toISOString(),
          capturedBy: r.captured_by_name ?? r.captured_by,
          mime: r.mime,
          sha256: r.sha256,
          sectionId: r.section_id,
        })),
      ),
    };
  }));

  // The original, streamed. Owner/Admin only; never cached by a shared device.
  api.get("/photos/:id/original", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "photo.read");
      const id = idParam(req);
      const row = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        const { rows } = await c.query<PhotoRow>(`select ${PHOTO_COLS} from photo where id = $1`, [id]);
        await assertJobVisible(c, actor, rows[0]?.project_id); // A47: a deleted job's photo is 404 for all but the Owner or an Admin
        return rows[0];
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      if (row.state !== "synced") throw new HttpError(409, "not_synced", "The photo has not finished uploading.");
      const size = await storeCall(() => blobs.size(row.blob_key!));
      if (size !== Number(row.size_bytes)) {
        throw new HttpError(410, "original_missing", "The original is not on the server. The phone that took it keeps it until a backup holds it.");
      }
      res.status(200);
      res.setHeader("content-type", row.mime);
      res.setHeader("content-length", String(size));
      res.setHeader("content-disposition", `inline; filename="${row.id}.${EXTENSIONS[row.mime] ?? "bin"}"`);
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("x-content-type-options", "nosniff");
      res.setHeader("etag", `"${row.sha256}"`);
      const stream = blobs.read(row.blob_key!);
      stream.on("error", next);
      stream.pipe(res);
    } catch (error) {
      next(error);
    }
  });

  // T15 stage 3: crew records, job documents and work orders share this router, route wrapper and blob store.
  registerJobDocumentRoutes(api, route, deps);
  registerCrewRecordRoutes(api, route, deps);
  registerWorkOrderRoutes(api, route, deps);
}
