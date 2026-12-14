// What the person has chosen on the Agreement page and what its controls do (A33c2). React state lives in Agreement.tsx; the bag (./bag.ts) reads it.
// Nothing here is a value from the server.
import type { SignerRelationship } from "@rooftec/domain";

import { t } from "./words";

// The choices a sheet offers, by the words the person presses; the bag draws them and save.ts maps each back to the server's own value.
export const REL: Record<SignerRelationship, string> = { owner: t("Owner"), co_owner: t("Co-owner"), tenant: t("Tenant (not an owner)"), other_non_owner: t("Other, not an owner") };
export const METHOD: Record<string, string> = { pdf_returned: t("Signed PDF returned"), paper_in_person: t("Paper signed in person") };
export const SOURCE: Record<string, string> = { county_record: t("County record"), deed: t("Deed"), owner_statement: t("Owner's statement") };
export const PAPER: Record<string, string> = { rooftec_pdf: t("The Rooftec contract PDF"), other_paper: t("Other paper") };
export const ROUTES = [t("In person (paper)"), t("Text from my phone"), t("Email from my mailbox")];
export const CAME = [METHOD.pdf_returned!, METHOD.paper_in_person!];
export const ANSWERS = [t("Yes"), t("No"), t("Unknown")];
// A33d1: how a cancellation came (the server's own methods, in the words a person presses), with the mailed one whose postmark cannot be read as its own choice.
export const HOWS: Record<string, string> = { mail: t("Mail"), hand_delivery: t("Hand delivery"), email: t("Email"), other: t("Other") };
export const HOW_UNREADABLE = t("Mail, postmark unreadable");
export const SOURCES = [t("Not recorded"), SOURCE.county_record!, SOURCE.deed!, SOURCE.owner_statement!];

/**
 * The sheet drawn over the page: Prepare the agreement (PG-50), a signed return (PG-51), a notice acknowledgment (PG-52), e-records consent (PG-53),
 * the oral notice (PG-54), Countersign and execute (PG-55), the Owner override of the hold (PG-56, "ovr"), a customer's cancellation (PG-57, "can"), the reason for a void ("void", the
 * shell's reason sheet), the company identity ("co", the shell's P-60) and the delivery log's three reasons on the same reason sheet: "fail" (what happened), "earlier" (when it was sent)
 * and "revoke" (why the link is withdrawn), each about the delivery in `target`.
 */
export type Sheet = "" | "p50" | "p51" | "p52" | "p53" | "p54" | "p55" | "ovr" | "can" | "void" | "co" | "fail" | "earlier" | "revoke";

export interface UiState {
  sheet: Sheet;
  /**
   * Typed and chosen values by field. PG-50: rel0, rel1, name1, paper, ownHow, ownDay, storm, ins. PG-51: came, when, ack ("true"). PG-52: when.
   * PG-53: who, ch, how, when. PG-54: by, when. PG-55: "route:<project contact id>", last. PG-56: why. PG-57: sent, arrived, how, note. Void, fail, earlier, revoke: text. Company: dname, legal, laddr, lic1, lic2.
   */
  f: Record<string, string>;
  /** Each field's problem, in words ("" or absent: none). */
  err: Record<string, string>;
  /** What the server or the page says about the whole sheet (a refused execution's reason shows here). */
  msg: string;
  busy: boolean;
  /** The signer (their project contact id) a PG-51 or PG-52 is for. */
  signer: string;
  /** The signature (its id) a PG-52 acknowledges. */
  sigId: string;
  /** The delivery (its id) a "fail", "earlier" or "revoke" reason is about. */
  target: string;
  /** The file chosen in a sheet: its name and size in words. */
  file: { name: string; size: string } | null;
  /** True once the person has asked to attach the file (the design's hint line shows). */
  ask: boolean;
  /** A page-level refusal (the alert above the grid), "" for none. */
  refuse: string;
}
export const NO_UI: UiState = { sheet: "", f: {}, err: {}, msg: "", busy: false, signer: "", sigId: "", target: "", file: null, ask: false, refuse: "" };

/** Where the agreement stands: no approved version, none prepared, approved (signing), executed, cancelled or voided. */
export type St = "noversion" | "none" | "approved" | "executed" | "cancelled" | "voided";

/** What a hand-off returned for one delivery: the composed message and its sms: or mailto: address, shown once (never stored by the page beyond this visit) and whether it was copied. */
export interface HandedMsg {
  message: string;
  uri: string | null;
  copied: boolean;
}

/** What a sheet opens with: its starting values, and the signer or signature it is about. */
export interface OpenInit {
  f?: Record<string, string>;
  signer?: string;
  sigId?: string;
  target?: string;
}

/** What the page's controls do (Agreement.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  open: (sheet: Exclude<Sheet, "">, init?: OpenInit) => void;
  close: () => void;
  field: (k: string, v: string) => void;
  save: () => void;
  /** The file input of a sheet changed. */
  pickFile: (e: unknown) => void;
  /** The person asked to attach a file (shows the design's hint). */
  askFile: () => void;
  /** Sales: attach a signed copy of the agreement for a signer (their project contact id); the Owner or an Admin records it. */
  attach: (signer: string) => void;
  /** Release the hold at its computed time (the Order materials control; the server refuses it until then). */
  release: () => void;
  /** The delivery log's controls, by the delivery's id: approve a draft, hand off a queued one (the message shows once), mark a handed one sent, copy and open its message, queue another executed copy. */
  approve: (id: string) => void;
  handoff: (id: string) => void;
  markSent: (id: string) => void;
  copyMessage: (id: string) => void;
  openMessage: (id: string) => void;
  requeue: (id: string) => void;
  /** Open the Send form under the log. */
  openSend: (purpose?: "cancellation_notice") => void;
  /** Open the Retire dialog (Move to Lost & Dead). */
  openRetire: () => void;
  /** Dismiss the page-level refusal. */
  clearRefuse: () => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, open: noop, close: noop, field: noop, save: noop, pickFile: noop, askFile: noop, attach: noop, release: noop, approve: noop, handoff: noop, markSent: noop, copyMessage: noop, openMessage: noop, requeue: noop, openSend: noop, openRetire: noop, clearRefuse: noop, notice: noop };
