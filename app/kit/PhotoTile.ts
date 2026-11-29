// K9, the photo tile (A6): one photo with its state in words and an icon (on this phone, uploading, uploaded, backed
// up, failed, or held on the phone at the company photo limit), and what the tile offers in that state: Upload now for
// a photo on the phone, Retry after a failure, Retake (which adds a photo and keeps the first, with Undo). Ported from
// the shell template's kit (the K9 part of kitVals, kitTileSend, kitTileSet) as behaviour only; which photos a job has
// is data (photo-contract.md; A28 and the crew phone).
//
// The words never claim more than is true: a photo on the phone or uploading is not "uploaded", and a failed upload
// keeps the photo on the phone.

import { useState } from "react";

export type TileState = "phone" | "uploading" | "uploaded" | "backed" | "failed" | "limit";

/**
 * Each state's words and icon, as the template draws them. An upload's progress is the upload's own fact, so the
 * uploading word here has no percent; `tileWord` adds the one the caller reads (the sample build passes the design's).
 */
export const TILE_STATES: Record<TileState, [string, string]> = {
  phone: ["On this phone", "kitg-phone"],
  uploading: ["Uploading", "kitg-up"],
  uploaded: ["Uploaded", "kitg-cloud"],
  backed: ["Backed up", "shg-shield"],
  failed: ["Failed", "kitg-stop"],
  limit: ["The company photo limit is reached. This photo stays on this phone.", "kitg-phone"],
};

/** The order the kit's state key lists them in. */
export const TILE_ORDER: TileState[] = ["phone", "uploading", "uploaded", "backed", "failed", "limit"];

/** A state's words: an upload with a known progress (a whole percent, 0 to 100) says it; unknown progress says none. */
export function tileWord(state: TileState, pct: number | null = null): string {
  const word = TILE_STATES[state][0];
  if (state !== "uploading" || pct === null || !Number.isFinite(pct)) return word;
  return word + " " + Math.round(Math.min(100, Math.max(0, pct))) + "%";
}

/**
 * A tile's values (`kitTileList` row) without its handlers: `may` is whether this person may act on the photo, `pct` the
 * upload's progress when it is uploading and known.
 */
export function tileView(t: { subject: string; state: TileState }, may: boolean, pct: number | null = null) {
  const word = tileWord(t.state, pct);
  const icon = TILE_STATES[t.state][1];
  return {
    subject: t.subject,
    act: may,
    word,
    icon,
    cls: "kit-tile is-" + t.state,
    failed: t.state === "failed",
    busy: t.state === "uploading",
    limit: t.state === "limit",
    aria: "Photo: " + t.subject + ". " + word + ". Open the photo",
    upload: t.state === "phone" && may,
    failedAct: t.state === "failed" && may,
  };
}

/** How long the sample's upload climbs before it reads Uploaded (the design's 1,400 ms). */
export const UPLOAD_MS = 1400;

/**
 * Upload one photo: offline it fails at once (Retry is offered, the photo stays on the phone); online it is uploading
 * until the store confirms it. `set` writes the tile's state; `confirmed` is called with a function that marks it done.
 */
export function upload(offline: boolean, set: (s: TileState) => void, confirmed: (done: () => void) => void): void {
  if (offline) {
    set("failed");
    return;
  }
  set("uploading");
  confirmed(() => set("uploaded"));
}

/** A retake: a new tile on the phone beside the first, which is kept; the toast offers Undo, which removes the new one. */
export function retake<T extends { id: string; subject: string; state: TileState }>(tiles: T[], t: T, id: string): T[] {
  return tiles.concat({ ...t, id, subject: t.subject + ", retake", state: "phone" });
}

/** The tiles of a React screen: their states, Upload now and Retry (through `send`, which confirms or fails), Retake. */
export function useTiles<T extends { id: string; subject: string; state: TileState }>(start: T[], offline: boolean, send: (t: T) => Promise<boolean>) {
  const [tiles, setTiles] = useState<T[]>(start);
  const setState = (id: string, s: TileState) => setTiles((l) => l.map((t) => (t.id === id ? { ...t, state: s } : t)));
  return {
    tiles,
    upload: (t: T) => upload(offline, (s) => setState(t.id, s), (done) => void send(t).then((ok) => (ok ? done() : setState(t.id, "failed")), () => setState(t.id, "failed"))),
    retake: (t: T, id: string) => {
      setTiles((l) => retake(l, t, id));
      return () => setTiles((l) => l.filter((x) => x.id !== id));
    },
  };
}
