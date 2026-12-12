// The price import's part of the page (A43b, the PG-IMP sheet): its bag and its two writes. The sheet is shown only when the server's `may.import` is true. A person picks a
// file, "Read the file" posts it to POST /api/pricebook/import/preview (which saves nothing) and the lists show what Confirm would do: matched and changed, new, unchanged,
// no price in the file (unknown, never $0.00) and the rows that could not be read, each refused or skipped row named with its reason. Confirm posts the same file to
// POST /api/pricebook/import/confirm with x-rooftec-file-name and x-rooftec-fingerprint (the SHA-256 the preview gave). Closing the sheet before Confirm saves nothing.
// The design's sheet has no alert block, so every message (already imported, a refusal, a connection) is its status line, pgOffImp. Pure: no I/O but the two writes.
import type { Bag } from "../../ui/runtime";
import { allowed, refusalText, sendRaw, type Done, type Fetch, type Gate } from "./writes";
import { t, tp } from "./words";

/** One row of POST /api/pricebook/import/preview (server/pricebook-import.ts rowView). */
export interface ImportRowV {
  rowNumber: number;
  line: string;
  supplier: string;
  product: string;
  unit: string;
  price: { known: boolean; price?: string };
  observedOn: string | null;
  formulaTextCells: string[];
  target: { kind: "product" | "rate"; id: string; name: string };
  /** add: Confirm saves it. unchanged. unknown_price: the price cell was empty. already_imported: the same file was imported before. */
  action: string;
  /** What is on file now; null when nothing is (unknown) or when the role is not sent it. */
  current: string | null;
}
export interface ImportIssue {
  rowNumber: number;
  reason: string;
}
/** POST /api/pricebook/import/preview (server/pricebook-import.ts previewView). */
export interface ImportPreview {
  fileName: string | null;
  fingerprint: string;
  alreadyImported: { fileName: string; importedAt: string } | null;
  confirmChangesNothing: boolean;
  fileError: string | null;
  counts: { rowsRead: number; toSave: number; unchanged: number; unknownPrice: number; refused: number; skipped: number; alreadyImported?: number };
  rows: ImportRowV[];
  refused: ImportIssue[];
  skipped: ImportIssue[];
}

/** What the sheet holds while it is open. `message` is the status line (a refusal, the stale file). */
export interface ImportState {
  fileName: string;
  preview: ImportPreview | null;
  busy: boolean;
  message: string;
}
export const NO_IMPORT: ImportState = { fileName: "", preview: null, busy: false, message: "" };

export interface ImportInput {
  /** The book's `import` flag: the price routes' own check. */
  may: boolean;
  /** The press of a control the person may not use (the "not built yet" toast). */
  held: () => void;
  state: ImportState;
  open: (e?: unknown) => void;
  pick: () => void;
  read: () => void;
  go: () => void;
  /** "$38.90" from the server's dollar text. */
  usd: (text: string) => string;
  day: (iso: string) => string;
  /** The "needs a connection" line, or "". */
  off: string;
}

interface Item {
  id?: string;
  name: string;
  old?: string;
  t: string;
}
export interface Buckets {
  changed: Item[];
  added: Item[];
  same: Item[];
  none: Item[];
  bad: Array<{ a: string; b: string }>;
}
const EMPTY: Buckets = { changed: [], added: [], same: [], none: [], bad: [] };

/** The preview's rows in the design's five lists. A price the file leaves empty is "unknown", never a number; a cell that began with "=" is kept as text and said so. */
export function bucketsOf(p: ImportPreview, usd: (text: string) => string): Buckets {
  const out: Buckets = { changed: [], added: [], same: [], none: [], bad: [] };
  for (const r of p.rows) {
    const store = r.supplier ? ` · ${r.supplier}` : "";
    const name = `${r.target.name}${store}`;
    const per = r.target.kind === "rate" ? ` ${t("per square")}` : r.unit === "each" ? ` ${t("each")}` : r.unit ? ` ${t("per")} ${r.unit}` : "";
    const text = r.formulaTextCells.length > 0 ? ` · ${t("a cell that began with = is kept as text")}` : "";
    if (!r.price.known || r.price.price === undefined) {
      out.none.push({ name, t: `${t("unknown: no price in the file")}${text}` });
    } else if (r.action === "add") {
      const now = `${usd(r.price.price)}${per}${text}`;
      if (r.current === null) out.added.push({ id: r.target.id, name, t: now });
      else out.changed.push({ id: r.target.id, name, old: usd(r.current), t: now });
    } else out.same.push({ name, t: `${usd(r.price.price)}${per}${text}` });
  }
  for (const x of [...p.refused, ...p.skipped]) out.bad.push({ a: tp("Row {1#}", x.rowNumber), b: x.reason });
  return out;
}

