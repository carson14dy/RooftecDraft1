// The Production page's bag (A36a-1 screen, part 1): every value the generated page (app/ui/generated/_pages/Project-Production.tsx, PageBody and PageAfter, and the project frame it
// draws first) reads, from the job's own reads. Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic
// (app/ui/legacy/Project-Production.logic.ts), read and not imported. On A37's pattern (app/pages/project/closeout/bag.ts):
//   * What the server says is what shows. The readiness lines are the readiness read's own facts for the role; the pre-start line is printed as the read returns it (the amount only
//     when the read carries `detail`, else the word) and is never computed here. A fact the server did not send reads "unknown"; a read that was refused or failed reads "Not read".
//   * The sheets (PG-82, PG-78 with the kit's P-76 move, PG-80, PG-81, PG-87, PG-WD) open from controls drawn only for the roles the server lets write (fail closed). A control with no
//     route behind it (cancelling an entry) says it is not on this page yet (`act.notice`) and writes nothing.
//   * The change-order card is ./co-bag.ts's (A36b, PR 3) and the permit and site cards ./permit-bag.ts's. The signed form, apply, the impact tiles and the hidden condition stay quiet until A36b's PR 4. A flag whose literal would claim something false stays off.
//   * The design's sample text (the hole keys of ./repin-keys.ts) is never used: the page sets each of them.
import type { MemberRole } from "../../../lib/viewer";
import { dayText, frameValues, JOB_TABS, frameTab, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import { kitLive } from "../../../shell/kit-text";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord } from "../overview/data";
import { gcMayWrite, mayDoAction } from "../access";
// A relative import: the sign-off split is in this worktree's domain package, and the workspace link resolves to the main checkout.
import { SIGNOFF_WARNING_CODES } from "../../../../packages/domain/src/readiness";
import { applySheets, impactTiles } from "./co-apply";
import { changeOrders, money, signed } from "./co-bag";
import type { DecisionView, EntryView, FactView, PageData, ProposalView, ReadinessBody, WorkOrderView } from "./data";
import { hiddenCondition } from "./hc-bag";
import { currentHidden } from "./hc-data";
import { permitSite } from "./permit-bag";
import { repinKeys } from "./repin-keys";
import { type Actions, NO_UI, type UiState } from "./ui";
import { t, tp } from "./words";

const noop = () => {};
export { NO_ACTIONS, NO_UI } from "./ui";
export type { Actions } from "./ui";

export interface ProductionInput {
  jobId: string;
  role: MemberRole;
  timeZone?: string;
  data: PageData;
  /** The moment to read the clock at; null before the page has mounted (so the first render holds no clock text). */
  now: Date | null;
  online: boolean;
  act: Actions;
  /** The open sheet and what was typed in it; none when absent. */
  ui?: UiState;
  /** The signed-in person (the viewer): a decision is typed under this name, and a General contractor's own crew record is the one linked to this login. */
  me?: { userId: string; name: string } | null;
  /** The shell's own values (sh* keys). */
  office?: Bag;
  /** The viewer's words, for text the page writes into a field (a prefill): English as written turned into his language. Absent in English. */
  tr?: (english: string) => string;
}

// ---------- the quiet bag: every key of the page with its quiet value ----------

