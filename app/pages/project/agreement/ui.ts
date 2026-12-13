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
export const SOURCES = [t("Not recorded"), SOURCE.county_record!, SOURCE.deed!, SOURCE.owner_statement!];

/**
 * The sheet drawn over the page: Prepare the agreement (PG-50), a signed return (PG-51), a notice acknowledgment (PG-52), e-records consent (PG-53),
 * the oral notice (PG-54), Countersign and execute (PG-55), the reason for a void ("void", the shell's reason sheet) and the company identity ("co", the shell's P-60).
 */
export type Sheet = "" | "p50" | "p51" | "p52" | "p53" | "p54" | "p55" | "void" | "co";

export interface UiState {
  sheet: Sheet;
  /**
   * Typed and chosen values by field. PG-50: rel0, rel1, name1, paper, ownHow, ownDay, storm, ins. PG-51: came, when, ack ("true"). PG-52: when.
   * PG-53: who, ch, how, when. PG-54: by, when. PG-55: "route:<project contact id>", last. Void: text. Company: dname, legal, laddr, lic1, lic2.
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
  /** The file chosen in a sheet: its name and size in words. */
  file: { name: string; size: string } | null;
  /** True once the person has asked to attach the file (the design's hint line shows). */
  ask: boolean;
  /** A page-level refusal (the alert above the grid), "" for none. */
  refuse: string;
}
export const NO_UI: UiState = { sheet: "", f: {}, err: {}, msg: "", busy: false, signer: "", sigId: "", file: null, ask: false, refuse: "" };

/** What a sheet opens with: its starting values, and the signer or signature it is about. */
export interface OpenInit {
  f?: Record<string, string>;
  signer?: string;
  sigId?: string;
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
  /** Dismiss the page-level refusal. */
  clearRefuse: () => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, open: noop, close: noop, field: noop, save: noop, pickFile: noop, askFile: noop, attach: noop, clearRefuse: noop, notice: noop };
