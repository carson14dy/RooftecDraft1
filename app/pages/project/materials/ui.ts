// What the person has chosen on the Materials page and what its controls do (A35a, P3). React state lives in Materials.tsx; the bag (./bag.ts,
// ./sheets.ts) reads it. Nothing here is a value from the server.

export type Tab = "picklist" | "deliveries" | "returns" | "costs";
export const TAB_IDS: readonly Tab[] = ["picklist", "deliveries", "returns", "costs"];

/** The sheet drawn over the page. "line" is not here: the line's events sheet is open while `UiState.line` names a row and `sheet` is empty. */
export type Sheet = "" | "act" | "place" | "conf" | "move" | "rec" | "sup" | "supadd" | "rcpt" | "cost";
/** What the small line sheet records. "refuse" is a refused substitution (its units are fixed, its reason is the note); "return" (A35b) needs its photo. */
export type ActMode = "wrong" | "short" | "cancel" | "reorder" | "refuse" | "return";
/** Where a chosen file goes: the delivery photo of "Delivered wrong", the Confirm delivery file, the photo of the drop in Record delivery. */
export type FileSlot = "photo" | "confirm" | "drop";

export interface UiState {
  /** The pick list line whose events sheet is open (the row's id), or "". */
  line: string;
  sheet: Sheet;
  mode: ActMode | "";
  /** The row the small line sheet acts on. */
  actRow: string;
  /** Typed and chosen values: units, note, what, date, ref, sup, mode, reason, sname, kind, phone, "pp:<line id>" and "q:<row id>". */
  f: Record<string, string>;
  /** Each field's problem, in words ("" or absent: none). */
  err: Record<string, string>;
  /** What the server or the page says about the whole sheet. */
  msg: string;
  /** The order or the schedule moved while the sheet was open. */
  stale: boolean;
  busy: boolean;
  /** The chosen files, as the sheet names them ("name · size"). The file itself is held by Materials.tsx. */
  files: Partial<Record<FileSlot, string>>;
}
export const NO_UI: UiState = { line: "", sheet: "", mode: "", actRow: "", f: {}, err: {}, msg: "", stale: false, busy: false, files: {} };

/** A control that writes at once, with no sheet. */
export type Quick = { kind: "fulfil"; value: "pickup" | "delivery" | "undecided" } | { kind: "accept"; row: string };

/** What the page's controls do (Materials.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  tab: (id: Tab) => void;
  openLine: (id: string) => void;
  closeSheet: () => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  /** Open a sheet with its starting values. */
  open: (sheet: Exclude<Sheet, "">, init?: { mode?: ActMode; row?: string; f?: Record<string, string> }) => void;
  field: (key: string, value: string) => void;
  /** Save the open sheet. */
  save: () => void;
  /** Choose a file for a slot (a hidden file input opens). */
  pickFile: (slot: FileSlot) => void;
  /** A file the sheet's own file input gave. */
  fileChosen: (slot: FileSlot, file: File | null | undefined) => void;
  quick: (q: Quick) => void;
  /** The receipt photo (A35b, Order and deliveries): open the file picker, and file the chosen file at once as a job document of kind receipt. */
  receiptPick: () => void;
  receiptFile: (file: File | null | undefined) => void;
  /** Read the order and the schedule again; the sheet stays and the typed text is kept. */
  reload: () => void;
  keep: () => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = {
  go: noop, tab: noop, openLine: noop, closeSheet: noop, retry: noop, menuKey: noop, open: noop, field: noop, save: noop, pickFile: noop, fileChosen: noop, quick: noop, receiptPick: noop, receiptFile: noop, reload: noop, keep: noop,
};
