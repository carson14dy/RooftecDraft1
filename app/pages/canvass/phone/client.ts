// The canvass phone's requests (A42c T3). Plain async functions over app/lib/api.ts (cookies and authorize() apply). The doors answer is stored by
// app/lib/canvass-store.ts; the door's record (history, Do-not-knock reason) and a note are online only and are never stored. Nothing here calls,
// texts or mails anyone.
import { api, ApiError, newKey } from "../../../lib/api";
import { type FetchFn, SEND_TIMEOUT_MS, withTimeout } from "../../../lib/canvass-sync";
import { fetchBuildingCanvass } from "../client";
import type { BuildingCanvassBody, CanvassLoad } from "../types";

export type PhoneRead = { status: "ok"; data: unknown } | { status: "denied" } | { status: "signin" } | { status: "unavailable"; network: boolean };

/** GET /api/canvass/phone. 403 is "denied" (the page is not offered), 401 asks for a sign-in, a network error is told apart from a server error. */
export async function fetchPhone(): Promise<PhoneRead> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), SEND_TIMEOUT_MS); // a stalled read is a network error, not a wait for ever
  try {
    return { status: "ok", data: await api("GET", "/api/canvass/phone", undefined, ctl.signal) };
  } catch (e) {
    if (e instanceof ApiError) return e.status === 403 ? { status: "denied" } : e.status === 401 ? { status: "signin" } : { status: "unavailable", network: false };
    return { status: "unavailable", network: true };
  } finally {
    clearTimeout(timer);
  }
}

/** The open door's record, read online. */
export const fetchDoor = (id: string): Promise<CanvassLoad<BuildingCanvassBody>> => fetchBuildingCanvass(id);

/** POST a note: online only; one key for the one press. The draft is never stored on the phone. */
export async function postDoorNote(buildingId: string, note: string): Promise<void> {
  await api("POST", `/api/canvass/buildings/${encodeURIComponent(buildingId)}/events`, { idempotencyKey: newKey(), kind: "note", note });
}

/** The sender sync() uses: the browser's fetch, the body exactly as stored. */
export const sendEvent: FetchFn = withTimeout((url, init) => fetch(url, init));

/** Ends the session (Better Auth); resolves on an OK answer and rejects on any other or none, as app/shell/signout.ts does. */
export const SIGN_OUT_PATH = "/api/auth/sign-out";
export const endSession = (): Promise<unknown> => api("POST", SIGN_OUT_PATH, {});
