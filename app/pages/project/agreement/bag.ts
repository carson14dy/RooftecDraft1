// The Agreement page's bag (A33c2): every value the generated page (app/ui/generated/_pages/Project-Agreement.tsx, PageBody and PageAfter, and the project frame it draws
// first) reads for preparing and executing an agreement: Prepare the agreement and its storm and insurance answers, the signers (signed return, notice acknowledgment, attach
// a signed copy), e-records consent and contact consent, the oral notice and execution, Void, the company identity and the Agreement record rail, with the role states, from the
// agreement read (GET /api/projects/:id/agreement). Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic
// (once app/ui/legacy/Project-Agreement.logic.ts, now the sample board's app/sample/agreement-design.ts, pageVals, its second pass), read and not imported. What each role sees comes from the server's flags (`can.manage`) and the role it
// reports, never a guess:
//   * Owner/Admin (`can.manage`) prepare, record, execute and void. Everyone else reads. The General contractor reads with no contract amount and no control; the Crew role has no page.
//   * Unknown is not zero: an amount or a day the server sent as unknown reads "unknown" or "not set", and a figure a role was not sent is not drawn.
//   * The executed job's cards (A33d1, ./executed.ts) are the design's data-driven ones: the Order hold with its Owner override and the walked days (`pgXOn`), the Customer's cancellation
//     (`pg41CanOn`) and the delivery log. The design's first pass (`pgOn`: a lane chart with fixed bars and sample dates, a second Signers card) and `pgRelMain` (a second Signers and a
//     second cancellation card) stay off, so no sentence about the sample job draws and no card draws twice. `pgAll` only sits inside `pg41On` here (and inside `pgOn` and `pgRelMain`, which are off).
//   * The practice signing page is linked from nowhere on this page.
import type { ExecuteCode } from "@rooftec/domain";

import { settingChip } from "../../../kit/SettingChip";
import { reasonView } from "../../../kit/ReasonDialog";
import type { MemberRole } from "../../../lib/viewer";
import { dayText, frameValues, frameTab, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord } from "../overview/data";
import { dollarText } from "../payments/save";
import { repinKeys } from "./repin-keys";
import { ruleSetHeld } from "./rule-set";
import { type AgreementBody, type AgreementPage, type PageData } from "./data";
import { cancelKeys, deliveryKeys, holdKeys, mailGraceChip, noticeRowSend } from "./executed";
import { ANSWERS, CAME, METHOD, PAPER, REL, ROUTES, SOURCE, SOURCES, type Actions, type HandedMsg, type OpenInit, type Sheet, type St, type UiState } from "./ui";
import { t, tp } from "./words";

export { NO_ACTIONS, NO_UI } from "./ui";
export type { Actions, UiState } from "./ui";
const noop = () => {};

export interface AgreementInput {
  jobId: string;
  role: MemberRole;
  data: PageData;
  /** The moment to read the clock at; null before the page has mounted. */
  now: Date | null;
  ui: UiState;
  act: Actions;
  /** Whether the browser says it is online (false: a sheet's Save is held and says why). */
  online?: boolean;
  /** The job's time zone (A60c); the sample build gives none and the page reads in its own literal. */
  timeZone?: string;
  /** The shell's own values (sh* keys). */
  office?: Bag;
  /** What a hand-off returned, by delivery: the composed message shows once, while the delivery waits for its confirmation (kept by the page, never stored). */
  shown?: Record<string, HandedMsg>;
}


// ---------- words ----------

const DOC: Record<string, string> = { contract: t("Contract"), notice: t("Notice of cancellation (two copies)"), execution_record: t("Execution record") };
const DOC_ARIA: Record<string, string> = { contract: t("Open the contract"), notice: t("Open the notice of cancellation, two copies"), execution_record: t("Open the execution record") };
/** Why Execute waits: each of the server's execute-check codes in words. */
const EXECUTE: Record<ExecuteCode, string> = {
  not_approved: t("The agreement is not open for execution."),
  version_closed: t("The quote version is closed."),
  superseded: t("The quote version has a newer version."),
  validity_unknown: t("Price-hold days are unset (CLK-10), so nothing can execute yet."),
  expired: t("The price is past its valid-until date."),
  document_mismatch: t("A signature is bound to other documents than this contract and notice."),
  simulated_only: t("Simulated signatures never execute an agreement."),
  signature_missing: t("Every signer needs a recorded signed return."),
};
/** The practice-copy reasons the server sends as codes, in words (the same sentences the word files hold under `app.agreement-gate-*`). */
const PRACTICE: Record<string, string> = {
  city_license_not_set: t("The City contractor license number is not set."),
  excise_license_not_set: t("The State excise license number is not set."),
  legal_name_not_set: t("The company's legal name is not set."),
  total_not_set: t("The total is not set."),
  extras_not_set: t("The extras are not set."),
  payment_schedule_not_set: t("The payment schedule is not set."),
  valid_until_not_set: t("The valid-until date is not set."),
  warranty_term_not_set: t("The warranty term is not set."),
  spanish_wording_not_lawyer_approved: t("A lawyer has not approved the Spanish wording yet."),
  practice_mode_rule: t("Practice copy until the Owner lifts the practice-mode rule."),
};
/** The agreement's stored state in words, for the record's quote-version line. */
const STATE_WORD: Record<string, string> = { approved: t("Approved"), executed: t("Executed"), cancelled: t("Cancelled"), voided: t("Voided") };
const SPANISH_REFUSAL = PRACTICE.spanish_wording_not_lawyer_approved!;
const low = (s: string) => s.toLowerCase();
const first = (n: string) => n.split(" ")[0] ?? n;
const maybeDay = (m: { known: boolean; value?: string } | undefined): string => (m && m.known && m.value ? dayText(m.value) : t("not set"));

