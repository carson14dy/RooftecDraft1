// The Document page's bag (A32): every value the generated board (app/ui/generated/Document.tsx: the slim bar, the paper, the panels and the left-off popover) reads, from
// the server's one-document answer (./data.ts) and the viewer's role. Pure: no I/O, no clock, no design logic and no sample data. The meaning of each key follows the
// design's logic (once app/ui/legacy/Document.logic.ts, now the sample board's app/sample/document-design.ts, pageVals), read and not imported; tests/unit/a32-document-parity.test.ts holds the two together.
//
// What this bag does that the design does not (docs/briefs/a32-document-screen.md):
//   * Who may open a document is the server's answer (403 with a reason), never a role table here. The role is read in exactly two places, both of which only
//     choose which bar controls are drawn: Left off this document (not for the General contractor) and Send by email / by text (the design's rule).
//   * The paper is the stored file's own lines (`pages`): no drawn headings, tables or totals, no closing block, no company block, no counsel marks. The footer
//     shows the fingerprint only when the server sent one, and "Page i of n".
//   * "Stored" is the only chip; a printed-on-request kind has no chip and no fingerprint (decision 5). "See what the customer sees" is never drawn (no customer link).
//   * A file that is not the app's own text PDF has no paper: the panel offers Download (decision 6).
//   * Send by email / by text are drawn by the design's rule. A press goes to the job tab whose send sheet sends that kind through the delivery engine (sendRoute); a kind the
//     engine or the tabs cannot send says so in a true sentence and sends nothing. This page builds no message and no address of its own.
//   * Loading draws the bar with Back only. "Could not be read" is not "not on file": it has its own words.
import type { MemberRole } from "../../lib/viewer";
import { shellHref } from "../../shell/links";
import type { Bag } from "../../ui/runtime";
import type { DocData, DocumentBody, RefusalReason } from "./data";
import { t, tp } from "./words";