const QUIET_TEXT = ["pgAgrHref", "pgApChg", "pgApH", "pgApLabel", "pgApNew", "pgApOld", "pgApUntil", "pgApVer", "pgAssignLabel", "pgCaAllWhy", "pgCaCredit", "pgCaNone", "pgCoAmends", "pgCoContract", "pgCoErrLines", "pgCoH", "pgCoLabel", "pgCoLive", "pgCoPhotos", "pgCoPrepNote", "pgCoX", "pgCrewDocs", "pgCrewEnded", "pgCrewLine", "pgDecCls", "pgDecHint", "pgDecLabel", "pgDecText", "pgDecWhat", "pgDoneLine", "pgEntCrew", "pgEntH", "pgEntLabel", "pgEntWhat", "pgFileName", "pgFind", "pgFindCls", "pgFirstText", "pgHcLabel", "pgHcStarted", "pgHcText", "pgHold", "pgLookAsOf", "pgLookMisText", "pgLookOffLine", "pgLookUseLabel", "pgMsg", "pgNotCls", "pgNotCount", "pgOffLine", "pgP", "pgPermitLabel", "pgPermitRead", "pgPermitX", "pgPfileName", "pgPhotoName", "pgPmAuthHint", "pgPmH", "pgPrErr", "pgPrH", "pgPrLabel", "pgRefuse", "pgSgH", "pgSgLabel", "pgSignAgainst", "pgSignLabel", "pgSignNoneText", "pgSignWhy", "pgSignX", "pgSiteBy", "pgSiteFor", "pgSiteNoneText", "pgSiteText", "pgSkelCls", "pgWdBack", "pgWdH", "pgWdHref", "pgWdLabel", "pgWdNote", "pgWdProp", "pgWoBanner", "pgWoBased", "pgWoDates", "pgWoHead", "pgWoLabel", "pgWoNext", "pgWoNotes", "pgWoX", "shPermHref", "shPermLink", "shPermText", "shPermTitle"];
const QUIET_FLAGS = ["pgAgrLink", "pgApBlocked", "pgApOff", "pgAsOf", "pgCaAllOff", "pgCaReady", "pgCaUnavail", "pgCoAmt", "pgCoGc", "pgCoHasPhotos", "pgCoLiveOn", "pgCoMore", "pgCoPrep", "pgCountOn", "pgCrewAssign", "pgCrewCard", "pgCrewEnd", "pgCrewEndedOn", "pgCrewOff", "pgCrewOn", "pgDecRec", "pgEntAdd", "pgEntAdd2", "pgEntConfirm", "pgFeeOn", "pgFileHint", "pgFirst", "pgFull", "pgGcAnswer", "pgHcAdd", "pgHcChip", "pgHcElse", "pgHcHasStarted", "pgHcOn", "pgHcOther", "pgHcStart", "pgHistNone", "pgInspHasOld", "pgLoading", "pgLookHasChg", "pgLookMis", "pgLookNone", "pgLookOff", "pgLookOn", "pgLookRes", "pgLookSame", "pgLookUnavail", "pgNoWo", "pgPermitCard", "pgPermitHasFiles", "pgPermitNone", "pgPermitReadOn", "pgPermitRec", "pgPhotoNeed", "pgQuick", "pgRail", "pgReady", "pgRefuseOn", "pgReqGcNote", "pgReqNo", "pgReqUnk", "pgReqYes", "pgSaveOff", "pgSearchOn", "pgSignBtn", "pgSignNone", "pgSignOff", "pgSignStale", "pgSiteDone", "pgSiteNone", "pgSiteRec", "pgTilesNone", "pgTilesOn", "pgUnavail", "pgWdAsk", "pgWdDrop", "pgWdDropOff", "pgWdHasBack", "pgWdHasNote", "pgWdHasProp", "pgWdNone", "pgWdOn", "pgWdOwner", "pgWoHasNotes", "pgWoHasOld", "pgWoPub", "shPageDenied", "shPageOk"];
const QUIET_LISTS = ["pgApBlocks", "pgApImpact", "pgApSched", "pgCaRows", "pgCoCards", "pgCoKinds", "pgCoLines", "pgCoMids", "pgCrews", "pgEnts", "pgHcWhats", "pgHcWheres", "pgHist", "pgHows", "pgInspOld", "pgInspRes", "pgKinds", "pgLin", "pgLines", "pgLookChg", "pgLookRows", "pgPermitFiles", "pgPermits", "pgPrLines", "pgReqs", "pgSignFacts", "pgStatOpts", "pgStates", "pgStats", "pgTiles", "pgWdDays", "pgWoOld", "pgWoScope"];
const QUIET_CALLS = ["pgAccGo", "pgAddGo", "pgApSave", "pgAssignGo", "pgAssignSave", "pgCaAll", "pgCaGo", "pgCoAdd", "pgCoMeasure", "pgCoPrepGo", "pgCoSave", "pgDecGo", "pgDecSave", "pgDecl", "pgEndGo", "pgEntSave", "pgFileAsk", "pgFileIn", "pgHcAddGo", "pgHcGo", "pgHcSave", "pgLookGo", "pgLookUse", "pgPermitGo", "pgPermitSave", "pgPfileIn", "pgPhotoIn", "pgPrSave", "pgRefuseX", "pgRetry", "pgSearchGo", "pgSgSave", "pgSignGo", "pgSignReload", "pgSignSave", "pgSiteGo", "pgStaleReload", "pgWdAskGo", "pgWdDropGo", "pgWdSave", "pgWoGo", "pgWoSave", "shCloseBtn", "shScrim"];
const QUIET_OBJECTS = ["pgBadA", "pgErr", "pgF", "pgIn", "pgLook", "shp"];