// ---------- the states ----------

/** Where the agreement stands: no approved version, none prepared, approved (signing), executed, cancelled or voided. */
export function stateOf(page: AgreementPage): St {
  const a = page.agreement;
  if (!a) return page.eligibleVersions.length === 0 ? "noversion" : "none";
  return a.state;
}
/** Whether the agreement is prepared and not voided: the signing flow is drawn. */
const isOn = (s: St) => s === "approved" || s === "executed" || s === "cancelled";

/** The words a Spanish sale or a Spanish paper holds the agreement under: the server's own reason, named. */
function spanishHeld(page: AgreementPage): boolean {
  const a = page.agreement;
  return page.salesLanguage === "es" || (!!a && (a.salesLanguage === "es" || a.paper.some((p) => p.language === "es")));
}

/** The page is still reading: the job's head or the agreement (a read that has ended, whatever it answered, is not waiting). The loading line shows while this is true. */
export const agreementWaiting = (d: Pick<PageData, "head" | "agreement">): boolean => d.head === "loading" || d.agreement === "loading";

/** The Owner's or an Admin's company read failed: the identity sheet's Save is held, and the page offers Retry. Only a read that ended in a failure counts (not loading, not skipped). */
export const companyReadFailed = (d: Pick<PageData, "company">): boolean => d.company === "unavailable";

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  const s50 = { ver: "", until: "", name0: "", rel0: [], rel1: [], paper: [], own: [], warn: false, elec: false, preview: "#", label: "", storm: [], ins: [] };
  return {
    ...repinKeys(),
    // The page
    kitChips: {}, kitFrFull: false, kitStale: false, kitStaleKeep: noop, kitAnch: "", shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {}, shCloseBtn: noop, shScrim: noop, shMenuKey: noop,
    pgTop: false, pgFind: "", pgFindCls: "pg-find", pgPayOn: false, pgPay: "", pgWordOn: false, pgWord: "", pgEsOn: false, pgEs: "", pgRefuseOn: false, pgRefuse: "", pgRefuseX: noop,
    pgGrid: false, pgGridCls: "", pgAll: false, pgStaleReload: noop,
    // The design's first pass and A33d's cards: never on here (see the file's header)
    pgOn: false, pgXOn: false, pgRelMain: false, pgOvrRec: [], pgXOrderOff: true, pgXOrderGo: noop, pgXOvrOff: true, pgXOvrGo: noop, pgXOvrX: "false", pgRelSigner: "", pgHoldChip: "", pgHoldChipCls: "kit-pill", pgMailChip: false, pgOrderBtn: false, pgHasReasons: false, pgReasons: [], pgSalesHold: false, pgSalesHoldText: "",
    pgReleased: false, pgRelLine: "", pgRelWhy: "", pgOvrOn: false, pgOvrWait: false, pgOvrOpen: false, pgOvrX: "false", pgOvrGo: noop, pgOvrText: "", pgOvrSave: noop, pgOvrLabel: "",
    pgXChipCls: "kit-pill", pgXChip: "", pgXOrder: false, pgXHasReasons: false, pgXReasons: [], pgXMail: false, pgXSales: false, pgXRel: false, pgXRelLine: "", pgXRelWhy: "", pgXMat: "", pgXOvr: false, pgXOvrText: "",
    pgNowFrac: "0", pgNowTag: "", pgDays: [], pgLane: {}, pgClock: { sd: noop, ftc: noop, hold: noop, override: noop }, pgWinCls: "", pgSdText: "", pgFtcEnd: "", pgHeldLane: false, pgRelLane: false, pgDoneLane: false, pgRelText: "", pgCanLane: false,
    pgDiaCls: "", pgCanLine: false, pgXSmall: "", pgXClkNote: false, pgXClkOn: false, pgXClk: [],
    pgSigners: [], pgConsent: [], pgChannels: [],
    pgCanOwner: false, pgCanSales: false, pgCanDone: false, pgCanIf: "", pgCanGo: noop, pgCanX: "false", pgCan: { rows: [], timely: [], refund: "", at: "", storm: [] }, pgCanMoney: false, pgCanOwed: "", pgMoveLost: false, pgMoveGo: noop, pgCanJob: "",
    pgCanSave: noop, pgCanLabel: "", pgHows: [],
    pg41CanOn: false, pg41Can: { owner: false, ifT: "", sales: false, done: false, rows: [], timely: [], refund: "", storm: [], at: "" },
    // Prepare the agreement
    pg41Prep: false, pgPrepVoid: false, pgPrepVoidLine: "", pgPrepOwner: false, pgPrepOff: false, pgPrepX: "false", pgPrepGo: noop, pgPrepHas: false, pgPrepWhy: [], pgPrepQuote: false, pgPrepSales: false,
    // Signers, consent, oral notice, execution
    pg41On: false, pg41SigPill: "", pg41SigPillCls: "kit-pill", pg41Sig: [], pg41Lock: false, pg41Cons: [], pg41ConsOn: false, pg41ConsGo: noop,
    pg41Oral: "", pg41OralOn: false, pg41OralGo: noop, pg41OralNote: false, pg41UntilOn: false, pg41Until: "", pg41Ban: false, pg41BanText: "",
    pg41ExOn: false, pg41ExOff: true, pg41ExX: "false", pg41ExGo: noop, pg41ExHas: false, pg41ExWhy: [], pg41ExSales: false, pg41Done: false, pg41DoneLine: "",
    // Company identity, the record and the log
    pgIdMain: false, pgIdRail: false, pgCoEdit: false, pgCoGo: noop, pgCo: [],
    pgRecPill: "", pgRecPillCls: "kit-pill", pgRecLine: "", pgDocs: [], pgRecLock: false, pgRecFacts: [], pgAmts: [], pgRules: noop, pgSwOn: false, pgPracticeOn: false, pgPractice: [], pgSignChip: false, pgVoidOn: false, pgVoidGo: noop,
    pgAsOf: false, pgSendOn: false, pgSendGo: noop, pgSamOn: false, pgDelReady: false, pgDels: [], pgDelNone: false, pgDelNotMine: false, pgDelFirst: false, pgDelFirstText: "", pgDelLoading: false, pgDelUnavail: false, pgDelRetry: noop, pgCustOn: false,
    // The sheets
    pgF: {}, pgIn: {}, pgErr: {}, pgBadA: {}, pgMsg: "", pgOffLine: "", pgSaveOff: false, pgFileAsk: noop, pgFileHint: false, pgFileName: "", pgFileIn: noop,
    pgS50: s50, pgS51: { who: "", came: [], fps: "", ackB: false, ackGo: noop, label: "" }, pgS53: { who: [], ch: [], how: [], label: "" }, pgS54: { by: [], label: "" }, pgS55: { rows: [], routes: [], label: "" },
    pg41Save: { p50: noop, p51: noop, p52: noop, p53: noop, p54: noop, p55: noop },
    // The project frame's own keys.
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasMore: false, kitFrMoreX: "false", kitFrMoreOpen: noop,
    kitOn: {}, kitFrMore: [], kitFrWhoAv: "background:#ECEEF2;color:#3B4A5A", kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "", kitFrCanStrip: false,
    kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false, kitFrFirst: { title: "", text: "" }, kitJobId: "",
  };
}

