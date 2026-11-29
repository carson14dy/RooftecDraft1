// K4, the stale-edit alert (A6): when someone else changed a record since the sheet opened, the first Save writes
// nothing and the sheet says so, with "Reload latest" (back to what is on file now, the typing dropped) and "Keep my
// text" (stay, and Save again on purpose). Ported from the shell template's kit (kitSave, kitStaleReload, kitStaleKeep)
// as behaviour only; the server answers a stale save with 409 and who changed it and when (plan 2.1).
import { useState } from "react";

import { offlineSave, type OfflineSave } from "./ConnectionPill";

export interface StaleState {
  /** The alert is up. */
  stale: boolean;
  /** The person chose after the alert: the next Save goes through. */
  staleOk: boolean;
}

/**
 * A Save in a kit sheet: refused offline when the sheet cannot queue (`off`, from offlineSave), the stale alert when the
 * record changed (`conflict`) and the person has not chosen yet, else the save runs. Returns what happened.
 */
export function guardSave(st: StaleState, conflict: boolean, off: OfflineSave | null, save: () => void, alert: () => void): "refused" | "stale" | "saved" {
  if (off && !off.q) return "refused";
  if (conflict && !st.staleOk) {
    alert();
    return "stale";
  }
  save();
  return "saved";
}

/** "Reload latest": the alert goes, the fields go back to what was on file when the sheet opened, nothing is typed. */
export function reloadLatest<F extends object>(opened: F): { stale: false; staleOk: true; fields: F; dirty: false } {
  return { stale: false, staleOk: true, fields: { ...opened }, dirty: false };
}

/** "Keep my text": the alert goes and the typing stays; the next Save is the person's choice. */
export function keepMine(): { stale: false; staleOk: true } {
  return { stale: false, staleOk: true };
}

export { offlineSave };

/**
 * The alert for a React sheet, from the fields as they were when it opened (`opened`): save(conflict, off, write) shows
 * the alert on the first stale Save and writes nothing; keep() closes it with the typing kept, reload() closes it with
 * the fields back to `opened` (handed to `apply`, and returned), and the Save after either goes through. A Save that
 * went through ends the choice: the next stale Save alerts again, as a new opening of the sheet does (reset()).
 *
 * What it does not do: it does not hold one save per press. After Keep my text, two save(true, …) calls in one handler
 * both see the choice and both run `write`, so a screen's `write` goes through useOncePerTap (./OncePerTap), as the
 * sample build's goes through kitRun. And it raises the alert only for a conflict known before the write (`conflict`
 * true); a server's 409 answer, with who changed the record and when, has no way in yet beyond a second save(true, …).
 * That answer's shape is A28's (plan 2.1).
 */
export function useStaleEdit<F extends object>(opened: F, apply?: (fields: F) => void) {
  const [st, setSt] = useState<StaleState>({ stale: false, staleOk: false });
  const fresh = (): StaleState => ({ stale: false, staleOk: false });
  return {
    ...st,
    save: (conflict: boolean, off: OfflineSave | null, write: () => void) => {
      const r = guardSave(st, conflict, off, write, () => setSt({ stale: true, staleOk: false }));
      if (r === "saved") setSt(fresh());
      return r;
    },
    reload: (): F => {
      const r = reloadLatest(opened);
      setSt({ stale: r.stale, staleOk: r.staleOk });
      apply?.(r.fields);
      return r.fields;
    },
    keep: () => setSt(keepMine()),
    /** A new opening of the sheet: no alert, and the first stale Save alerts again. */
    reset: () => setSt(fresh()),
  };
}