export interface Actions {
  /** Download and Print: the file route in its own tab. */
  open: (file: string) => void;
  copyFingerprint: (full: string) => void;
  toggleLeft: (e: unknown) => void;
  closeLeft: () => void;
  /** Send by email / by text on a kind that has no send to go to: says why (a true sentence) and sends nothing. */
  held: (sentence: string) => void;
  /** Send by email / by text on a kind the job's tab sends: go to that tab (the delivery engine's own send sheet lives there). */
  go: (href: string) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { open: noop, copyFingerprint: noop, toggleLeft: noop, closeLeft: noop, held: noop, go: noop };

export interface UiState {
  leftOpen: boolean;
  /** The popover's fixed position, set when it opens (a style text). */
  anchor: string;
}
export const NO_UI: UiState = { leftOpen: false, anchor: "" };

export interface DocumentInput {
  role: MemberRole;
  /** The `from` question as the address carries it (the design's file name without its extension, with an optional `#fragment`, e.g. `Survey2-Project#job=…`). */
  from: string | null;
  data: DocData;
  ui: UiState;
  act: Actions;
}

// ---------- Back (the design's pgHash and pageVals) ----------

/** The design's own check of `from`: a design file name with an optional fragment of safe characters. */
export const FROM_RE = /^[A-Za-z0-9-]+(#[A-Za-z0-9=&._-]*)?$/;

/** The sentence Back says for each design file the design names (the design's `names`). */
const BACK_TO: Readonly<Record<string, string>> = {
  "Artboard-brj7": t("Back to the Dashboard"), "Survey2-Project": t("Back to the Overview"), "Survey2-Quote": t("Back to the Quote tab"), "Survey2-Crew": t("Back to the crew phone"),
  "Field-Sales": t("Back to the sales phone"), "TeamHub-Customers": t("Back to Team Hub customers"), CustomerDrawer: t("Back to the customer"), "Project-Lead": t("Back to the Lead tab"),
  "Project-Measure": t("Back to the Measure tab"), "Project-Agreement": t("Back to the Agreement tab"), "Project-Payments": t("Back to the Payments tab"),
  "Project-Materials": t("Back to the Materials tab"), "Project-Production": t("Back to the Production tab"), "Project-Closeout": t("Back to the Closeout tab"),
};

/** Where Back goes and what it says: the page the person came from, else the job's Overview, else the Pipeline. `from` is never put in an address as it is. */
export function backOf(from: string | null, projectId: string | null, jobNumber: string | null): { href: string; aria: string } {
  const name = from && FROM_RE.test(from) ? from.split("#")[0]! : "";
  // A name an object already answers to (constructor, toString …) is no screen: never looked up in a table.
  if (from && name && !(name in Object.prototype)) {
    const file = name;
    const hash = from.includes("#") ? from.slice(from.indexOf("#")) : projectId ? `#job=${projectId}` : "";
    return { href: shellHref(file, hash), aria: (Object.hasOwn(BACK_TO, file) ? BACK_TO[file] : undefined) ?? tp("Back to {1}", file.replace(/-/g, " ")) };
  }
  if (projectId) return { href: `/projects/${encodeURIComponent(projectId)}`, aria: jobNumber ? tp("Back to the Overview of {1}", jobNumber) : t("Back to the Overview") };
  return { href: "/pipeline", aria: t("Back to the Pipeline") };
}

// ---------- the controls the design draws by role and kind ----------

type SeatRole = "owner" | "pm" | "sales" | "gc";
const SEAT: Record<MemberRole, SeatRole> = { owner_admin: "owner", project_manager: "pm", estimator: "sales", general_contractor: "gc", crew: "gc" };

/** The design's send rule (10.2): a stored quote, agreement or cancellation notice for anyone but the General contractor; an invoice, receipt, credit memo, certificate or warranty for the Owner. */
export function sendDrawn(role: MemberRole, doc: Pick<DocumentBody, "kind" | "stored">): boolean {
  const seat = SEAT[role];
  if (!doc.stored || seat === "gc") return false;
  return /^(quote|agreement|cancellation_notice)$/.test(doc.kind) || (seat === "owner" && /^(invoice|receipt|credit_memo|certificate|warranty)$/.test(doc.kind));
}

/** The job tab whose send controls send each kind, through the delivery engine (server/deliveries.ts): the Quote tab sends a quote, the Agreement tab an agreement,
 * the Payments tab an invoice, a receipt and a credit memo, the Closeout tab a completion certificate and a warranty. A change order is held: every change order is a practice copy
 * until counsel answers (plan questions 35 and 47), so it is not sent. */
const SEND_TAB: Readonly<Record<string, string>> = { quote: "quote", agreement: "agreement", invoice: "payments", receipt: "payments", credit_memo: "payments", certificate: "closeout", warranty: "closeout" };

/** Where a press of Send by email / by text goes: the job tab that sends this kind, or the true sentence for a kind nothing sends yet. */
export function sendRoute(doc: Pick<DocumentBody, "kind" | "projectId">): { href: string } | { held: string } {
  const tab = Object.hasOwn(SEND_TAB, doc.kind) ? SEND_TAB[doc.kind] : undefined;
  if (tab) return doc.projectId ? { href: `/projects/${encodeURIComponent(doc.projectId)}/${tab}` } : { held: t("This document is not on a job, so there is no job tab to send it from. Nothing was sent.") };
  if (doc.kind === "change_order") return { held: t("A change order is a practice copy until counsel answers, so it is not sent. Nothing was sent.") };
  if (doc.kind === "cancellation_notice") return { held: t("The delivery engine has no way to send a cancellation notice, so it is not sent from here. Nothing was sent.") };
  return { held: t("This kind of document is not sent from here. Nothing was sent.") };
}

/** The design's constant list of what never prints, with the lines the design adds for a receipt, a pick list and a work order. */
export function leftOff(kind: string): string[] {
  return [
    t("Cost and overhead"), t("Margin"), t("Labor rates and labor for each section"), t("Supplier prices"), t("Setting codes"), t("Draft, inferred and aerial values"), t("Payment references"),
    ...(kind === "receipt" ? [t("The check number of this payment")] : kind === "pick_list" ? [t("Prices and the supplier’s order total")] : kind === "work_order" ? [t("Prices"), t("The customer’s phone and email")] : []),
  ];
}

// ---------- the paper ----------

/** One printed page of the stored file as the paper sheet (K16) reads it: each line a paragraph, the footer's fingerprint only when the server sent one. */
function paperOf(doc: DocumentBody, index: number, count: number): Bag {
  const fp = doc.fingerprint?.full ?? "";
  const blocks = (doc.pages?.[index] ?? [])
    .filter((l) => l.trim() !== "")
    .map((l) => ({ isH: false, isP: true, isB: false, isNote: false, isBlank: false, isList: false, isKv: false, isLines: false, fillAria: "", t: l, items: [], rows: [] }));
  return {
    counsel: false, lang: "", fpWord: fp ? t("Fingerprint") : "", rules: "", counselLine: "", coName: "", co: [], copy: "", hasHead: index === 0, title: doc.title, sub: [], blocks, aria: doc.title,
    hasClosing: false, closeAria: "", closeText: "", signs: [], number: "", fp, page: tp("Page {1#} of {2#}", index + 1, count), // the design's row paper.page-x-of-x
  };
}

// ---------- the panels ----------

interface Panel { h: string; p: string; link: boolean; label: string; href: string }
const DENY: Record<RefusalReason, Panel> = {
  gc: { h: t("This document is for the office and sales."), p: t("You open pick lists, work orders, inspection reports, certificates and warranties. Your jobs are in Pipeline."), link: true, label: t("Open Pipeline"), href: "/pipeline" },
  owner: { h: t("This document is for the Owner."), p: t("Invoices and receipts are for the Owner. The job shows Paid, Outstanding or Unknown."), link: false, label: "", href: "" },
  own: { h: t("This document is on a job that is not yours."), p: t("Amounts show on your own jobs only."), link: false, label: "", href: "" },
};

export function documentBag(i: DocumentInput): Bag {
  const d = i.data;
  const doc = typeof d === "object" && "doc" in d ? d.doc : null;
  const shown = doc && !doc.downloadOnly ? doc : null;
  const paper = shown !== null;
  const refused = typeof d === "object" && "refused" in d ? d.refused : null;
  const back = backOf(i.from, doc?.projectId ?? null, doc?.jobNumber ?? null);

  let deny: Panel | null = null;
  if (refused) deny = DENY[refused];
  else if (doc?.downloadOnly) deny = { h: t("This file opens as a download."), p: t("The app does not draw this file. Download it to open it."), link: true, label: t("Download"), href: doc.file };
  else if (d === "error") deny = { h: t("This document could not be read."), p: t("Try again in a moment, or use Back."), link: false, label: "", href: "" };

  const pages = shown?.pages ?? [];
  const count = Math.max(1, pages.length);
  const first = shown ? paperOf(shown, 0, count) : {};
  const more = shown ? pages.slice(1).map((_, k) => ({ cls: "kit-paper pg-copy2", ...paperOf(shown, k + 1, count) })) : [];
  const fp = shown?.fingerprint ?? null;
  const left = paper && SEAT[i.role] !== "gc";

  return {
    // the page frame the board draws inside, and the popover's own keys
    shPageOk: true, shPageDenied: false, shSideCls: "", shp: { PGLEFT: left && i.ui.leftOpen }, kitAnch: i.ui.anchor, shCloseBtn: i.act.closeLeft, kitMapShow: false,
    $link: (file: string, hash: string) => shellHref(file, hash),
    pgT: {
      back: t("Back"), fp: t("Fingerprint"), link: t("See what the customer sees"), left: t("Left off this document"), email: t("Send by email"), text: t("Send by text"), dl: t("Download"), print: t("Print"),
      newer: t("A newer version of this quote exists."), cur: t("Open the current version"), noneH: t("This document is not on file."), noneP: t("Use Back to return to where you came from."),
      close: t("Close left off this document"), lp: t("These never print on a customer document. Only measured or entered values do."),
    },
    pgBack: back.href, pgBackAria: back.aria,
    pgShow: paper, pgTitle: shown?.title ?? "", kitPaperShow: paper, kitPaper: first, pgMore: more,
    pgChip: shown?.stored ? t("Stored") : "", pgChipCls: shown?.stored ? "pg-chip" : "pg-chip is-none",
    pgFpOn: fp !== null, pgFp: fp ? fp.short : "", pgFpAria: fp ? tp("Copy the full fingerprint, {1}", fp.full) : "", pgFpCopy: () => fp && i.act.copyFingerprint(fp.full),
    pgLink: false, pgLinkHref: "",
    pgLeftOn: left, pgLeftExp: left && i.ui.leftOpen ? "true" : "false", pgLeftOpen: i.act.toggleLeft, pgLeft: shown && left ? leftOff(shown.kind).map((x) => ({ t: x })) : [],
    pgSendOn: shown !== null && sendDrawn(i.role, shown), pgSendExp: "false", pgSend: () => {
      if (!shown) return;
      const r = sendRoute(shown);
      if ("href" in r) i.act.go(r.href);
      else i.act.held(r.held);
    }, pgSent: "",
    pgPreview: false, pgBanner: "", pgWait: false, pgWaitText: "", pgNoDl: !paper, pgSave: () => doc && i.act.open(doc.file), pgSuper: false, pgCurHref: "",
    pgNone: d === "none",
    pgDeny: deny !== null, pgDenyH: deny?.h ?? "", pgDenyP: deny?.p ?? "", pgDenyLink: deny?.link ?? false, pgDenyHref: deny?.href ?? "", pgDenyLabel: deny?.label ?? "",
  };
}