const shellKeys = (office: Bag | undefined): Bag => Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));

function denied(title: string, text: string, link: string): Bag {
  return { shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link };
}

/** The page's bag. While the job is read it draws nothing; a job or a role that cannot open the page draws the permission panel. */
export function agreementBag(i: AgreementInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const back = t("Back to Pipeline");
  const { head } = i.data;
  const page = i.data.agreement;
  const no = (title: string, text: string): Bag => ({ ...base, ...denied(title, text, back) });
  if (i.role === "crew" || head === "denied" || page === "denied") return no(t("Permission needed"), t("Your role does not open this page."));
  if (head === "missing" || page === "missing") return no(t("Job not found"), t("This job does not exist, or it belongs to another company."));
  if (head === "unavailable" || page === "unavailable") return no(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."));
  if (head === "loading") return base;
  // The server leaves the customer amounts out of an Estimator's read of a job they did not sell (`amountsWithheld`, A15): the design's permission panel, with no figure. The General contractor reads the clocks with no amount, and the Owner or an Admin is never refused.
  if (typeof page !== "string" && page.amountsWithheld && i.role !== "general_contractor" && i.role !== "owner_admin") return no(t("Permission needed"), i.role === "estimator" ? t("Amounts show only on a job you sold. Ask the Owner or the seller.") : t("Customer amounts need the Owner’s permission."));
  return { ...base, ...loaded(i, head, page) };
}

function loaded(i: AgreementInput, head: Exclude<PageData["head"], string>, page: PageData["agreement"]): Bag {
  const { jobId, data } = i;
  const o = typeof data.overview === "string" ? null : data.overview;
  const levels = data.levels;
  const mayOpen = (k: string): boolean => (levels ? (levels[k] ?? "full") !== "none" : true);
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const retired = head.status === "retired";
  const today = i.now ? todayIn(i.now, i.timeZone ?? "America/Chicago") : null;
  const frame = frameValues({
    sample: head.sample === true, jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), o?.funding ? `Funding: ${o.funding}` : "", head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: o ? (retired ? "lost-dead" : o.step.id) : "", label: o ? (retired ? "Lost & Dead" : o.step.label) : "" },
    accountable: o?.step.accountable?.name ?? null, next: o?.step.due?.text ?? null, due: o?.step.due?.on ?? null, today,
    mayOpen, moreOpen: false, moreToggle: noop, menuKey: i.act.menuKey, moreItems: [],
  });
  const frameBag: Bag = {
    ...frame,
    kitFrCrumbTab: t("Agreement"),
    kitFrTabsList: JOB_TABS.filter(([k]) => mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: projectTabHref(k, jobId) }, "agreement", [])),
    ...(o ? {} : { kitFrTrack: [], kitFrStepName: "" }),
  };
  const common: Bag = { ...frameBag, shPageOk: true, kitFrFull: true, ...repinKeys(head.jobNumber, typeof page === "string" ? null : page.rulesPack.version, typeof page === "string" ? null : { zone: page.agreement?.timeZone ?? i.timeZone ?? page.company.timeZone, quoteNumber: page.eligibleVersions.at(-1)?.number ?? null, notSet: page.company.notSet }) };
  // The agreement page is still being read: the frame and nothing under it (unknown is not "no agreement").
  if (page === "loading" || typeof page === "string") return common;
  return { ...common, ...body(i, page, head) };
}

// ---------- the page ----------

