// One file picked or shot -> one queued LocalPhoto saved on this device (photo-contract.md). The crew phone (app/routes/crew.tsx) and the
// Overview's Add photos (app/pages/project/overview) both take a photo this way, so a photo's id, hash, type check, size limit and capture
// time rule are the same wherever it was added. The upload itself is the uploader's (app/lib/uploader.ts syncPhotos / uploadNow).
import { PHOTO_MAX_BYTES, type PhotoStage, sniffPhotoType } from "@rooftec/domain";

import { type LocalPhoto, savePhoto } from "./photo-store";
import { type Me, sha256Hex } from "./uploader";

export type QueueResult = { ok: true; photo: LocalPhoto } | { ok: false; message: string };

/** A small JPEG preview, when the browser can decode the photo. */
export async function thumbnail(file: Blob): Promise<ArrayBuffer | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
    return blob ? await blob.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/**
 * Checks the file (type by its first bytes, size limit), builds the LocalPhoto (captured time = the file's modified time when it is not in the
 * future, else now) and saves it with its bytes. Never throws: a refusal comes back as a message for the person.
 */
export async function queuePhoto(file: File, who: { me: Me; projectId: string; stage: PhotoStage; sectionId?: string | null }): Promise<QueueResult> {
  const original = await file.arrayBuffer();
  const mime = sniffPhotoType(new Uint8Array(original.slice(0, 12)));
  if (!mime) return { ok: false, message: `${file.name}: not a photo Rooftec takes (JPEG, PNG, WebP or HEIC). Take it again with the camera.` };
  if (original.byteLength > PHOTO_MAX_BYTES) return { ok: false, message: `${file.name}: larger than ${PHOTO_MAX_BYTES / 1_000_000} MB. Take it again at the camera's normal size.` };
  const photo: LocalPhoto = {
    id: crypto.randomUUID(),
    companyId: who.me.companyId,
    userId: who.me.userId,
    projectId: who.projectId,
    stage: who.stage,
    sectionId: who.sectionId || null,
    capturedAt: new Date(file.lastModified && file.lastModified <= Date.now() ? file.lastModified : Date.now()).toISOString(),
    mime,
    size: original.byteLength,
    sha256: await sha256Hex(original),
    name: file.name,
    state: "queued",
    sent: 0,
    error: null,
    syncedAt: null,
    thumb: await thumbnail(file),
  };
  try {
    await savePhoto(photo, original);
    return { ok: true, photo };
  } catch (err) {
    const full = err instanceof DOMException && err.name === "QuotaExceededError";
    return {
      ok: false,
      message: full
        ? `${file.name}: this phone is out of room for Rooftec, so the photo was not saved. Let the queued photos upload, then take it again.`
        : `${file.name}: the phone could not save it. Take it again.`,
    };
  }
}