/** The sheet's keys. With no file, nothing read and Import off. */
export function importBag(i: ImportInput): Bag {
  const s = i.state;
  const p = s.preview;
  const b = p && p.fileError === null ? bucketsOf(p, i.usd) : EMPTY;
  const n = b.changed.length + b.added.length;
  const read = p !== null;
  const nothing = read && n === 0;
  const message =
    i.off ||
    s.message ||
    (p?.fileError ? tp("This file cannot be read as a price file: {1}.", p.fileError) : "") ||
    (p?.alreadyImported ? tp("This file was already imported on {1}. Confirming saves nothing.", i.day(p.alreadyImported.importedAt)) : "") ||
    (nothing ? t("Nothing in this file changes a price.") : "");
  return {
    pgImpOpen: i.may ? i.open : i.held,
    pgImpPick: i.may ? i.pick : i.held,
    pgImpRead: i.may ? i.read : i.held,
    pgImpGo: i.may ? i.go : i.held,
    pgOffImp: message,
    pgImp: {
      file: s.fileName, fileLine: p ? `${s.fileName} · ${tp("{1#} rows", p.counts.rowsRead)}` : s.fileName, hasFile: s.fileName !== "", noFile: s.fileName === "", read,
      canRead: s.fileName !== "" && !read && !s.busy,
      // The file names its own lines (supplier prices and labor rates in one file), so there is one kind and it is on.
      kinds: [{ label: t("Supplier prices and labor rates"), pressed: "true", pick: () => {} }],
      prev: b, nC: b.changed.length, nA: b.added.length, nS: b.same.length, nN: b.none.length, nB: p ? b.bad.length : 0,
      goLabel: s.busy ? t("Importing…") : n > 0 ? tp("Import {1} prices", n) : t("Nothing to import"), goOff: n === 0 || s.busy || i.off !== "" || !i.may, nothing,
    },
  };
}

/** What the page does when Confirm's reply comes back. `live` is whether the sheet is still the one Confirm was pressed on: a sheet closed in the meantime is not touched, but an import
 * that committed (`changed`) still refreshes the page and says so, so the book never shows prices older than what was saved. */
export type ConfirmEnd =
  | { kind: "saved"; say: string; closeSheet: boolean }
  | { kind: "nothing"; message: string }
  | { kind: "reread"; message: string }
  | { kind: "refused"; message: string }
  | { kind: "ignore" };
export function confirmEnd(r: Done<{ changed: boolean; import?: unknown; saved: unknown[] }>, fileName: string, live: boolean): ConfirmEnd {
  if (r.ok && r.body.changed) return { kind: "saved", say: tp("{1} prices imported from {2}.", r.body.saved.length, fileName), closeSheet: live };
  if (!live) return { kind: "ignore" };
  if (r.ok) return { kind: "nothing", message: r.body.import ? t("This file was already imported. Nothing changed.") : t("Nothing in this file changes a price.") };
  if (r.status === 409 && r.code === "fingerprint_mismatch") return { kind: "reread", message: refusalText(r) };
  return { kind: "refused", message: refusalText(r) };
}

/** A header value is Latin-1: a name with other characters keeps its letters and loses the rest. */
const headerName = (name: string): string => name.replace(/[^ -~ -ÿ]/g, "?");
const csv = (name: string, extra: Record<string, string> = {}) => ({ "content-type": "text/csv", "x-rooftec-file-name": headerName(name), ...extra });
const refused = (g: Gate): Done<never> => ({
  ok: false, status: 403, code: g.viewing ? "viewing" : "forbidden", message: g.viewing ? t("Nothing is changed while you view as someone else.") : t("Your role does not allow this."),
});

/** The preview saves nothing. */
export function previewImport(f: Fetch, g: Gate, a: { fileName: string; bytes: ArrayBuffer }): Promise<Done<ImportPreview>> | Done<never> {
  if (!allowed(g, "import")) return refused(g);
  return sendRaw<ImportPreview>(f, "/api/pricebook/import/preview", a.bytes, csv(a.fileName));
}
/** Confirm posts the file with x-rooftec-file-name and x-rooftec-fingerprint. The server saves one import per file (a second press is "already imported"). */
export function confirmImport(
  f: Fetch,
  g: Gate,
  a: { fileName: string; fingerprint: string; bytes: ArrayBuffer },
): Promise<Done<{ changed: boolean; import?: unknown; saved: unknown[] }>> | Done<never> {
  if (!allowed(g, "import")) return refused(g);
  return sendRaw(f, "/api/pricebook/import/confirm", a.bytes, csv(a.fileName, { "x-rooftec-fingerprint": a.fingerprint }));
}