function body(i: AgreementInput, page: AgreementPage, head: Exclude<PageData["head"], string>): Bag {
  const { act, ui, role } = i;
  const a = page.agreement;
  const st = stateOf(page);
  const on = isOn(st);
  const manage = page.can.manage;
  const gc = role === "general_contractor";
  const online = i.online !== false;
  const open = ui.sheet;
  const F = ui.f;
  const busy = ui.busy;
  const executed = st === "executed" || st === "cancelled";
  const signers = a?.signers ?? [];
  const nSigned = signers.filter((s) => s.signed).length;
  const nAck = signers.filter((s) => s.acknowledged).length;
  const allSigned = signers.length > 0 && nSigned === signers.length;
  const version = a?.version;
  const total = version?.total;
  const validUntil = version?.validUntil;
  const untilKnown = !!validUntil && validUntil.known;
  const who = (p: { name: string | null } | null | undefined) => p?.name ?? t("a former member");
  const spanish = spanishHeld(page);
  const contactOf = (pcid: string) => page.contacts.find((c) => c.projectContactId === pcid);

  // ---- the leading sentence
  const executedAt = a?.executed?.at ?? "";
  const find: [string, string] =
    st === "noversion" ? ["plain", t("No approved quote version yet: an agreement is prepared from an approved, issued or accepted version.")]
    : st === "none" ? ["warn", t("No agreement yet. Orders are held: no executed agreement.")]
    : st === "voided" ? ["warn", t("The agreement was voided. Orders are held: no executed agreement.")]
    : st === "approved" ? ["warn", tp("Approved: {1} of {2} signers have a recorded signed return. Orders are held: no executed agreement.", nSigned, signers.length)]
    : st === "cancelled" ? ["plain", t("Cancelled by the customer: orders are blocked for good.")]
    : a?.hold.status === "released" ? ["ok", tp("Executed {1}. The hold is released.", executedAt || t("time not recorded"))]
    : ["warn", tp("Executed {1}. Orders are held.", executedAt || t("time not recorded"))];
  const pay = page.payments;
  // A recorded zero is worded, so the page never prints $0.00 as a payments figure (T13 page rule, kept from the old screen's PaymentsLine).
  const zero = (v: string) => /^0+(\.0+)?$/.test(v);
  const payLine = !pay ? ""
    : pay.state === "cancelled" ? (zero(pay.collected) ? t("Payments: nothing collected. The agreement was cancelled.") : tp("Payments: {1} collected. The agreement was cancelled.", dollarText(pay.collected)))
    : zero(pay.collected) ? (zero(pay.outstanding) ? t("Payments: nothing collected yet, nothing outstanding") : tp("Payments: nothing collected yet, {1} outstanding", dollarText(pay.outstanding)))
    : zero(pay.outstanding) ? tp("Payments: {1} collected, nothing outstanding", dollarText(pay.collected))
    : tp("Payments: {1} collected, {2} outstanding", dollarText(pay.collected), dollarText(pay.outstanding));
  // A Spanish sale: the server holds the agreement and the notice as practice copies; the sentence names its reason.
  const esLine = spanish && !executed ? tp("This sale is in Spanish. {1} The agreement and the notice of cancellation can be prepared and previewed, never sent or executed, until then.", SPANISH_REFUSAL) : "";

  // ---- the sheets' fields
  const pgIn: Record<string, (e: { target?: { value?: string } } | string) => void> = {};
  const pgErr: Record<string, string> = {};
  const pgBadA: Record<string, string> = {};
  for (const k of ["rel0", "rel1", "name1", "paper", "ownHow", "ownDay", "storm", "ins", "came", "when", "who", "ch", "how", "by", "last", "why", "sent", "arrived", "note", "text", "file"]) {
    pgIn[k] = (e) => act.field(k, typeof e === "string" ? e : e?.target?.value ?? "");
    pgErr[k] = ui.err[k] ?? "";
    pgBadA[k] = ui.err[k] ? "true" : "false";
  }
  const opts = (key: string, list: readonly string[]) => list.map((label) => ({ label, pressed: F[key] === label ? "true" : "false", pick: () => act.field(key, label) }));
  const actName =
    ({ ovr: t("Releasing the hold"), can: t("Recording the cancellation"), fail: t("Marking the delivery failed"), earlier: t("Recording when it was sent"), revoke: t("Revoking the link"), p50: t("Preparing the agreement"), p51: t("Recording a signed return"), p52: t("Recording the acknowledgment"), p53: t("Recording e-records consent"), p54: t("Recording the oral notice"), p55: t("Executing the agreement"), void: t("Voiding the agreement"), co: t("Saving the company identity") } as Record<string, string>)[open] ?? "";
  const sig = signers.find((s) => s.projectContactId === ui.signer);

  // ---- Prepare the agreement
  const eligible = page.eligibleVersions.at(-1);
  const prepWhy: string[] = [
    ...(page.eligibleVersions.length === 0 ? [t("Approve a version on the Quote tab first.")] : []),
    ...(page.company.notSet.some((f) => f === "legalName" || f === "legalAddress") ? [t("Add the company’s legal name and address first.")] : []),
    ...(page.company.notSet.includes("companyPhone") ? [t("Add the company’s phone first: the notice of cancellation prints it.")] : []),
    ...(page.company.timeZoneMatches ? [] : [t("The company’s time zone is not the rules pack’s.")]),
    ...(page.contacts.length === 0 ? [t("No owner or signer contact on this job.")] : []),
  ];
  const rel0 = F.rel0 ?? "";
  const rel1 = F.rel1 ?? "";
  const s50 = {
    ver: eligible ? tp("Quote version {1}, state {2}", eligible.number, eligible.state) : t("none approved yet"),
    until: eligible ? tp("Price valid until: {1}", maybeDay(eligible.validUntil as { known: boolean; value?: string })) : "",
    name0: page.contacts[0]?.name ?? "",
    rel0: opts("rel0", Object.values(REL)), rel1: opts("rel1", Object.values(REL)),
    paper: opts("paper", Object.values(PAPER)), own: opts("ownHow", SOURCES),
    warn: [rel0, ...(String(F.name1 ?? "").trim() ? [rel1] : [])].some((r) => /not an owner/.test(r)),
    elec: F.paper === PAPER.rooftec_pdf,
    // Preview is a link in the generated page; its click is caught by the page (the preview is a post, with no write).
    preview: "#preview",
    label: busy ? t("Preparing…") : t("Prepare"),
    storm: opts("storm", ANSWERS), ins: opts("ins", ANSWERS),
  };

  // A60c: the job's rule set is unknown: its reason in words, no Prepare, and the legal clocks read unknown (nothing is guessed from South Dakota). Only a job with no agreement on file is held:
  // one already on file draws as it does (the server refuses its execution with 409 rule_set_unknown, said in the sheet like any refusal).
  const ruleHeld = !a ? ruleSetHeld(page) : null;
  const heldKeys: Bag = ruleHeld === null ? {} : {
    pgPrepOwner: false, pgPrepVoid: true, pgPrepVoidLine: ruleHeld,
    pgXClkOn: true, pgXClk: [{ k: t("Cancellation windows"), v: t("unknown"), btn: false, go: noop, aria: "" }], pgXClkNote: false,
  };

  // ---- the signers
  const sigRows = signers.map((s) => {
    const nm = first(s.name);
    const sigOf = a?.signatures.find((g) => g.projectContactId === s.projectContactId && g.counts && !g.acknowledgedAt);
    const copy = s.executedCopy;
    const lines: Array<[string, boolean]> = [
      s.delivered ? [t("Delivered: an agreement message confirmed sent"), true] : [t("Not delivered yet (a confirmed send comes before a signed return)"), false],
      s.signed ? [t("Signed: a returned signed paper is on record"), true] : s.simulatedOnly ? [t("Not signed: only a simulated signature"), false] : [t("Not signed yet"), false],
      s.acknowledged ? [t("Received two copies of the notice: acknowledged"), true] : [t("Notice acknowledgment not recorded"), false],
      ...(executed
        ? [copy
            ? s.executedCopyDelivered ? [t("Executed copy delivered"), true] as [string, boolean] : [tp("Executed copy not delivered ({1})", copy.status), false] as [string, boolean]
            : [t("Executed copy: not queued"), false] as [string, boolean]]
        : []),
    ];
    return {
      name: s.name, rel: REL[s.relationship] ?? s.relationship, lines: lines.map(([x, ok]) => ({ t: x, ok, no: !ok })),
      // The read holds no signed copy a Sales member attached and no one waiting for the Owner to record, so no copy line is drawn.
      copyOn: false, copyLine: "",
      retOn: manage && st === "approved" && !s.signed, retLabel: tp("Record {1}'s signed return", nm),
      ret: () => act.open("p51", { signer: s.projectContactId, f: { came: METHOD.pdf_returned! } }),
      ackOn: manage && (st === "approved" || st === "executed") && !!sigOf, ackLabel: tp("Record {1}'s acknowledgment of the notice", nm),
      ack: () => act.open("p52", { signer: s.projectContactId, ...(sigOf ? { sigId: sigOf.id } : {}) }),
      // The server's own flag (the Owner or an Admin, or Sales on a job they sold): the Owner records the return instead, so the attach button is for the others.
      attachOn: !manage && page.can.attach && st === "approved" && !s.signed, attachLabel: t("Attach a signed copy for the Owner"), attachAria: tp("Attach a signed copy of {1}’s agreement for the Owner", nm),
      attach: () => act.attach(s.projectContactId),
    };
  });

  // ---- consent: e-records consent and the contact's own channel consent, per signer and channel
  const consRows = signers.flatMap((s) => {
    const c = contactOf(s.projectContactId);
    return ([["Email", "email", t("Email")], ["Text", "sms", t("Text")]] as const).map(([, ch, label]) => {
      const rec = c?.eRecords[ch];
      const kind = ch === "email" ? "email" : "phone";
      const pts = (c?.points ?? []).filter((p) => p.kind === kind);
      const channel = pts.length === 0 ? t("no contact on file") : pts.some((p) => p.consent) ? t("yes") : t("none");
      return { who: s.name, ch: label, v: tp("E-records consent: {1} · Channel consent: {2}", rec ? rec : t("none"), channel) };
    });
  });

  // ---- execution
  const why = a && st === "approved" ? [...(a.executeCheck.ok ? [] : a.executeCheck.codes.map((c) => EXECUTE[c] ?? c)), ...(spanish ? [SPANISH_REFUSAL] : [])] : [];
  const oral = a?.oralNotice ?? null;

  // ---- the record
  const word: Record<St, [string, string]> = {
    noversion: [t("Not prepared"), "is-draft"], none: [t("Not prepared"), "is-draft"], approved: [t("Approved"), "is-sent"], executed: [t("Executed"), "is-sent"], cancelled: [t("Cancelled"), "is-failed"], voided: [t("Voided"), "is-failed"],
  };
  const recLine =
    st === "noversion" ? t("No approved quote version yet. The contract and the notice of cancellation are previews.")
    : st === "none" ? t("Not prepared yet. The contract and the notice of cancellation are previews until the agreement is prepared.")
    : st === "voided" ? tp("Voided by {1}, {2}: “{3}.” Prepare a new agreement to go on.", who(a?.voided), a?.voided?.at ?? t("time not recorded"), String(a?.voided?.reason ?? t("no reason recorded")).replace(/[.\s]+$/, ""))
    : tp("Agreement for quote version {1}: prepared and approved by {2}, {3}.", String(a!.versionNumber), who(a!.approved), a!.approved.at ?? t("time not recorded"));
  const storm = a?.stormAnswer ?? "";
  const ins = a?.insuranceAnswer ?? "";
  const answerWord = (x: string) => (x === "yes" ? t("yes") : x === "no" ? t("no") : t("unknown"));
  const swRows = a && st !== "voided" ? [{ k: t("Is this work to repair storm damage?"), v: answerWord(storm) }, { k: t("Is insurance paying for any of this work?"), v: answerWord(ins) }] : [];
  const recFacts = [
    ...(a && st !== "voided"
      ? [{ k: t("Quote version"), v: tp("Version {1}, status {2}", a.versionNumber, STATE_WORD[a.state] ?? a.state) }, { k: t("Price valid until"), v: maybeDay(validUntil as { known: boolean; value?: string }) },
         { k: t("Paper of record"), v: PAPER[a.paperOfRecord] ?? a.paperOfRecord }, { k: t("Ownership check"), v: a.ownerCheck ? tp("{1}, ownership checked on {2}", SOURCE[a.ownerCheck.source] ?? a.ownerCheck.source, dayText(a.ownerCheck.on)) : t("not recorded") },
         { k: t("Signers"), v: signers.map((s) => `${s.name} (${REL[s.relationship] ?? s.relationship})`).join(", ") }]
      : eligible ? [{ k: t("Quote version"), v: tp("Quote version {1}, state {2}", eligible.number, eligible.state) }, { k: t("Price valid until"), v: maybeDay(eligible.validUntil as { known: boolean; value?: string }) }] : [{ k: t("Quote version"), v: t("none approved yet") }]),
    ...swRows,
  ];
  const noticeRow = noticeRowSend({ page, a: a ?? null, gc, act, online }, i.data.deliveries);
  const docs = !a || st === "voided" ? [] : a.documents.map((d) => ({
    label: DOC[d.kind] ?? d.kind,
    // The stored contract and notice print the contract amount: a role the server sent no total (the General contractor) reads their names and fingerprints, and opens none of them.
    link: !!total, plain: !total, href: total ? d.url : "", aria: tp("{1}, fingerprint {2}", DOC_ARIA[d.kind] ?? d.kind, d.short ?? d.sha256.slice(0, 8)), meta: tp("Fingerprint {1}", d.short ?? d.sha256.slice(0, 8)),
    // Only the notice row sends, and only on its own, on an executed agreement; the contract's send is the agreement send on the tab.
    ...(d.kind === "notice" ? noticeRow : { sent: "", sendOn: false, send: noop, sendAria: "" }),
  }));
  if (a && st !== "voided" && a.notices.kinds.includes("storm_notice")) {
    docs.push({ label: t("Storm damage notice (two copies)"), link: false, plain: true, href: "", aria: "", meta: tp("Needed: storm answer {1}, insurance answer {2}", answerWord(storm), answerWord(ins)), sent: "", sendOn: false, send: noop, sendAria: "" });
  }
  const amts = !a || !total || st === "voided" ? [] : [{ k: t("Contract amount"), v: total.known ? dollarText(total.value) : t("unknown") }];
  const practice = a && a.gate.practice ? a.gate.reasons.map((r) => ({ t: PRACTICE[r.code] ?? r.code })) : [];
  const co = page.company;
  const rules = a?.rulesPack ?? null;
  const chip = (id: string, name: string, who: string, isSet = false, status = "Unset") => settingChip({ id, name, who, status }, isSet, () => act.go("/settings"));
  const counsel = t("counsel");
  const idRows = [
    { k: t("Legal name"), v: co.legalName }, { k: t("Legal address"), v: co.legalAddress }, { k: t("Phone"), v: co.companyPhone },
    { k: t("City contractor license"), v: co.cityLicenseNo }, { k: t("State excise license"), v: co.exciseLicenseNo },
  ];
  const company = i.data.company;
  // The executed job's cards (./executed.ts).
  const cx = {
    jobId: i.jobId, jobNumber: head.jobNumber, page, a: a ?? null, st, manage, gc, ui, act, busy, online,
    mayRetire: i.data.levels?.pipeline === "full", retired: head.status === "retired", jobZone: i.timeZone,
  };

  return {
    ...holdKeys(cx), ...cancelKeys(cx), ...deliveryKeys(cx, i.data.deliveries, i.shown ?? {}),
    pgTop: true, pgFind: find[1], pgFindCls: "pg-find is-" + find[0], pgPayOn: !!pay && !gc, pgPay: payLine,
    pgEsOn: spanish && !executed, pgEs: esLine,
    pgRefuseOn: !!ui.refuse, pgRefuse: ui.refuse, pgRefuseX: act.clearRefuse,
    pgGrid: true, pgGridCls: gc ? " is-gc" : "", pgAll: !gc,
    kitChips: {
      CLK6: mailGraceChip(a ?? null, act, (i.data.levels?.settings ?? "none") !== "none"),
      ERECORDS: chip("", t("E-records consent wording"), counsel), ORAL: chip("", t("Oral-notice script wording"), counsel),
      SIGNOFF: settingChip({ id: "", name: t("Counsel sign-off on the rules pack"), who: counsel, status: "Unset" }, !!rules && rules.counsel === "signed", () => act.notice(rules?.line ?? "")),
    },
    // Prepare the agreement: before an agreement exists, and after a void
    pg41Prep: !on && !gc, pgPrepVoid: st === "voided", pgPrepVoidLine: st === "voided" ? recLine : "",
    pgPrepOwner: !on && manage, pgPrepOff: prepWhy.length > 0, pgPrepX: open === "p50" ? "true" : "false", pgPrepGo: () => act.open("p50", { f: sheetDefaults("p50", page) }),
    pgPrepHas: prepWhy.length > 0, pgPrepWhy: prepWhy.map((x) => ({ t: x })),
    // The generated link goes to another job, so it is never drawn: the first reason above sends the person to the Quote tab.
    pgPrepQuote: false, pgPrepSales: !on && !manage && !gc,
    // Signers
    pg41On: on, pg41SigPill: tp("{1} of {2} signers signed", nSigned, signers.length), pg41SigPillCls: "kit-pill " + (allSigned ? "is-sent" : "is-draft"), pg41Sig: sigRows, pg41Lock: executed,
    // E-records consent
    pg41Cons: consRows, pg41ConsOn: manage && on, pg41ConsGo: () => act.open("p53", { f: sheetDefaults("p53", page) }),
    // Oral notice and execution
    pg41Oral: oral ? tp("Oral notice of the right to cancel: given by {1}, {2}.", who(oral), oral.at ?? t("time not recorded")) : t("Oral notice of the right to cancel: not recorded yet."),
    pg41OralOn: manage && (st === "approved" || st === "executed") && !oral, pg41OralGo: () => act.open("p54", { f: sheetDefaults("p54", page) }), pg41OralNote: st === "approved" && !oral,
    pg41UntilOn: on && untilKnown, pg41Until: untilKnown && version ? tp("Price valid until {1}, set on quote v{2} when it was approved.", dayText((validUntil as { value: string }).value), a!.versionNumber) : "",
    pg41Ban: st === "approved" && !untilKnown, pg41BanText: st === "approved" && !untilKnown ? EXECUTE.validity_unknown : "",
    pg41ExOn: manage && st === "approved", pg41ExOff: why.length > 0, pg41ExX: open === "p55" ? "true" : "false", pg41ExHas: why.length > 0, pg41ExWhy: why.map((x) => ({ t: x })),
    pg41ExGo: () => (why.length > 0 ? noop() : act.open("p55", { f: sheetDefaults("p55", page) })), pg41ExSales: !manage && st === "approved",
    pg41Done: executed, pg41DoneLine: a?.executed ? tp("Countersigned and executed by {1}, {2}.", who(a.executed), a.executed.at ?? t("time not recorded")) : "",
    // Company identity (under the main column)
    pgIdMain: !gc, pgCoEdit: manage, pgCo: idRows,
    pgCoGo: () => act.open("co", { f: companyFields(company, page) }),
    // The record
    pgRecPill: word[st][0], pgRecPillCls: "kit-pill " + word[st][1], pgRecLine: recLine, pgDocs: docs, pgRecLock: !!a && st !== "voided", pgRecFacts: recFacts, pgAmts: amts,
    pgRules: () => act.notice(rules?.line ?? ""), pgSwOn: swRows.length > 0 && (storm === "unknown" || ins === "unknown"), pgPracticeOn: practice.length > 0, pgPractice: practice,
    pgSignChip: !gc && !!rules, pgVoidOn: manage && st === "approved", pgVoidGo: () => act.open("void", { f: {} }),
    // The sheets
    pgF: F, pgIn, pgErr, pgBadA, pgMsg: ui.msg, pgOffLine: !online && actName ? tp("{1} needs a connection. Nothing was saved.", actName) : "", pgSaveOff: busy || !online,
    pgFileAsk: act.askFile, pgFileHint: ui.ask, pgFileName: ui.file ? `${ui.file.name} · ${ui.file.size}` : t("No file chosen"), pgFileIn: act.pickFile,
    pgS50: s50,
    pgS51: {
      who: sig?.name ?? "", came: opts("came", CAME),
      // The General contractor's read holds no contract fingerprint (the server strips it with the amount), and he opens no sheet; the line is then empty.
      fps: a?.hashes?.contract && a.hashes.notice ? tp("Binds to the contract {1} and the notice of cancellation {2}.", a.hashes.contract.slice(0, 8), a.hashes.notice.slice(0, 8)) : "",
      ackB: F.ack === "true", ackGo: () => act.field("ack", F.ack === "true" ? "false" : "true"), label: busy ? t("Recording…") : t("Record"),
    },
    pgS53: { who: opts("who", signers.map((s) => s.name)), ch: opts("ch", [t("Email"), t("Text")]), how: opts("how", [t("In writing"), t("By voice")]), label: busy ? t("Recording…") : t("Record") },
    pgS54: { by: opts("by", page.members.map((m) => m.name)), label: busy ? t("Recording…") : t("Record") },
    pgS55: {
      rows: a ? [
        { k: t("Quote version"), v: tp("Version number {1}", a.versionNumber) }, { k: t("Signed returns"), v: tp("{1} of {2} recorded", nSigned, signers.length) }, { k: t("Notice acknowledgments"), v: tp("{1} of {2} recorded", nAck, signers.length) },
        { k: t("Oral notice"), v: oral ? tp("Oral notice given by {1}, {2}", who(oral), oral.at ?? t("time not recorded")) : t("not recorded") }, { k: t("Price valid until"), v: maybeDay(validUntil as { known: boolean; value?: string }) },
      ] : [],
      routes: signers.map((s, k) => ({ name: s.name, id: "pg-f-route" + k, lid: "pg-55-r" + k, err: ui.err["route:" + s.projectContactId] ?? "", bad: ui.err["route:" + s.projectContactId] ? "true" : "false", opts: opts("route:" + s.projectContactId, ROUTES) })),
      label: busy ? t("Executing…") : t("Execute"),
    },
    pg41Save: { p50: act.save, p51: act.save, p52: act.save, p53: act.save, p54: act.save, p55: act.save },
    shp: { PG50: open === "p50", PG51: open === "p51", PG52: open === "p52", PG53: open === "p53", PG54: open === "p54", PG55: open === "p55", PG56: open === "ovr", PG57: open === "can" }, shCloseBtn: act.close, shScrim: act.close,
    ...voidSheet(i, busy, online),
    ...companySheet(i, busy, online, company, actName),
    ...heldKeys,
  };
}

