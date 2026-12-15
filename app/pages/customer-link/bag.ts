// The customer link page's bag (A38 T2): every value the generated Customer-Link board (app/ui/generated/Customer-Link.tsx) reads, from the public answer (./data.ts).
// Pure: no I/O, no clock, no sample data. The meaning of each key follows the design's logic (once app/ui/legacy/Customer-Link.logic.ts, now the sample board's app/sample/customer-link-design.ts, pageVals), read and not imported.
//
// What this bag does that the design does not (docs/changes/2026-12-12-A38.md, the 2026-12-13 plan-gate lines):
//   * The failure sentences are the old link page's own (the design's two-part form: a heading and a line). The page's own state "Opening your documents." is the busy heading.
//   * An invoice link shows "Amount due now: {amount or unknown}" from the stored invoice paper's own cents, and "Pay by check to {payee}." in the card's note line.
//     Never a Pay button: `pgInst` is empty (no row has `pay`), `pgOweOn`, `pgStaffOn` and the pay dialog stay off. Unknown is never $0.00.
//   * "For {property}", "View {title}" and the banner's "Wording {wording}." are English glue around a value, written as template text with no word row: a free `{1}` pattern with that little fixed text would turn typed text on other pages
//     (tests/unit/words-screens.test.ts), and this public page has no language to read (the answer carries none).
//   * "View" opens the stored file (the page fetches it with the link header); there is no paper dialog (`shp` holds no PGDOC) and no pay dialog (no PGPAY).
//   * Regions the public answer cannot fill stay off: "How to accept", the call-your-rep link and the Questions card (live.css hides it).
import type { Bag } from "../../ui/runtime";
import type { FailCode, LinkBody, LinkData } from "./data";
import { t, tp } from "./words";

export interface Actions {
  agree: () => void;
  view: (sha256: string) => void;
}
export const NO_ACTIONS: Actions = { agree: () => {}, view: () => {} };

export interface LinkInput {
  data: LinkData;
  act: Actions;
  /** A call is in flight (the page's `busy`): the View buttons are disabled meanwhile, as the old page did. */
  busy?: boolean;
}

/** An agreement to review whose consent is not yet given, with documents to open: View stays shut until the customer agrees. */
export function isLocked(link: Pick<LinkBody, "purpose" | "consented" | "files">): boolean {
  return link.purpose === "review_and_sign" && !link.consented && link.files.length > 0;
}

/** The old page's one line under the documents of a documents link: the executed copy's, or (every other documents link) the print, sign and return line. */
export function noteOf(link: Pick<LinkBody, "purpose" | "files">): "executed" | "print" | null {
  if (link.purpose !== "documents") return null;
  // The notice of cancellation on its own (a cancellation_notice send) is not told to "sign and return": no line is written about what to do with it.
  if (link.files.length > 0 && link.files.every((f) => f.kind === "notice")) return null;
  return link.files.some((f) => f.kind === "execution_record") ? "executed" : "print";
}

/** The heading and the line under it, for each way the link can fail (the old page's sentences, split as the design splits them). */
export const FAIL_TEXT: Readonly<Record<FailCode, readonly [string, string]>> = {
  link_unavailable: [t("This link is not available."), ""],
  link_expired: [t("This link has expired."), t("Ask your contractor for a new one.")],
  link_revoked: [t("This link was withdrawn by your contractor."), ""],
  link_closed: [t("This link is no longer current."), t("Ask your contractor for your current documents.")],
  not_current: [t("This link is no longer current."), t("Ask your contractor for your current documents.")],
  no_token: [t("This page opens from the link in your contractor's message."), t("Open that link again.")],
  error: [t("Something went wrong. Try again later."), ""],
};

/** The heading of the link, by what it carries (the design's link kinds). Anything else is "Your documents". */
export function headingOf(link: Pick<LinkBody, "purpose" | "files">): string {
  if (link.purpose === "review_and_sign") return t("Your agreement");
  const kinds = new Set(link.files.map((f) => f.kind));
  if (kinds.has("execution_record")) return t("Your signed agreement");
  if (kinds.has("customer_quote")) return t("Your quote");
  if (kinds.has("change_order")) return t("Your change order");
  if (kinds.has("completion_certificate") || kinds.has("warranty")) return t("Your completion papers");
  if (kinds.has("invoice")) return t("Your invoice");
  if (kinds.has("receipt")) return t("Your receipt");
  if (kinds.has("credit_memo")) return t("Your credit memo");
  return t("Your documents");
}

