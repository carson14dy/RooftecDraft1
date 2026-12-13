// What the person has chosen on the Production page and what its controls do (A36a-1 screen). React state lives in Production.tsx; the bag (./bag.ts) reads it.
// Nothing here is a value from the server.

/**
 * The sheet drawn over the page: the readiness sign-off (PG-82, "sign"), a schedule entry added or confirmed (PG-78, "ent"), the install's move (the kit sheet P-76, "move"),
 * a work order published (PG-80, "wo"), a work-order decision recorded (PG-81, "dec"), a crew phone assigned (PG-87, "crew") and a work day proposed (PG-WD, "wd").
 */
export type Sheet = "" | "sign" | "ent" | "move" | "wo" | "dec" | "crew" | "wd";

export interface UiState {
  sheet: Sheet;
  /** Typed and chosen values by field: kind, day, time, stat, note, reason, notes, state, pick, date. */
  f: Record<string, string>;
  /** Each field's problem, in words ("" or absent: none). */
  err: Record<string, string>;
  /** What the server or the page says about the whole sheet. */
  msg: string;
  busy: boolean;
  /** PG-78: a first entry ("add") or the confirmation of the head ("confirm"). */
  mode: "add" | "confirm";
  /** The schedule entry (its id) PG-78 confirms and the move sheet moves. */
  entId: string;
  /** PG-82: the facts' hash the sheet was opened on; the sign-off names it, so a read that moved since is refused. */
  sha: string;
}
export const NO_UI: UiState = { sheet: "", f: {}, err: {}, msg: "", busy: false, mode: "add", entId: "", sha: "" };

/** What the page's controls do (Production.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  open: (sheet: Exclude<Sheet, "">, init?: Partial<Pick<UiState, "mode" | "entId" | "sha">> & { f?: Record<string, string> }) => void;
  close: () => void;
  field: (k: string, v: string) => void;
  /** Put a problem under one field of the open sheet without taking its text. */
  warn: (k: string, text: string) => void;
  /** The open sheet's Save: the page sends the request the sheet is for. */
  save: () => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
  /** A control with no sheet: take back the open work-day proposal (its id). */
  withdraw: (id: string) => void;
  /** A control with no sheet: end the crew phone's assignment (its user id). */
  endCrew: (userId: string) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, open: noop, close: noop, field: noop, warn: noop, save: noop, notice: noop, withdraw: noop, endCrew: noop };
