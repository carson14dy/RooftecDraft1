// K3, the connection pill (A6): the header's "Offline" pill and its popup (drawn by the header bar's block since A4,
// app/shell/Header.tsx), and the rule every kit sheet follows while the connection is lost. Ported from the shell
// template (shOffline, shTryOnline and kitOff) as behaviour only.
//
// The rule: offline, a save that needs the server is refused before anything is written, and the sheet says so ("…
// needs a connection. Nothing was saved."). Only the crew phone's field records queue on the phone, and they say so
// ("Saved on this phone. It is sent once you are back online."): queued is never shown as sent.
export { useOnline } from "../shell/hooks";

/** The pill's word and its popup's sentence, as the header bar draws them. */
export const OFFLINE = {
  pill: "Offline",
  line: "Reading saved copies. Sending and approving wait for a connection.",
  queued: "Saved on this phone. It is sent once you are back online.",
} as const;

/** What a save does while offline: refused (`q` false) or queued on the phone (`q` true), and the line the sheet shows. */
export interface OfflineSave {
  q: boolean;
  line: string;
}

/**
 * The save of `act` ("Recording a work day", …) while the connection is lost: null when online or when the sheet has no
 * offline rule; queued only when `queues` (a crew-phone record at phone width); otherwise refused, with nothing saved.
 */
export function offlineSave(act: string | undefined, offline: boolean, queues: boolean): OfflineSave | null {
  if (!act || !offline) return null;
  return queues ? { q: true, line: OFFLINE.queued } : { q: false, line: act + " needs a connection. Nothing was saved." };
}

