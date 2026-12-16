// What the person has chosen on the Production page and what its controls do (A36a-1 screen). React state lives in Production.tsx; the bag (./bag.ts) reads it.
// Nothing here is a value from the server.
import type { WarningView } from "../../../lib/acknowledge";

/**
 * The sheet drawn over the page: the readiness sign-off (PG-82, "sign"), a schedule entry added or confirmed (PG-78, "ent"), the install's move (the kit sheet P-76, "move"),
 * a work order published (PG-80, "wo"), a work-order decision recorded (PG-81, "dec"), a crew phone assigned (PG-87, "crew") and a work day proposed (PG-WD, "wd"), a permit recorded (PG-77, "permit"), the open permits checked (PG-CA, "check") and a site review recorded (the kit sheet P-79, "site"),
 * a change request submitted (PG-83, "co"), its customer price set (PG-PR, "price"), a change-order version approved (the kit sheet P-84, "appr") and one returned (P-41, "ret"),
 * the customer's signed form uploaded (PG-85, "up"), a change order applied (PG-86, "ap") and what the crew found recorded (PG-HC, "hc").
 */

export type Sheet = "" | "sign" | "ent" | "move" | "wo" | "dec" | "crew" | "wd" | "permit" | "check" | "site" | "co" | "price" | "appr" | "ret" | "up" | "ap" | "hc";

/** One result of the City lookup (POST /permit-lookup), only the fields the sheet prints. `token` is the server's sealed result; the page never builds one. */
export interface LookResult {
  source: "stored" | "city";
  permitNumber: string | null;
  status: string | null;
  appliedOn: string | null;
  issuedOn: string | null;
  finalizedOn: string | null;
  usable: boolean;
  refusal: string | null;
  flags: string[];
  changes: Array<{ field: string; from: string | null; to: string }>;
  token: string | null;
}
/** What the lookup answered, as the sheet draws it. `running` is true while the person's press is out. */
export interface LookState {
  running: boolean;
  state: string;
  message: string | null;
  cityNote: string | null;
  results: LookResult[];
  asOfText: string | null;
  credit: string | null;
}
/** One line of the check of all open permits. */
export interface CheckRow {
  head: string;
  src: string;
  changes: string[];
  token: string | null;
  used: boolean;
}
export interface CheckState {
  running: boolean;
  unavailable: boolean;
  rows: CheckRow[];
  /** Lines of jobs the check could not answer for, as the server says them. */
  noted: string[];
  credit: string | null;
}

/** P-84: what the Approve sheet read when it opened: the version's revision and snapshot hash (the approval names them), its valid-until state and the changed-price list. */
export interface ApprState {
  state: "loading" | "ready" | "failed";
  message: string;
  revision: number;
  snapshotSha256: string;
  /** True when the company's price-hold days are not set (CLK-10): the date is then required. */
  holdUnset: boolean;
  /** Every price on the version that differs from its default (GET /quote-versions/:id/changed-prices); empty when none differs. */
  changed: ChangedRow[];
}
/** One changed price as the server sends it: the default's id, what it is, the default and the price used (both absent for a cost the viewer may not read), who changed it and when. */
export interface ChangedRow {
  id: string;
  what: string;
  default?: { known: true; value: string } | { known: false; reason: string };
  value?: string;
  by: string | null;
  at: string | null;
  amountHidden: boolean;
}

/** PG-86: what the Apply sheet read when it opened: the version's revision and the day its price is valid until (null when none is set). */
export interface ApplyState {
  state: "loading" | "ready" | "failed";
  message: string;
  revision: number;
  until: string | null;
  /** The warnings the server answered the apply with (acknowledge_required), pending and acknowledged; the next press acknowledges the pending ones. */
  warnings?: WarningView[];
}
/** The file a person chose in PG-85: only what the page reads of it. */
export interface PickedUpload {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface UiState {
  sheet: Sheet;
  /** Typed and chosen values by field: kind, day, time, stat, note, reason, notes, state, pick, date. */
  f: Record<string, string>;
  /** Each field's problem, in words ("" or absent: none). */
  err: Record<string, string>;
  /** What the server or the page says about the whole sheet. */
  msg: string;
  busy: boolean;
  /** Gates 3: the warnings the server answered (409 acknowledge_required) for the open sheet, shown with an Acknowledge button; and the fingerprints already acknowledged, sent with the next press. */
  warnings: WarningView[];
  ack: string[];
  /** PG-78: a first entry ("add") or the confirmation of the head ("confirm"). */
  mode: "add" | "confirm";
  /** The schedule entry (its id) PG-78 confirms and the move sheet moves. */
  entId: string;
  /** PG-82: the facts' hash the sheet was opened on; the sign-off names it, so a read that moved since is refused. */
  sha: string;
  /** PG-77: the permit record (its id) the sheet was opened on, or null for the job's first; the save names it, so a record that moved since is refused. */
  permitId: string | null;
  /** PG-77: the City lookup's answer; PG-CA: the check's answer. Null until a person presses. */
  look: LookState | null;
  check: CheckState | null;
  /** P-84: the approval's reads; null unless the Approve sheet is open. */
  appr: ApprState | null;
  /** PG-86: the apply's read; null unless the Apply sheet is open. PG-85: the chosen file; null until one is chosen. */
  apply: ApplyState | null;
  file: PickedUpload | null;
}
export const NO_UI: UiState = { sheet: "", f: {}, err: {}, msg: "", busy: false, warnings: [], ack: [], mode: "add", entId: "", sha: "", permitId: null, look: null, check: null, appr: null, apply: null, file: null };

/** What the page's controls do (Production.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  open: (sheet: Exclude<Sheet, "">, init?: Partial<Pick<UiState, "mode" | "entId" | "sha" | "permitId">> & { f?: Record<string, string> }) => void;
  close: () => void;
  field: (k: string, v: string) => void;
  /** Put a problem under one field of the open sheet without taking its text. */
  warn: (k: string, text: string) => void;
  /** The open sheet's Save: the page sends the request the sheet is for. */
  save: () => void;
  /** Gates 3: Acknowledge on a warning of the open sheet (its fingerprint); the page sends the same request again with it. */
  acknowledge: (fingerprint: string) => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
  /** A control with no sheet: take back the open work-day proposal (its id). */
  withdraw: (id: string) => void;
  /** A control with no sheet: end the crew phone's assignment (its user id). */
  endCrew: (userId: string) => void;
  /** P-84: open the Approve sheet on a change-order version (its id); the sheet reads the version and its changed prices. */
  apprOpen: (versionId: string) => void;
  /** PG-86: open the Apply sheet on a change-order version (its id); the sheet reads the version first. */
  applyOpen: (versionId: string) => void;
  /** PG-85: the signed form the person chose (null clears it). */
  chooseFile: (file: PickedUpload | null) => void;
  /** A control with no sheet: the author takes back an open change request (its id). */
  withdrawRequest: (id: string) => void;
  /** PG-77: look the permit up (the stored copy, then the City); a person's press, saves nothing. */
  lookup: () => void;
  /** PG-77: save the one usable result of the lookup ("Use these"). */
  useLook: () => void;
  /** PG-CA: open the sheet and check every open permit (a person's press). */
  check: () => void;
  /** PG-CA: save one row's changes (its index), or every row's (null). */
  useCheck: (row: number | null) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, open: noop, close: noop, field: noop, warn: noop, save: noop, acknowledge: noop, notice: noop, withdraw: noop, endCrew: noop, apprOpen: noop, applyOpen: noop, chooseFile: noop, withdrawRequest: noop, lookup: noop, useLook: noop, check: noop, useCheck: noop };
