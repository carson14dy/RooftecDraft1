// What the person has chosen on the Payments page and what its controls do (A34c). React state lives in Payments.tsx; the bag (./bag.ts) reads it.
// Nothing here is a value from the server.

/** The sheet drawn over the page: the schedule (PG-61), Record payment (PG-62), Create invoice (PG-65), the credit memo (PG-66), Hand over in person (PG-67), a work day (P-68, "wd"), the reason a proposed work day is returned (K6, "ret"). */
export type Sheet = "" | "sch" | "pay" | "inv" | "cred" | "hand" | "fol" | "ref" | "wd" | "ret";
/** The follow-ups a ledger row offers (the old screen's row actions): settle, fail and release open PG-63 ("fol"); refund and reverse open PG-64 ("ref"). */
export type FollowKind = "settled" | "failed" | "released_by_mortgagee" | "refund" | "reversal";

export interface UiState {
  sheet: Sheet;
  /** Typed and chosen values by field: a0..a2, u0..u2, o0..o2 (the schedule), what, inst, amt, payer, date, tender, ref, why, day, note, "to:<contact id>". */
  f: Record<string, string>;
  /** Each field's problem, in words ("" or absent: none). */
  err: Record<string, string>;
  /** What the server or the page says about the whole sheet. */
  msg: string;
  busy: boolean;
  /** The installment whose invoice the credit memo is on (its document id), while PG-66 is open. */
  creditFor: string;
  /** The ledger entry (its id) and the kind of follow-up on it, while PG-63 or PG-64 is open. */
  followFor: string;
  followKind: FollowKind | "";
  /** The work day (its id) a correction replaces, while P-68 is open ("" is a new work day); the proposal (its id) being returned, while K6 is open. */
  workFor: string;
  /** The money figure or installment whose ledger rows are shown ("" for all): "inst:Deposit" or a figure key. */
  filter: string;
  /** The hand-over (its id) whose "Hand off" is in flight, so its button says so ("" for none). */
  handId: string;
}
export const NO_UI: UiState = { sheet: "", f: {}, err: {}, msg: "", busy: false, creditFor: "", followFor: "", followKind: "", workFor: "", filter: "", handId: "" };

/** What the page's controls do (Payments.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  open: (sheet: Exclude<Sheet, "">, init?: { f?: Record<string, string>; creditFor?: string; follow?: { id: string; kind: FollowKind }; workFix?: string }) => void;
  close: () => void;
  field: (k: string, v: string) => void;
  setFilter: (f: string) => void;
  save: () => void;
  /** Approve a draft hand-over (a delivery id), or mark an approved one handed. */
  approve: (deliveryId: string) => void;
  handed: (deliveryId: string) => void;
  /** "Hand off" on an approved electronic hand-over: the server re-checks and hands it over (its address goes to the links panel) or says why not. */
  handOff: (deliveryId: string) => void;
  /** "Send by email" or "Send by text" on a paper (its document id): queue, approve and hand off; the person then clicks the link. */
  send: (documentId: string, channel: "email" | "text") => void;
  /** Accept a proposed work day (its id): the Owner or an Admin; the lien deadline then counts it. */
  wdAccept: (proposalId: string) => void;
  /** Return button of the reason dialog: sends the typed reason for the proposal the dialog was opened on. */
  wdReturn: () => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, open: noop, close: noop, field: noop, setFilter: noop, save: noop, approve: noop, handed: noop, handOff: noop, send: noop, wdAccept: noop, wdReturn: noop, notice: noop };
