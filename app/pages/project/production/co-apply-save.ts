// What the Production page's two last change-order sheets send (A36b, PR 4), on ./co-save.ts's pattern: one request on one idempotency key, the server's sentence is the page's, a 409 asks for a new read.
//   * PG-85 uploads the customer's signed form for an approved or issued change order (POST /api/quote-versions/:id/change-return-files, the Owner or an Admin): the file's own bytes with its type,
//     its SHA-256 and the way it came back. Nothing is sent without a file and a way.
//   * PG-86 applies the change order (POST /api/quote-versions/:id/accept, the Owner or an Admin), on the version's revision and, when one is on file, its newest returned signed form. A rule the
//     server warns about answers 409 acknowledge_required: the sheet keeps the warnings and its button then acknowledges them; the same request goes again with their fingerprints
//     (docs/spec/acknowledge.md; Carson, 2026-12-16, which is the dated decision D113.10 waited for).
import { PHOTO_MAX_BYTES } from "@rooftec/domain";

import { acknowledgeRequired, withAcknowledged } from "../../../lib/acknowledge";
import { ApiError, api } from "../../../lib/api";
import { sha256Hex } from "../overview/data";
import { failed, type Outcome, type SaveEnv } from "./save";
import type { ApplyState, PickedUpload } from "./ui";
import { t, tp } from "./words";

/** What the page already knows when no signed form is on file: Apply is still open, and the server asks for the acknowledgement. */
export const NO_SIGNED_FORM = (): string => t("No signed form is on file for this change order. You can still apply it: you will be asked to acknowledge that none was on file.");

/** The heading each of these sheets puts focus on when it opens. */
export const AP_FOCUS: Record<string, string> = { up: "pg-85-h", ap: "pg-86-h" };
/** What each save is called in the offline sentence. */
export const AP_WHAT: Record<string, () => string> = { up: () => t("Recording the signed form"), ap: () => t("Applying the change order") };

/** The ways the signed form came back, as the route names them. */
export const HOWS: ReadonlyArray<readonly [string, string]> = [["pdf_returned", t("Signed PDF returned")], ["field_form_photo", t("Photo of the signed form")], ["paper_in_person", t("Paper signed in person")]];
export const HOW_WORD = (m: string): string => HOWS.find(([k]) => k === m)?.[1] ?? "";

const TYPES = ["application/pdf", "image/jpeg", "image/png"];
/** The media type the route reads: the file's own, else the one its name says. */
export function mediaTypeOf(f: Pick<PickedUpload, "name" | "type">): string | null {
  if (TYPES.includes(f.type)) return f.type;
  return /\.pdf$/i.test(f.name) ? "application/pdf" : /\.png$/i.test(f.name) ? "image/png" : /\.jpe?g$/i.test(f.name) ? "image/jpeg" : null;
}

const NO_READ = (msg: string): Outcome => ({ done: false, msg, reload: true });
const moved = (e: unknown): Outcome => (e instanceof ApiError && e.status === 409 ? { done: false, msg: e.message, reload: true, close: true } : failed(e));

/** The one request that is not JSON: the signed form's own bytes. */
async function sendFile<T>(path: string, bytes: ArrayBuffer, headers: Record<string, string>): Promise<T> {
  const res = await fetch(path, { method: "POST", credentials: "same-origin", headers: { accept: "application/json", ...headers }, body: bytes });
  const text = await res.text();
  let data: { error?: string; code?: string; message?: string } | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? data?.code ?? "error", data?.message ?? `Request failed (${res.status}).`);
  return data as T;
}

/** The Apply sheet's read: the version's revision and the day its price is valid until (unset reads as none, never a made-up day). */
export async function loadApply(versionId: string): Promise<ApplyState> {
  try {
    const d = await api<{ version: { revision: number; validUntil?: { known: boolean; value?: string } } }>("GET", `/api/quote-versions/${encodeURIComponent(versionId)}`);
    const u = d.version.validUntil;
    return { state: "ready", message: "", warnings: [], revision: d.version.revision, until: u?.known === true && typeof u.value === "string" ? u.value : null };
  } catch (e) {
    return { state: "failed", message: e instanceof ApiError ? e.message : t("The change order could not be read. Try again."), revision: 0, until: null };
  }
}

export async function runApplySave(env: SaveEnv): Promise<Outcome> {
  const { ui, data, key } = env;
  const orders = typeof data.changeOrders === "string" ? null : data.changeOrders;
  const ver = orders?.changes.find((v) => v.versionId === ui.entId) ?? null;
  if (!ver) return NO_READ(t("The change order was not read, so nothing was saved."));
  try {
    if (ui.sheet !== "up") {
      // PG-86: apply. The first press sends the request; a warning comes back to the sheet, and the next press (Acknowledge and apply) sends it again with the fingerprints.
      const read = ui.apply;
      if (!read || read.state !== "ready") return { done: false, msg: t("The change order was not read, so nothing was saved.") };
      const last = (ver.returnFiles ?? []).slice(-1)[0];
      const body = { revision: read.revision, idempotencyKey: key, ...(last ? { returnFileId: last.id } : {}) };
      const asked = (read.warnings ?? []).filter((x) => !x.acknowledged).map((x) => x.fingerprint);
      try {
        await api("POST", `/api/quote-versions/${encodeURIComponent(ver.versionId)}/accept`, asked.length > 0 ? withAcknowledged(body, asked) : body);
      } catch (e) {
        const warnings = acknowledgeRequired(e);
        if (warnings) return { done: false, warnings };
        throw e;
      }
      return { done: true, notice: tp("Change order v{1} applied.", ver.number) };
    }
    const err: Record<string, string> = {};
    const how = HOWS.some(([k]) => k === ui.f.how) ? ui.f.how! : null;
    const file = ui.file;
    const type = file ? mediaTypeOf(file) : null;
    if (!file) err.file = t("Choose the signed form.");
    else if (!type) err.file = t("A PDF, JPEG or PNG.");
    else if (file.size > PHOTO_MAX_BYTES) err.file = t("The file is over 50 MB. Choose a smaller one.");
    if (!how) err.how = t("Choose how it came back.");
    if (Object.keys(err).length || !file || !type || !how) return { done: false, err };
    const bytes = await file.arrayBuffer();
    await sendFile(`/api/quote-versions/${encodeURIComponent(ver.versionId)}/change-return-files`, bytes, {
      "content-type": type, "x-rooftec-method": how, "x-rooftec-sha256": await sha256Hex(bytes), "x-rooftec-idempotency-key": key,
    });
    return { done: true, notice: tp("Signed form recorded for change order v{1}.", ver.number) };
  } catch (e) {
    return moved(e);
  }
}
