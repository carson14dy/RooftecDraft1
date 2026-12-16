// What the person has chosen on the Closeout page and what its controls do (A37 screen). React state lives in Closeout.tsx; the bag (./bag.ts) reads it.
// Nothing here is a value from the server, except the warnings the server asked to have acknowledged (Gates 3).
import type { WarningView } from "../../../lib/acknowledge";

/**
 * The sheet drawn over the page: Mark done (PG-MD, "md"), the walkthrough (PG-WALK, "walk"), Record completion (PG-91, "rec"), a closeout document (PG-92, "doc"),
 * the review request (PG-REV, "rev"), a warranty-pack entry (PG-REG, "reg"), Close the job (PG-CLOSE, "close"), and the kit sheets of a punch item (P-89, "punch"),
 * its resolution (P-90, "fix") and a callback (P-94, "cb").
 */
export type Sheet = "" | "md" | "walk" | "rec" | "doc" | "rev" | "reg" | "close" | "punch" | "fix" | "cb";
/** The warranty-pack entry the PG-REG sheet takes: the product, the color or the manufacturer's registration number. */
export type RegWhat = "product" | "colour" | "num";

export interface UiState {
  sheet: Sheet;
  /** Typed and chosen values by field: note, kind, who (a comma-joined list), when, said, text, num, what, where, date. */
  f: Record<string, string>;
  /** Each field's problem, in words ("" or absent: none). */
  err: Record<string, string>;
  /** What the server or the page says about the whole sheet. */
  msg: string;
  busy: boolean;
  /** Which completion PG-91 records. */
  which: "physical" | "paperwork";
  /** The checklist line (its key) PG-MD marks done, and its name. */
  line: string;
  lineName: string;
  /** The closeout document PG-92 stores, and whether it replaces the stored one. */
  doc: "certificate" | "warranty";
  rep: boolean;
  /** The warranty-pack entry PG-REG takes. */
  regWhat: RegWhat;
  /** The punch item (its id) P-90 resolves. */
  punchId: string;
  /** The server's warnings for the open sheet's save (409 acknowledge_required: nothing was written), and the fingerprints the person has acknowledged. */
  warnings: WarningView[];
  ack: string[];
}
export const NO_UI: UiState = { sheet: "", f: {}, err: {}, msg: "", busy: false, which: "physical", line: "", lineName: "", doc: "certificate", rep: false, regWhat: "colour", punchId: "", warnings: [], ack: [] };

/** What the page's controls do (Closeout.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  open: (sheet: Exclude<Sheet, "">, init?: Partial<Pick<UiState, "which" | "line" | "lineName" | "doc" | "rep" | "regWhat" | "punchId">> & { f?: Record<string, string> }) => void;
  close: () => void;
  field: (k: string, v: string) => void;
  /** The open sheet's Save: the page sends the request the sheet is for. */
  save: () => void;
  /** The Acknowledge of a warning the server asked for: the same save again with the fingerprint (app/lib/acknowledge.ts withAcknowledged). */
  acknowledge: (fingerprint: string) => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
  /** The stale-edit banner's Reload (never drawn live: the banner is off). */
  reload: () => void;
  /** "Send by email" or "Send by text" on the stored certificate or warranty: the page asks for the link's last day and who it goes to, then queues, approves and hands off. */
  send: (doc: "certificate" | "warranty", channel: "email" | "text") => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, open: noop, close: noop, field: noop, save: noop, acknowledge: noop, notice: noop, reload: noop, send: noop };
