// The price import's part of the page (A43b, held for its own ticket): the PG-IMP sheet's bag and its writes. Today the sheet is never open and every control on it says
// the sheet is not built yet (the "not built yet" toast, as A29 held its controls); the engine's routes are ready (POST /api/pricebook/import/preview and /confirm,
// server/pricebook-import.ts), so the next ticket fills `importBag` and the two writes without editing bag.ts, which calls `importBag` once and spreads what it returns.
import type { Bag } from "../../ui/runtime";
import type { Done, Fetch, Gate } from "./writes";
import { t } from "./words";

export interface ImportInput {
  /** The book's `import` flag: the price routes' own check. */
  may: boolean;
  /** The "not built yet" press. */
  held: () => void;
}

/** One row of POST /api/pricebook/import/preview (server/pricebook-import.ts previewView), read by the sheet's lists once the ticket lands. */
export interface ImportPreview {
  fileName: string | null;
  fingerprint: string;
  alreadyImported: unknown;
  confirmChangesNothing: boolean;
  rows: Array<{ action: string; [k: string]: unknown }>;
  counts: Record<string, number>;
}

/** The sheet's keys, quiet: no file, nothing read, Import off. */
export function importBag(i: ImportInput): Bag {
  return {
    pgImpOpen: i.held,
    pgImpPick: i.held,
    pgImpRead: i.held,
    pgImpGo: i.held,
    pgOffImp: "",
    pgImp: {
      file: "", fileLine: "", hasFile: false, noFile: true, read: false, canRead: false, kinds: [], prev: { changed: [], added: [], same: [], none: [], bad: [] },
      nC: 0, nA: 0, nS: 0, nN: 0, nB: 0, goLabel: t("Nothing to import"), goOff: true, nothing: false,
    },
  };
}

const held = (): Done<never> => ({ ok: false, status: 501, code: "held", message: t("This sheet is not built yet. Nothing was changed.") });
/** The preview saves nothing. Held. */
export function previewImport(_f: Fetch, _g: Gate, _a: { fileName: string; bytes: ArrayBuffer }): Done<ImportPreview> {
  return held();
}
/** Confirm posts the file with x-rooftec-file-name and x-rooftec-fingerprint. Held. */
export function confirmImport(_f: Fetch, _g: Gate, _a: { fileName: string; fingerprint: string; bytes: ArrayBuffer }): Done {
  return held();
}