// ---------- the sheets of the shell ----------

/**
 * The reason sheet (K6): the void's reason (1 to 500 characters), and the delivery log's three (what happened to a send that failed, when a send that was made earlier went out, why a link is
 * withdrawn). Nothing is sent until it is given, and the server's sentence for a refusal shows in the dialog.
 */
function voidSheet(i: AgreementInput, busy: boolean, online: boolean): Bag {
  const { ui, act } = i;
  const asks: Record<string, { title: string; label: string; confirm: string; hint: string; close: string; act: string }> = {
    void: { title: t("Void the agreement"), label: t("Why it is voided"), confirm: t("Void"), hint: t("The voided agreement stays on file. Prepare a new one to go on."), close: t("Close the void sheet"), act: t("Voiding the agreement") },
    fail: { title: t("Mark failed"), label: t("What happened"), confirm: t("Mark failed"), hint: "", close: t("Close mark failed"), act: t("Marking the delivery failed") },
    earlier: { title: t("When was it sent?"), label: t("When it was sent"), confirm: t("Record"), hint: t("In the agreement’s time zone, like Dec 9, 1:55 pm."), close: t("Close when it was sent"), act: t("Recording when it was sent") },
    revoke: { title: t("Withdraw the link"), label: t("Why the link is withdrawn"), confirm: t("Withdraw the link"), hint: t("The customer's link stops working at once and shows that it was withdrawn."), close: t("Close withdraw the link"), act: t("Revoking the link") },
  };
  const ask = asks[ui.sheet];
  if (!ask) return {};
  const text = ui.f.text ?? "";
  return {
    kitSheetK: true, kitSheetId: "K6", kitSheetTitle: ask.title, kitSheetW: "width:420px", kitCloseAria: ask.close,
    kitOn: { K6: true }, kitR: reasonView({ title: ask.title, label: ask.label, confirm: ask.confirm, hint: ask.hint }, { text }, () => noop), kitF: { text }, kitBad: { text: ui.err.text ? "true" : "false" }, kitErr: { list: "", text: ui.err.text ?? "" },
    kitIn: { text: (e: { target?: { value?: string } }) => act.field("text", (e?.target?.value ?? "").slice(0, 500)) }, kitMsg: ui.msg, kitStale: false,
    kitOffHold: busy || !online, kitOffLine: !online ? tp("{1} needs a connection. Nothing was saved.", ask.act) : "", kitRConfirm: act.save,
  };
}