/** Cents (whole digits, as text) as dollars with a comma every three digits; anything else is unknown. "0" is a known zero. Built from the digits: no figure is written in the code. */
export function dollarsOf(cents: string | null): string | null {
  if (cents === null || !/^\d{1,18}$/.test(cents)) return null;
  const n = BigInt(cents);
  const whole = (n / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${whole}.${(n % 100n).toString().padStart(2, "0")}`;
}

const blank = (): Bag => ({
  pgCo: "", pgFacts: [], pgLeadOn: false, pgLead: "", pgUntil: "", pgErNo: false, pgErYes: false, pgErText: "", pgAgree: () => {}, pgLocked: false, pgLockId: "", pgDocs: [], pgNoDocs: false,
  pgPayOn: false, pgDueText: "", pgHeldOn: false, pgHeldText: "", pgStaffOn: false, pgStaff: "", pgInst: [], pgOweOn: false, pgCheck: "", pgAccept: false, pgSteps: [], pgSign: false,
  pgRepOn: false, pgRepText: "", pgRepHref: "", pgRepCall: () => {},
});

export function linkBag(i: LinkInput): Bag {
  const d = i.data;
  const link = typeof d === "object" && "link" in d ? d.link : null;
  const fail = typeof d === "object" && "fail" in d ? d.fail : null;
  const shell: Bag = {
    // the page frame the board draws inside (no office shell, no sidebar, no map), and the two dialogs it never opens
    shPageOk: true, shPageDenied: false, shSideCls: "", shp: {}, kitMapShow: false, shScrim: () => {}, shCloseBtn: () => {},
    pgSave: () => {}, pgDocTitle: "", kitPaperShow: false, pgMore: [], pgPay: {}, pgPayNext: () => {}, pgPayBack: () => {}, pgPayGo: () => {},
    // the Questions card: no company phone or email is in the public answer (live.css hides the card)
    pgQText: "", pgTel: "", pgTelHref: "", pgTelAria: "", pgTelGo: () => {}, pgMail: "", pgMailHref: "", pgMailAria: "", pgMailGo: () => {},
  };
  const base = { ...shell, ...blank() };

  if (!link) {
    if (!fail) return { ...base, pgBusy: "true", pgOk: false, pgH1: t("Opening your documents."), pgLeadOn: false };
    const [h, lead] = FAIL_TEXT[fail];
    return { ...base, pgBusy: "false", pgOk: false, pgH1: h, pgLeadOn: lead !== "", pgLead: lead };
  }

  const c = link.contractor;
  const review = link.purpose === "review_and_sign";
  const locked = isLocked(link);
  const inv = link.invoice;
  const amount = inv ? dollarsOf(inv.dueNowCents) : null;
  return {
    ...base,
    pgBusy: "false", pgOk: true, pgH1: headingOf(link), pgLeadOn: true, pgLead: `For ${link.property}`, pgUntil: `${link.expires.text}.`,
    pgCo: c.legalName,
    pgFacts: [{ t: c.address }, { t: tp("City contractor licence no. {1} · SD excise tax licence no. {2}", c.cityLicenseNo, c.exciseLicenseNo) }],
    // consent: asked only on an agreement to review; the sentence it was given is not written by any draft, so no "you agreed" line is drawn
    pgErNo: review && !link.consented, pgErYes: review && link.consented, pgErText: "", pgAgree: i.act.agree,
    // busy disables the same buttons (the board reads one flag), without the consent hint: the hint and its id belong to the lock alone (live.css hides the hint while only busy)
    pgLocked: locked || (i.busy === true && link.files.length > 0), pgLockId: locked ? "pg-lock" : "",
    pgDocs: link.files.map((f) => ({
      title: f.title, subOn: false, sub: "", btnId: `pg-v-${f.sha256.slice(0, 12)}`,
      fpLine: tp("Fingerprint {1}…{2}: it matches the copy your contractor keeps.", f.sha256.slice(0, 4), f.sha256.slice(-4)),
      viewOn: true, denyOn: false, deny: "", aria: `View ${f.title}`, exp: "false", view: () => (locked ? undefined : i.act.view(f.sha256)),
    })),
    pgNoDocs: link.files.length === 0,
    // an invoice link: the stored paper's own amount, and the check line; no installment row, so no Pay button anywhere
    pgPayOn: inv !== null, pgDueText: inv ? tp("Amount due now: {1}", amount ?? t("unknown")) : "",
    pgHeldOn: inv !== null && inv.payee !== "", pgHeldText: inv && inv.payee !== "" ? tp("Pay by check to {1}.", inv.payee) : "",
    pgSign: review && link.files.length > 0,
  };
}
