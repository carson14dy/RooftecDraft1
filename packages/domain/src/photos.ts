import { CLIENT_CONSTANTS } from "./constants.client.generated";

/**
 * Photos (T8, photo-contract.md): the required stages, the accepted types, the size limits and the resumable
 * upload's arithmetic. Pure: no I/O. The phone and the server share these, so both judge a photo the same way.
 */

/** The required stage photos (Dec. 18, §11). The database enum photo_stage holds the same keys. */
export const PHOTO_STAGES = {
  before_work: "Before work",
  decking_repairs: "Exposed decking and repairs",
  underlayment_flashing: "Underlayment and flashing, before they are covered",
  finished_cleanup: "Finished roof and cleanup",
} as const;
export type PhotoStage = keyof typeof PHOTO_STAGES;

/**
 * A30: the inspection stage holds the photos of the pre-work inspection. It is not a required closeout stage, so it is not in
 * PHOTO_STAGES (closeout and the crew's stage list read that); the database enum photo_stage holds it too (075).
 */
export const INSPECTION_STAGE = { inspection: "Inspection" } as const;
/** The stages an upload may name: the four required stages and the inspection stage. */
export const UPLOAD_STAGES = { ...PHOTO_STAGES, ...INSPECTION_STAGE } as const;
export type UploadStage = keyof typeof UPLOAD_STAGES;

/** Accepted photo types: what phone cameras save. The database checks the same list. */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

const bytesOf = (text: string): number => {
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`constants: ${text} is not a whole number of bytes`);
  return n;
};

/** PHO-1: the company's photo store stops taking new photos at this many bytes. */
export const PHOTO_CAP_BYTES = bytesOf(CLIENT_CONSTANTS["PHO-1"].capBytes);
/** PHO-3: the largest single photo. */
export const PHOTO_MAX_BYTES = bytesOf(CLIENT_CONSTANTS["PHO-3"].maxBytes);
/** PHO-4: below this much room on the phone, the crew screen warns. Capture itself is never refused for it. */
export const LOW_STORAGE_WARN_BYTES = bytesOf(CLIENT_CONSTANTS["PHO-4"].warnBelowBytes);

const ascii = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs"]);
const HEIF_BRANDS = new Set(["mif1", "msf1"]);

/**
 * The photo type its first bytes declare, or null when they are not one of the accepted types. Reads at most
 * the first 12 bytes, so the first chunk of an upload is enough.
 */
export function sniffPhotoType(head: Uint8Array): PhotoType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b)) return "image/png";
  if (head.length >= 12 && ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WEBP") return "image/webp";
  if (head.length >= 12 && ascii(head, 4, 8) === "ftyp") {
    const brand = ascii(head, 8, 12);
    if (HEIC_BRANDS.has(brand)) return "image/heic";
    if (HEIF_BRANDS.has(brand)) return "image/heif";
  }
  return null;
}

/** Whether a file's first bytes match its declared type. HEIC and HEIF share one container, so they match each other. */
export function photoTypeMatches(declared: string, head: Uint8Array): boolean {
  const found = sniffPhotoType(head);
  if (!found) return false;
  const heif = (t: string) => t === "image/heic" || t === "image/heif";
  return found === declared || (heif(found) && heif(declared));
}

export type PhotoProblem = { field: "mime" | "size" | "sha256" | "stage"; message: string };

/** The checks a photo must pass before it is queued on the phone and again before the server accepts it. */
export function photoProblems(p: { mime: string; sizeBytes: number; sha256: string; stage: string }): PhotoProblem[] {
  const problems: PhotoProblem[] = [];
  if (!(PHOTO_TYPES as readonly string[]).includes(p.mime)) {
    problems.push({ field: "mime", message: "Rooftec takes JPEG, PNG, WebP or HEIC photos." });
  }
  if (!Number.isSafeInteger(p.sizeBytes) || p.sizeBytes <= 0) {
    problems.push({ field: "size", message: "The photo is empty." });
  } else if (p.sizeBytes > PHOTO_MAX_BYTES) {
    problems.push({ field: "size", message: `The photo is larger than ${PHOTO_MAX_BYTES / 1_000_000} MB (PHO-3).` });
  }
  if (!/^[0-9a-f]{64}$/.test(p.sha256)) problems.push({ field: "sha256", message: "The photo's SHA-256 fingerprint is missing." });
  if (!Object.hasOwn(UPLOAD_STAGES, p.stage)) problems.push({ field: "stage", message: "Choose the photo's stage." });
  return problems;
}

/** The next byte range to send, from the server's offset: [start, end) or null when every byte is there. */
export function nextChunk(offset: number, size: number, chunkBytes: number): { start: number; end: number } | null {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > size || chunkBytes <= 0) {
    throw new Error(`nextChunk: offset ${offset} is outside a ${size}-byte photo`);
  }
  if (offset === size) return null;
  return { start: offset, end: Math.min(size, offset + chunkBytes) };
}

/**
 * An HTTP Content-Range header for an upload chunk ("bytes 0-1048575/5000000"), parsed. Null when it is
 * malformed or out of order. Positions are inclusive, as HTTP writes them.
 */
export function parseContentRange(header: string | undefined | null): { start: number; end: number; total: number } | null {
  const m = /^bytes (\d{1,15})-(\d{1,15})\/(\d{1,15})$/.exec(header?.trim() ?? "");
  if (!m) return null;
  const [start, end, total] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (start > end || end >= total) return null;
  return { start, end, total };
}