/** The company identity sheet (P-60, the shell's own): the fields the server saves are the legal name and address and the two license numbers, and the display name. */
function companySheet(i: AgreementInput, busy: boolean, online: boolean, company: PageData["company"], actName: string): Bag {
  const { ui, act } = i;
  if (ui.sheet !== "co") return {};
  const F = ui.f;
  const rev = typeof company === "string" ? false : true;
  const kitIn: Record<string, (e: { target?: { value?: string } } | string) => void> = {};
  const kitBad: Record<string, string> = {};
  const kitErr: Record<string, string> = {};
  for (const k of ["dname", "legal", "laddr", "phone", "email", "lic1", "lic2"]) {
    kitIn[k] = (e) => act.field(k, typeof e === "string" ? e : e?.target?.value ?? "");
    kitBad[k] = ui.err[k] ? "true" : "false";
    kitErr[k] = ui.err[k] ?? "";
  }
  return {
    kitOn: { P60: true }, kitSheetS: true, kitSheetId: "P-60", kitSheetTitle: t("Company identity"), kitSheetW: "width:480px", kitCloseAria: t("Close the company identity"),
    kitCo: { label: busy ? t("Saving…") : t("Save") }, kitF: F, kitIn, kitBad, kitErr: { ...kitErr, dname: kitErr.dname || ui.msg }, kitCoSave: act.save, kitStale: false,
    kitOffHold: busy || !online || !rev, kitOffLine: !online ? tp("{1} needs a connection. Nothing was saved.", actName) : !rev ? t("The company record could not be read, so Save is held. Nothing was saved.") : "",
  };
}

