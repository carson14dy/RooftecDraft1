import { PHOTO_MAX_BYTES } from "@rooftec/domain";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, HttpError } from "./authorize";
import { withTenant } from "./db";
import { headersOf } from "./http";
import { sha256Hex } from "./quote-pdf";

// A raw-bytes POST (a PDF, JPEG or PNG), shared by the change order's returned signed file (A9) and, from A10, the job documents.

export const MEDIA = ["application/pdf", "image/jpeg", "image/png"] as const;
export type MediaType = (typeof MEDIA)[number];
const MAGIC: Record<MediaType, number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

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