function quiet(): Bag {
  const out: Record<string, unknown> = { ...repinKeys(), kitChips: {}, kitFrFull: false, kitStale: false, kitStaleKeep: noop, pgTrue: true };
  for (const k of QUIET_TEXT) out[k] = "";
  for (const k of QUIET_FLAGS) out[k] = false;
  for (const k of QUIET_LISTS) out[k] = [];
  for (const k of QUIET_CALLS) out[k] = noop;
  for (const k of QUIET_OBJECTS) out[k] = {};
  return {
    ...out,
    shPageOk: false, shPageDenied: false, shMenuKey: noop,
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

/** "250000" (cents as the readiness read sends them, text) as "$2,500.00". Text in, text out: no float, nothing added up. */
export function centsText(s: string): string {
  const m = /^(-?)(\d+)$/.exec(s);
  if (!m) return t("unknown");
  const digits = m[2]!.padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${m[1] ? "-" : ""}$${whole}.${digits.slice(-2)}`;
}

// ---------- the readiness lines ----------

const LINE_NAME: Record<string, () => string> = {
  agreement: () => t("Agreement"),
  pre_start_payment: () => t("Pre-start payment"),
  materials: () => t("Materials"),
  permits_holds: () => t("Permits and holds"),
  crew: () => t("Crew"),
  crew_documents: () => t("Crew documents"),
  schedule: () => t("Schedule"),
  site_weather_safety: () => t("Site, weather and safety"),
};
const LINE_ORDER = ["agreement", "pre_start_payment", "materials", "permits_holds", "crew", "crew_documents", "schedule", "site_weather_safety"];

/** What a line says when it is ready (the code is "ok"). */
const READY_SAY: Record<string, () => string> = {
  agreement: () => t("executed, signed copy on record"),
  materials: () => t("every material order is delivered in full"),
  permits_holds: () => t("no hold, and the permit is ready or not needed"),
  crew: () => t("the assigned crew accepted the work order"),
  crew_documents: () => t("the crew's documents are on file"),
  schedule: () => t("install date confirmed, with how it was confirmed"),
  site_weather_safety: () => t("weather OK, site OK"),
};

/** What a line says for each code the readiness read can send (packages/domain readiness.ts). A code the page does not know shows the server's own next action. */
const CODE_SAY: Record<string, () => string> = {
  agreement_missing: () => t("no agreement yet"),
  agreement_not_executed: () => t("the agreement is not executed yet"),
  agreement_cancelled: () => t("the agreement is cancelled"),
  signature_evidence_missing: () => t("the signed copy is not recorded as evidence"),
  payment_unknown: () => t("unknown: the installment amounts are not set"),
  material_order_missing: () => t("no material order yet"),
  materials_outstanding: () => t("materials are still outstanding"),
  substitution_pending: () => t("a material substitution waits for an answer"),
  materials_quantity_unknown: () => t("a material quantity is unknown"),
  order_hold: () => t("an order hold is still running"),
  permit_missing: () => t("no permit record yet"),
  permit_unknown: () => t("permit required: unknown. Unknown is not the same as no permit"),
  permit_not_pulled: () => t("the permit is not pulled yet"),
  crew_not_assigned: () => t("no crew is assigned"),
  work_order_missing: () => t("no work order published"),
  work_order_not_accepted: () => t("the work order is not accepted yet"),
  work_order_declined: () => t("the crew declined the work order"),
  crew_documents_other_member: () => t("the documents on file are not the assigned crew's"),
  crew_document_unknown: () => t("the insurance certificate or its expiry is unknown"),
  crew_document_expired: () => t("the insurance certificate ends before the install does"),
  crew_1099_flag_unknown: () => t("the 1099 flag is not set"),
  w9_missing: () => t("the W-9 is missing"),
  schedule_missing: () => t("no install entry yet"),
  schedule_cancelled: () => t("the install entry is cancelled"),
  schedule_tentative: () => t("the install date is tentative"),
  schedule_confirmation_missing: () => t("how the date was confirmed is not recorded"),
  site_review_missing: () => t("no site review on this install date"),
  site_not_ok: () => t("the site review found a problem"),
};

/**
 * One line's sentence, from the readiness read for the role. The pre-start line is the read's own: the amounts only when the read carries `detail` (the Owner, Admins and a member
 * with a stored Payments read), the word for everyone else. Nothing is computed from another source.
 */
export function factText(f: FactView): string {
  if (f.line === "pre_start_payment") {
    if (f.status === "unknown") return `${CODE_SAY.payment_unknown!()}${f.constantId ? ` (${f.constantId})` : ""}`;
    if (f.detail) {
      return f.status === "ready" ? tp("deposit paid · {1} of {2}", centsText(f.detail.paidCents), centsText(f.detail.requiredCents)) : tp("deposit not paid yet · {1} of {2}", centsText(f.detail.paidCents), centsText(f.detail.requiredCents));
    }
    return f.status === "ready" ? t("Paid") : t("Not paid");
  }
  const say = f.code === "ok" ? READY_SAY[f.line]?.() : CODE_SAY[f.code]?.();
  const text = say ?? f.nextAction?.action ?? t("unknown");
  return f.constantId ? `${text} (${f.constantId})` : text;
}

const STATUS_WORD: Record<string, () => string> = { ready: () => t("Ready"), not_ready: () => t("Not ready"), unknown: () => t("Unknown") };
const STATUS_PILL: Record<string, string> = { ready: "kit-pill is-sent", not_ready: "kit-pill is-failed", unknown: "kit-pill is-draft pg-pu" };

const REASON_WORD: Record<string, () => string> = { weather: () => t("the weather"), crew: () => t("the crew"), materials: () => t("the materials"), customer: () => t("the customer") };
const ENTRY_STATUS: Record<string, () => string> = { tentative: () => t("Tentative"), confirmed: () => t("Confirmed"), cancelled: () => t("Cancelled") };

type Head = Exclude<PageData["head"], string>;
const jobNo = (head: Head): string => head.jobNumber;

/** A card's state when its read is not back, cannot be shown, or was not asked for the role (a refused read is "Not read", never an error page). */
function stateWord(l: "loading" | "unavailable" | "denied" | "missing", what: string): string {
  return l === "loading" ? tp("Still loading {1}…", what) : l === "unavailable" ? tp("Cannot be shown right now: {1}.", what) : tp("Not read for your role: {1}.", what);
}

/** The page's bag. While the job is read it draws nothing (the page says it is loading); a job that cannot be opened draws the permission panel. */
export function productionBag(i: ProductionInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head } = i.data;
  const back = t("Back to Pipeline");
  if (head === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this page."), back) };
  if (head === "missing") return { ...base, ...denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), back) };
  if (head === "unavailable") return { ...base, ...denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), back) };
  if (head === "loading") return base;
  return { ...base, ...loaded(i, head) };
}

function loaded(i: ProductionInput, head: Head): Bag {
  const { jobId, act, role, data } = i;
  const zone = i.timeZone ?? "America/Chicago";
  const o = typeof data.overview === "string" ? null : data.overview;
  const levels = data.levels;
  const mayOpen = (k: string): boolean => (levels ? (levels[k] ?? "full") !== "none" : k !== "payments");
  const tabHref = (k: string) => projectTabHref(k, jobId);
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const retired = head.status === "retired";
  const today = i.now ? todayIn(i.now, zone) : null;
  const frame = frameValues({
    sample: head.sample === true, jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), o?.funding ? `Funding: ${o.funding}` : "", head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: o ? (retired ? "lost-dead" : o.step.id) : "", label: o ? (retired ? "Lost & Dead" : o.step.label) : "" },
    accountable: o?.step.accountable?.name ?? null, next: o?.step.due?.text ?? null, due: o?.step.due?.on ?? null, today,
    mayOpen, moreOpen: false, moreToggle: noop, menuKey: act.menuKey, moreItems: [],
  });
  const frameBag: Bag = {
    ...frame,
    kitFrCrumbTab: t("Production"),
    kitFrTabsList: JOB_TABS.filter(([k]) => mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: tabHref(k) }, "production", [])),
    // The track's Install step leads here (the shared frame words its address by the step's tab, which is this one).
    ...(o ? {} : { kitFrTrack: [], kitFrStepName: "" }),
    // Part 1 has no sheet: the frame draws no buttons of its own.
    kitFrActs: [], kitFrHasActs: false,
  };
  const dayOf = (iso: string): string => dayText(todayIn(new Date(iso), zone));
  const online = i.online;
  const owner = role === "owner_admin";
  const gc = role === "general_contractor";
  const pm = role === "project_manager";
  const sales = role === "estimator";
  const ui = i.ui ?? NO_UI;
  // Gates 3 (2026-12-16: nothing for the Owner is blocked): the Owner signs off with lines still open when every open line is one the server warns about (it asks for an Acknowledge on each,
  // and the sign-off keeps what was not ready). The sample job keeps the design's disabled button (the pixel gate compares it with the pinned design).
  const signable = (rd: { allowed: ReadinessBody["allowed"] }): boolean => rd.allowed.ok || (owner && rd.allowed.blockers.length > 0 && rd.allowed.blockers.every((b) => b.status === "not_ready" && SIGNOFF_WARNING_CODES.includes(b.code)));
  const me = i.me ?? null;
  const F = ui.f;
  // The General contractor writes by the server's count rule (gcMayWriteJob): any job with one General contractor in the company, only his assigned jobs with two or more; the Owner and Admins always.
  const writes = owner || (gc && gcMayWrite(data));
  // Schedule entries and work orders are the server's schedule.manage, which is the Production area's Full (or the one Full action held alone). The Owner is always Full; for the General contractor the
  // stored access answers, and an access answer that was not read, or has no Production, shows no control (fail closed). crew.assign, readiness.sign and workorder.decide are role defaults no area exposes: they follow the role.
  const schedules = owner || (gc && gcMayWrite(data) && mayDoAction(data.access ?? undefined, "production", "schedule.manage"));
  const notice = (text: string) => () => act.notice(text);
  const jn = jobNo(head);
  const asOf = (() => {
    if (!data.readAt) return "";
    const s = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(data.readAt).replace(" AM", " am").replace(" PM", " pm");
    return tp("Offline: shown as of {1}", s);
  })();

  const sched = data.schedule;
  const entries = typeof sched === "string" ? [] : sched.entries;
  const installHead = entries.find((e) => e.isHead && e.kind === "install") ?? null;
  const crewName = installHead?.crewMemberName ?? null;
  const crewWord = crewName ?? t("the crew member");
  const rdy = typeof data.readiness === "string" ? null : data.readiness;
  const currentContract = rdy?.current.contractVersionId ?? null;

  // ---- the readiness card
  const readiness: Bag = (() => {
    const rd = data.readiness;
    if (rd === "loading") return { pgLoading: true, pgSkelCls: "pg-lines pg-skel is-noact", pgFind: t("Readiness is loading."), pgFindCls: "pg-find" };
    if (rd === "unavailable") return { pgUnavail: true, pgRetry: act.retry, pgFind: t("Readiness cannot be shown right now."), pgFindCls: "pg-find" };
    if (typeof rd === "string") return { pgFirst: true, pgFirstText: t("Readiness is not read for your role."), pgFind: t("Readiness was not read."), pgFindCls: "pg-find" };
    const facts = LINE_ORDER.map((l) => rd.facts.find((f) => f.line === l)).filter((f): f is FactView => !!f);
    const changedBy = new Map(rd.changedSinceSignoff.map((c) => [c.line, c]));
    const notReady = facts.filter((f) => f.status !== "ready");
    const k = rd.allowed.ok ? 0 : rd.allowed.blockers.length;
    const total = facts.length;
    const latest = rd.signoffs[0] ?? null;
    const changed = rd.changedSinceSignoff.length > 0;
    // The sign-off is the server's readiness.sign: the Owner, an Admin, the Project manager, the General contractor on a job assigned to him, and a Sales person who holds the readiness grant (/api/me).
    const signer = owner || pm || (gc && data.assignedToMe === true) || (sales && data.readinessGrant === true);
    const needsSign = !latest || changed;
    const link = (key: string, label: string) => (mayOpen(key) ? { hasLink: true, href: tabHref(key), linkLabel: label } : { hasLink: false, href: "", linkLabel: "" });
    const lines = facts.map((f, n) => {
      const ch = changedBy.get(f.line);
      const say = factText(f);
      return {
        n: n + 1, name: LINE_NAME[f.line]?.() ?? f.line, cls: STATUS_PILL[f.status] ?? STATUS_PILL.unknown, word: STATUS_WORD[f.status]?.() ?? t("Unknown"), fact: say, chip: false,
        changed: ch ? (ch.changedByName ? tp("Changed since sign-off by {1}: {2}.", ch.changedByName, say) : tp("Changed since sign-off: {1}.", say)) : "",
        meta: f.source ? tp("Recorded on {1}", dayOf(f.source.at)) : t("No record yet"),
        ...(f.line === "agreement" ? link("agreement", t("Open Agreement")) : f.line === "pre_start_payment" && !gc ? link("payments", t("Open Payments")) : f.line === "materials" ? link("materials", t("Open Materials")) : { hasLink: false, href: "", linkLabel: "" }),
        hasBtn: false, btnLabel: "", go: noop, popup: "dialog",
      };
    });
    const first = changed ? facts.find((f) => changedBy.has(f.line)) : undefined;
    const find: [string, string] = latest && !changed ? ["ok", tp("Ready to start. Signed by {1}, {2}.", latest.name ?? t("unknown"), dayOf(latest.signedAt))]
      : changed ? ["warn", tp("Changed since sign-off: {1}.", first ? factText(first) : t("a line moved"))]
      : notReady.length ? ["warn", tp("Not ready to start: {1} of {2} lines.", notReady.length, total)]
      : ["plain", tp("All {1} lines are Ready. The sign-off is next.", total)];
    const why = !online ? t("Signing off needs a connection.") : k ? (k === 1 ? t("1 line is not ready.") : tp("{1} lines are not ready.", k)) : "";
    return {
      pgReady: true, pgCountOn: true, pgLines: lines, pgFind: find[1], pgFindCls: "pg-find is-" + find[0],
      pgNotCount: notReady.length ? tp("{1} of {2} not ready", notReady.length, total) : tp("All {1} lines are Ready", total), pgNotCls: notReady.length ? "kit-pill is-failed" : "kit-pill is-sent",
      pgSignBtn: signer && needsSign, pgSignOff: !signable(rd) || !online, pgSignWhy: why, pgSignGo: () => { if (signable(rd)) act.open("sign", { sha: rd.factsSha256 }); }, pgSignX: "false",
      pgSignFacts: lines.map((l) => ({ t: `${l.n} ${l.name}: ${l.fact}` })), pgSignStale: ui.sheet === "sign" && ui.sha !== rd.factsSha256, pgSignReload: () => act.open("sign", { sha: rd.factsSha256 }),
      pgSignNone: !signer && needsSign, pgSignNoneText: t("The Owner, an Admin, the Project manager or the General contractor assigned to this job signs off readiness."),
      pgDoneLine: latest && !changed ? t("Signed off. A change to any line asks for a new sign-off.") : "",
      pgHist: rd.signoffs.map((s) => ({ t: s.workOrderNumber === null ? tp("Signed by {1}, {2} · contract v{3} · no work order", s.name ?? t("unknown"), dayOf(s.signedAt), s.contractVersionNumber) : tp("Signed by {1}, {2} · contract v{3} · work order v{4}", s.name ?? t("unknown"), dayOf(s.signedAt), s.contractVersionNumber, s.workOrderNumber) })), pgHistNone: rd.signoffs.length === 0,
    };
  })();

  // ---- the schedule card: the chain newest first, the heads first
  const stateRow = (text: string) => ({ cls: "pg-ent", kind: t("Schedule"), tag: "", tagCls: "", when: text, crew: "", hasNote: false, note: "", acts: false, canConfirm: false, deliv: false, delivHref: "", canMove: false, confirm: noop, move: noop, cancel: noop });
  const whenText = (e: EntryView): string => (e.startsOn === e.endsOn ? dayText(e.startsOn) : tp("{1} to {2}", dayText(e.startsOn), dayText(e.endsOn)));
  const ents = typeof sched === "string" ? [stateRow(stateWord(sched, t("the schedule")))] : (() => {
    const order = [...entries].sort((a, b) => Number(b.isHead) - Number(a.isHead) || (a.isHead && b.isHead ? (a.kind === "install" ? -1 : 1) : 0));
    return order.map((e) => {
      const kind = e.kind === "install" ? t("Install") : t("Delivery");
      const mine = schedules && e.isHead && e.status !== "cancelled";
      const moved = e.rescheduleReason ? tp("Moved because of {1}", REASON_WORD[e.rescheduleReason]?.() ?? e.rescheduleReason) : "";
      const by = e.createdByName ? `${e.createdByName}, ${dayOf(e.createdAt)}` : dayOf(e.createdAt);
      const note = [e.status === "cancelled" ? tp("Entry cancelled by {1}", by) : e.status === "confirmed" ? tp("Entry confirmed by {1}", by) : "", e.confirmationNote ? `“${e.confirmationNote}”` : "", moved].filter(Boolean).join(" · ");
      return {
        cls: "pg-ent is-" + e.status + (e.isHead ? "" : " is-old"), kind,
        tag: e.isHead ? (ENTRY_STATUS[e.status]?.() ?? e.status) : t("Earlier version"), tagCls: e.isHead ? (e.status === "confirmed" ? "kit-pill is-sent" : e.status === "cancelled" ? "kit-pill is-failed" : "kit-pill is-draft") : "kit-pill is-draft",
        when: whenText(e),
        crew: e.kind === "install" ? (e.crewMemberId ? tp("Install crew: {1}", e.crewMemberName ?? t("unknown")) : t("Install crew: not assigned")) : "",
        hasNote: note !== "", note,
        // The head of a kind, for a person who writes: the install is confirmed or moved on its sheets, the delivery's date is Materials'; cancelling has no route behind it here yet.
        acts: mine, canConfirm: mine && e.kind === "install" && e.status === "tentative", deliv: mine && e.kind === "delivery" && e.status === "tentative", delivHref: tabHref("materials"), canMove: mine && e.kind === "install",
        confirm: () => act.open("ent", { mode: "confirm", entId: e.id, f: {} }), move: () => act.open("move", { entId: e.id, f: {} }), cancel: notice(t("Cancelling an entry is not on this page yet. Nothing was cancelled.")),
      };
    });
  })();

  // ---- the work order card
  const wos = data.workOrders;
  const woList: WorkOrderView[] = typeof wos === "string" ? [] : wos.workOrders;
  const headWo = typeof wos === "string" ? null : (woList.find((w) => w.id === wos.headId) ?? woList.find((w) => w.isHead) ?? null);
  const decisionWord = (w: WorkOrderView): { st: "none" | "accepted" | "declined"; text: string; d: DecisionView | null } => {
    const mine = installHead?.crewMemberId ? w.decisions.filter((d) => d.crewMemberId === installHead.crewMemberId) : w.decisions;
    const d = mine[mine.length - 1] ?? null;
    if (!d) return { st: "none", text: tp("{1} has not answered work order v{2} yet.", crewWord, w.number), d };
    const who = d.crewMemberName ?? t("A crew member");
    const behalf = d.onBehalf ? ` ${tp("Recorded for them by {1}.", d.createdByName ?? t("unknown"))}` : "";
    if (d.decision === "accepted") return { st: "accepted", text: tp("{1} accepted work order v{2} on {3}.", who, w.number, dayOf(d.createdAt)) + behalf, d };
    const reason = d.reasonHidden ? t("reason not shown to your role") : d.reason ? `“${d.reason}”` : "";
    return { st: "declined", text: tp("{1} declined work order v{2} on {3}", who, w.number, dayOf(d.createdAt)) + (reason ? `: ${reason}` : "") + "." + behalf, d };
  };
  const stale = !!headWo && !!currentContract && headWo.contractVersionId !== currentContract;
  const workOrder: Bag = (() => {
    const nextNo = headWo ? headWo.number + 1 : 1;
    const common = { pgWoPublishLine: tp("Publishing makes work order v{1} and asks {2} to answer again. Earlier versions stay as they were.", nextNo, crewWord), pgVersionNote: tp("Published versions never change. A change is a new version, and {1} answers again.", crewWord) };
    if (typeof wos === "string") return { ...common, pgWoHead: stateWord(wos, t("the work order")), pgDecCls: "pg-dec is-none" };
    if (!headWo) return { ...common, pgWoHead: t("No work order published yet."), pgDecCls: "pg-dec is-none", pgWoPub: schedules, pgWoGo: () => act.open("wo", { f: {} }) };
    const dec = decisionWord(headWo);
    // A decision is one per crew member per version (the server answers already_decided), for the install's crew member: the Owner or an Admin records it for them; the General contractor answers
    // only as the crew record linked to his login, which only the Owner can link. Until then the page says so and offers no control.
    const crewId = installHead?.crewMemberId ?? null;
    const decided = !!crewId && headWo.decisions.some((d) => d.crewMemberId === crewId);
    const answerable = !!crewId && !decided && !stale;
    const myCrew = gc && me && data.crewRecords ? (data.crewRecords.find((r) => r.userId === me.userId) ?? null) : null;
    const ownerRecords = owner && answerable;
    const gcAnswers = gc && gcMayWrite(data) && answerable && !!myCrew && myCrew.id === crewId;
    const gcWhy = gc && gcMayWrite(data) && answerable && !myCrew ? (data.crewRecords ? t("Your login is not linked to a crew record, so you cannot answer here. The Owner links it.") : t("Your crew record was not read, so you cannot answer here.")) : "";
    const sections = headWo.content.sections.map((s) => ({ t: [s.name, s.system, /^\d+(\.\d+)?$/.test(s.squares) ? tp("Area: {1} squares", s.squares) : s.squares].filter(Boolean).join(" · ") }));
    const mats = headWo.content.materials.map((m) => ({ t: [m.line, `${m.quantity} ${m.unit}`].join(" · ") }));
    const d = headWo.content.dates;
    const old = woList.filter((w) => w.id !== headWo.id);
    return {
      ...common,
      pgWoHead: tp("Work order v{1} · made from contract v{2} · published {3} by {4}", headWo.number, headWo.content.contractVersionNumber, dayOf(headWo.createdAt), headWo.createdByName ?? t("unknown")),
      pgWoBanner: stale ? t("The contract changed since this work order was published. Publish a new work order.") : "",
      pgDecCls: "pg-dec is-" + dec.st, pgDecText: [dec.text, gcWhy].filter(Boolean).join(" "),
      pgDecRec: ownerRecords, pgDecGo: () => act.open("dec", { f: {} }), pgGcAnswer: gcAnswers, pgAccGo: () => act.open("dec", { f: { state: "accepted" } }), pgDecl: () => act.open("dec", { f: { state: "rejected" } }),
      pgWoScope: [...sections, ...mats],
      pgWoDates: d.startsOn || d.endsOn ? tp("Work dates: {1} to {2}", d.startsOn ? dayText(d.startsOn) : t("unknown"), d.endsOn ? dayText(d.endsOn) : t("unknown")) : t("Work dates: unknown"),
      pgWoHasNotes: headWo.content.notes.length > 0, pgWoNotes: headWo.content.notes.join(" · "),
      pgWoPub: schedules, pgWoGo: () => act.open("wo", { f: {} }),
      pgWoHasOld: old.length > 0,
      pgWoOld: old.map((w) => {
        const x = decisionWord(w);
        const tail = x.st === "none" ? t("no answer yet") : x.st === "accepted" ? tp("accepted by {1}", x.d?.crewMemberName ?? t("the crew member")) : tp("declined by {1}", x.d?.crewMemberName ?? t("the crew member"));
        return { t: tp("v{1} · made from contract v{2} · published {3} · {4}", w.number, w.content.contractVersionNumber, dayOf(w.createdAt), tail) };
      }),
    };
  })();

  // ---- the crew card
  const crewRead = data.crew;
  const assigned = typeof crewRead === "string" ? null : crewRead.assigned;
  const docsLine = rdy?.facts.find((f) => f.line === "crew_documents");
  const available = typeof crewRead === "string" ? [] : crewRead.available;
  // crew.assign: the Owner or an Admin, the Project manager, and the General contractor on a job the count rule lets him write.
  const crewer = writes || pm;
  const crewLoading = crewRead === "loading" || sched === "loading";
  const crewOn = !!crewName || (!!assigned && assigned.length > 0);
  const crewState: Bag = (() => {
    if (crewOn) {
      const phones = assigned && assigned.length ? tp("Phone access: {1}", assigned.map((a) => a.name).join(", ")) : "";
      // One phone assigned can be ended here (the route takes no reason); with more than one the control would have to say which, and it is not drawn.
      return { pgCrewOn: true, pgCrewOff: false, pgCrewLine: crewName ?? assigned!.map((a) => a.name).join(", "), pgCrewDocs: [docsLine ? factText(docsLine) : "", phones].filter(Boolean).join(" · "), pgCrewEnd: crewer && assigned?.length === 1, pgEndGo: () => { if (assigned?.length === 1) act.endCrew(assigned[0]!.userId); } };
    }
    // Nothing assigned is said only when the crew read answered: "Not assigned" is not the same as "not read".
    if (assigned) return { pgCrewOn: false, pgCrewOff: true, pgCrewAssign: crewer && available.length > 0, pgAssignGo: () => act.open("crew", { f: {} }) };
    return { pgCrewOn: true, pgCrewOff: false, pgCrewLine: crewLoading ? t("Loading the crew…") : t("Not read"), pgCrewDocs: "" };
  })();

  // ---- the work days card
  const wd = data.workDays;
  const proposals: ProposalView[] = typeof wd === "string" ? [] : wd.proposals;
  const open = proposals.find((p) => p.status === "open") ?? null;
  // The read is newest first: the line shows only while the newest proposal is the returned one (a later accepted or withdrawn one answers it).
  const returned = !open && proposals[0]?.status === "returned" ? proposals[0] : null;
  const wdBack = typeof wd === "string" ? stateWord(wd, t("the work days")) : returned ? (returned.reason ? tp("The Owner returned the proposed day {1}: {2}", dayText(returned.day), returned.reason) : tp("The Owner returned the proposed day {1}.", dayText(returned.day))) : "";
  const canPropose = gc && gcMayWrite(data) && typeof wd !== "string";
  const workDays: Bag = {
    pgWdOn: true,
    pgWdDays: proposals.filter((p) => p.status === "accepted").map((p) => ({ t: dayText(p.day) + (p.note ? ` · ${p.note}` : "") })),
    pgWdHasProp: !!open, pgWdProp: open ? tp("Proposed {1}: {2}. Counts once the Owner accepts it.", dayOf(open.proposedAt), dayText(open.day)) : "",
    pgWdHasNote: !!open?.note, pgWdNote: open?.note ? `“${open.note}”` : "",
    pgWdHasBack: wdBack !== "", pgWdBack: wdBack,
    pgWdAsk: canPropose && !open, pgWdAskGo: () => act.open("wd", { f: {} }),
    // Only the General contractor who proposed it takes it back (the server holds the withdrawal to the proposer).
    pgWdDrop: canPropose && !!open && !!me && open.proposedBy === me.userId, pgWdDropOff: !online, pgWdDropGo: () => { if (open) act.withdraw(open.id); },
    // The Owner or an Admin accepts or returns the open proposal on Payments, beside the lien deadline it moves.
    pgWdOwner: owner && !!open, pgWdHref: `/projects/${encodeURIComponent(jobId)}/payments`,
    pgLienNote: t("Only a day the Owner accepts counts toward the lien date."),
    pgWdCountNote: t("It counts once the Owner accepts it. A proposed day never moves the lien date."),
    pgNoNote: t("Only the Owner or an Admin records No, with a reason."),
  };

  // ---- the change-order card is drawn by ./co-bag.ts (A36b, PR 3) with the signed form, the apply and the impact tiles of ./co-apply.ts (PR 4); the hidden condition by ./hc-bag.ts; the permit and site cards by ./permit-bag.ts.
  const installWhen = installHead ? tp("Install dates: {1}, {2}", whenText(installHead), (ENTRY_STATUS[installHead.status]?.() ?? installHead.status).toLowerCase()) : typeof sched === "string" ? t("Not read") : t("No install entry");

  // ---- the sheets
  const headOf = (kind: "install" | "delivery"): EntryView | null => entries.find((e) => e.isHead && e.kind === kind) ?? null;
  const sheet = ui.sheet;
  const saveOff = ui.busy || !online;
  const offAct: Record<string, string> = {
    sign: t("Signing off"), ent: ui.mode === "confirm" ? t("Confirming the date") : t("Adding the entry"), move: t("Moving the install"), wo: t("Publishing the work order"),
    dec: t("Recording the answer"), crew: t("Assigning the crew"), wd: t("Proposing the work day"),
    permit: t("Recording the permit"), check: t("Using City data"), site: t("Recording the site review"),
    co: t("Sending the change request"), up: t("Recording the signed form"), ap: t("Applying the change order"), hc: t("Recording what the crew found"), price: t("Setting the customer price"), appr: t("Approving the change order"), ret: t("Returning it"),
  };
  const offLine = !online && sheet && offAct[sheet] ? tp("{1} needs a connection. Nothing was saved.", offAct[sheet]!) : "";
  // PG-82, PG-81 and PG-87 have no message slot of their own: the server's sentence goes in the offline line's place, as on Closeout. The others use their message slot.
  const lineSheet = sheet === "sign" || sheet === "dec" || sheet === "crew";
  const inF = (k: string) => (e: { target?: { value?: string } } | string) => act.field(k, typeof e === "string" ? e : (e?.target?.value ?? ""));
  const opts = (list: ReadonlyArray<readonly [string, string]>, key: string) => list.map(([v, label]) => ({ label, pressed: F[key] === v ? "true" : "false", pick: () => act.field(key, v) }));
  // The scope and the dates of a work order are the server's: it builds them from the contract and the schedule, and a new version takes only the notes. Typing there is told so, never kept.
  const serverMade = (k: string) => () => act.warn(k, t("The scope and the dates come from the contract and the schedule. Write only notes for the crew."));
  const pgIn = { day: inF("day"), time: inF("time"), note: inF("note"), notes: inF("notes"), scope: serverMade("scope"), dates: serverMade("dates") };
  const errKeys = ["scope", "dates", "notes", "state", "note", "pick", "kind", "day", "file", "req", "reason", "status", "authority", "number", "applied", "issued", "finaled", "fee", "cardFee", "iReq", "iDay", "iRes", "pfile"];
  const pgBadA = Object.fromEntries(errKeys.map((k) => [k, ui.err[k] ? "true" : "false"]));
  const nextNo = headWo ? headWo.number + 1 : 1;
  const instWhen = installHead ? whenText(installHead) : t("none");
  const tomorrow = today ? dayText(new Date(Date.parse(today + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10)) : "";
  const signLoaded = typeof data.readiness === "string" ? null : data.readiness;
  const decFor = gc ? t("Answer the work order") : tp("Record {1}'s decision", crewWord);
  const kinds: Array<[string, string]> = [];
  if (!headOf("install")) kinds.push(["install", t("Install")]);
  if (!headOf("delivery")) kinds.push(["delivery", t("Delivery")]);
  const REASON_OPTS: Array<[string, string]> = [["weather", t("Weather")], ["crew", t("Crew")], ["materials", t("Materials")], ["customer", t("Customer")]];
  const ps = permitSite({ role, jn, data, me, online, act, ui, today, installHead, installWhen, stateWord, dayOf, opts, inF });
  const co = changeOrders({ role, jobId, jn, data, me, online, act, ui, writes, hidden: !!currentHidden(data.hidden), dayOf, stateWord, opts, inF, tabHref });
  const hc = hiddenCondition({ role, jn, zone, data, ui, act, mayStart: co.bag.pgCoPrep === true, opts, inF, tr: i.tr });
  const ap = applySheets({ money, signed, data, ui, act, jn, dayOf, opts });
  const tiles = impactTiles({ role, data, act, tabHref, mayOpen });
  const sheets: Bag = {
    shp: { PG82: sheet === "sign", PG78: sheet === "ent", PG80: sheet === "wo", PG81: sheet === "dec", PG87: sheet === "crew", PGWD: sheet === "wd", ...ps.shp, ...co.shp, ...hc.shp, ...ap.shp },
    shCloseBtn: act.close, shScrim: act.close,
    pgF: { ...F, scope: "", dates: "" }, pgErr: ui.err, pgBadA: { ...pgBadA, ...co.pgBadA, ...hc.pgBadA, ...ap.pgBadA }, pgIn: { ...pgIn, ...ps.pgIn, ...co.pgIn, ...hc.pgIn }, pgSaveOff: sheet === "sign" ? saveOff || !signLoaded || !signable(signLoaded) || ui.sha !== signLoaded.factsSha256 : sheet === "hc" ? saveOff || hc.off : saveOff || !!ui.look?.running || !!ui.check?.running,
    pgMsg: lineSheet ? "" : ui.msg, pgOffLine: lineSheet ? offLine || ui.msg : offLine,
    // PG-82
    pgSignLabel: ui.busy ? t("Signing") : t("Sign off"),
    pgSignAgainst: tp("Contract v{1} · work order v{2} · install entry {3}", headWo && !stale ? headWo.content.contractVersionNumber : t("unknown"), headWo ? headWo.number : t("none"), instWhen),
    pgSignSave: act.save,
    // PG-78
    pgEntH: ui.mode === "confirm" ? tp("Confirm with the customer · {1}", jn) : tp("Add a schedule entry · {1}", jn), pgEntConfirm: ui.mode === "confirm", pgEntAdd2: ui.mode !== "confirm",
    pgEntWhat: tp("Install entry: {1}", instWhen), pgKinds: opts(kinds, "kind"), pgStatOpts: opts([["tentative", t("Tentative")], ["confirmed", t("Confirmed")]], "stat"),
    pgEntCrew: crewName ?? t("Not assigned"), pgEntLabel: ui.busy ? t("Saving…") : ui.mode === "confirm" ? t("Confirm") : t("Add entry"), pgEntSave: act.save,
    pgFileAsk: noop, pgFileIn: () => act.warn("file", t("A file is not attached on this page yet. Confirm without one.")), pgFileName: "", pgFileHint: false,
    pgPlWoDay: tomorrow, pgPlWoTime: "", pgPlWdDay: today ? dayText(today) : "",
    // PG-80
    pgWoNext: "v" + nextNo, pgWoBased: t("No prices or amounts belong in a work order. It is made from the contract as it stands now."), pgWoLabel: ui.busy ? t("Publishing…") : tp("Publish work order v{1}", nextNo), pgWoSave: act.save,
    // PG-81
    pgDecTitle: decFor, pgDecLegend: gc ? t("Your answer") : tp("What {1} answered", crewWord), pgDecWhat: headWo ? tp("Work order v{1} · published {2}", headWo.number, dayOf(headWo.createdAt)) : "",
    pgStates: opts([["accepted", t("Accepted")], ["rejected", t("Declined")]], "state"),
    pgDecHint: gc ? t("It is recorded under your name. This is recorded and cannot be edited later. A correction is a new entry.") : t("It is recorded under your name, on behalf of the crew member. This is recorded and cannot be edited later. A correction is a new entry."),
    pgDecLabel: ui.busy ? t("Recording…") : t("Record"), pgDecSave: act.save,
    // PG-87: the Crew logins of the company that are not assigned yet. Their documents are the crew records', not read here.
    pgCrews: available.map((a) => ({ label: a.name, docs: "", pressed: F.pick === a.userId ? "true" : "false", pick: () => act.field("pick", a.userId) })), pgAssignLabel: ui.busy ? t("Assigning…") : t("Assign"), pgAssignSave: act.save,
    // PG-WD
    pgWdH: tp("Propose a work day · {1}", jn), pgWdLabel: ui.busy ? t("Sending…") : t("Propose"), pgWdSave: act.save,
    ...(sheet === "move" ? {
      // The install's move is the kit sheet P-76 (the shell's, as Materials moves a delivery): a new day, a reason from the four, an optional note.
      ...kitLive(today), kitSheetS: true, kitSheetId: "P-76", kitSheetTitle: tp("Reschedule the install · {1}", jn), kitSheetW: "width:480px", kitCloseAria: t("Close reschedule the install"), kitOn: { P76: true },
      kitRs: { now: tp("Install dates on {1}", instWhen), firstLabel: t("New install date"), clash: "", both: false, apart: false, reasons: opts(REASON_OPTS, "reason"), label: ui.busy ? t("Moving…") : t("Move the date") },
      kitF: { date: F.date ?? "", note: F.note ?? "", together: false }, kitTog: {}, kitBad: { date: ui.err.date ? "true" : "false", ddate: "false" }, kitErr: { date: ui.err.date ?? "", ddate: "", reason: ui.err.reason ?? "" },
      kitIn: { date: inF("date"), ddate: inF("ddate"), note: inF("note") }, kitMsg: ui.msg, kitRsSave: act.save, kitOffHold: saveOff, kitOffLine: offLine,
    } : co.kit ? { ...kitLive(today), ...co.kit } : ps.kit ?? { kitSheetS: false }),
    ...ap.bag,
  };

  return {
    ...frameBag,
    shPageOk: true, kitFrFull: true, pgP: jn, pgFull: true, pgRail: true, pgCrewCard: true,
    pgAsOf: !online, pgAsOfText: !online ? asOf : "",
    pgSignTitle: tp("Sign off: ready to start · {1}", jn),
    pgDecGoText: tp("Record a decision for {1}…", crewWord), pgDecTitle: tp("Record {1}'s decision", crewWord), pgDecLegend: tp("What {1} answered", crewWord),
    ...readiness, pgEnts: ents, ...workOrder, ...crewState, ...workDays, ...ps.bag, ...co.bag, ...hc.bag, ...tiles,
    pgEntAdd: schedules && typeof sched !== "string" && (!headOf("install") || !headOf("delivery")), pgAddGo: () => act.open("ent", { mode: "add", f: { stat: "tentative" } }),
    ...sheets,
  };
}