/** The identity sheet's starting values: the company record's own (an unset value starts empty, never "not set"). */
function companyFields(company: PageData["company"], page: AgreementPage): Record<string, string> {
  const c = typeof company === "string" ? null : company;
  return { dname: c?.name ?? "", legal: c?.legal_name ?? "", laddr: c?.legal_address ?? "", lic1: c?.city_license_no ?? "", lic2: c?.excise_license_no ?? "", phone: page.company.companyPhone === "not set" ? "" : page.company.companyPhone, email: "" };
}

/**
 * What a sheet opens with: PG-50 starts on the first contact's own relationship, the Rooftec PDF as the paper, no ownership check recorded and Unknown for both
 * answers (nothing is inferred from the funding); PG-51 on a returned PDF; PG-53 on email, in writing; PG-55 on paper in person for every signer.
 */
export function sheetDefaults(sheet: Exclude<Sheet, "">, page: AgreementPage): NonNullable<OpenInit["f"]> {
  const first0 = page.contacts[0];
  if (sheet === "p50") return { rel0: first0 && first0.role !== "owner" ? REL.co_owner : REL.owner, paper: PAPER.rooftec_pdf!, ownHow: SOURCES[0]!, storm: ANSWERS[2]!, ins: ANSWERS[2]! };
  if (sheet === "p51") return { came: METHOD.pdf_returned! };
  if (sheet === "p53") return { ch: t("Email"), how: t("In writing") };
  if (sheet === "p55") return Object.fromEntries((page.agreement?.signers ?? []).map((s) => ["route:" + s.projectContactId, ROUTES[0]!]));
  return {};
}
