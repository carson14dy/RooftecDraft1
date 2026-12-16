// The Closeout page's bag (A37 screen): every value the generated page (app/ui/generated/_pages/Project-Closeout.tsx, PageBody and PageAfter, and the project frame it draws
// first) reads, from the job's own closeout read. Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic
// (once app/ui/legacy/Project-Closeout.logic.ts, now the sample board's app/sample/closeout-design.ts, pageVals), read and not imported. On A35a's pattern (app/pages/project/materials/bag.ts):
//   * What the server says is what shows: the close gate's reasons are the server's own list (`closeAllowed`), by code; the money figure shows only when the server sent
//     `money` (the Owner or an Admin); the seller line (W52) only when the server sent `commission.hasSeller`. A fact the server did not send reads "unknown".
//   * Controls are gated by the role and by the server's permission for the call each makes (closeout.manage: the Owner, Admins and the General contractor; closeout.paperwork
//     and job.close: the Owner or an Admin). A control the generated board has no key to hide says so and writes nothing (`act.notice`).
//   * Documents follow the Index rule (A32): the Owner, Admins and the General contractor open the certificate and the warranty; Sales and the Project manager read the
//     facts and get no link.
//   * Nothing sums money across jobs, and the design's sample text (the hole keys of ./repin-keys.ts) is never used: the page sets each of them.
import { settingChip } from "../../../kit/SettingChip";
import type { MemberRole } from "../../../lib/viewer";
import { dayText, frameActions, frameTab, frameValues, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import { kitLive } from "../../../shell/kit-text";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord } from "../overview/data";
import { gcMayWrite } from "../access";
import { type CloseoutBody, type DocumentView, type PageData, type ReasonView, type WarrantyView } from "./data";
import { repinKeys } from "./repin-keys";
import { sendOn, sentLine } from "./send";
import { WALK_WHO } from "./save";
import { type Actions, type RegWhat, type UiState } from "./ui";
import { t, tp } from "./words";

const noop = () => {};
export { NO_ACTIONS, NO_UI } from "./ui";
export type { Actions, UiState } from "./ui";

export interface CloseoutInput {
  jobId: string;
  role: MemberRole;
  timeZone?: string;
  data: PageData;
  /** The moment to read the clock at; null before the page has mounted (so the first render holds no clock text). */
  now: Date | null;
  online: boolean;
  ui: UiState;
  act: Actions;
  /** The Owner or an Admin is previewing another person's view (View as): the send controls are off, as every write is. */
  viewing?: boolean;
  /** The shell's own values (sh* keys). */
  office?: Bag;
  /** The storm-watch switch: start (true) or stop (false) the watch; the page saves it and reads again. Absent in tests that only draw. */
  onStorm?: (start: boolean) => void;
}

/** "10000.00" as "$10,000.00". Text in, text out: no float. */
export function usdText(s: string): string {
  const neg = s.startsWith("-");
  const [whole = "0", frac] = (neg ? s.slice(1) : s).split(".");
  return (neg ? "-$" : "$") + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac !== undefined ? "." + frac : "");
}

const STAGE_WORD: Record<string, () => string> = {
  before_work: () => t("Before work"),
  decking_repairs: () => t("Decking and repairs"),
  underlayment_flashing: () => t("Underlayment and flashing"),
  finished_cleanup: () => t("Finished roof and cleanup"),
};
const STAGE_ORDER = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"];
const stageWord = (s: string): string => (STAGE_WORD[s] ? STAGE_WORD[s]!() : s);

/** The close gate's reasons in the page's words, by the server's code. A code the page does not know shows the server's own sentence. */
export function reasonText(r: ReasonView, role: MemberRole, money: CloseoutBody["money"]): string {
  switch (r.code) {
    case "punch_open": return t("A punch item is open");
    case "missing_stage_photo": return r.stage ? tp("{1} has no uploaded photo", stageWord(r.stage)) : t("A stage has no uploaded photo");
    case "physical_missing": return t("Physical completion not recorded");
    case "paperwork_missing": return t("Paperwork completion not recorded");
    case "certificate_missing": return t("Completion certificate not generated");
    case "warranty_missing": return t("Warranty not generated");
    case "labor_years_not_set": return t("Warranty: labor years not set");
    case "permit_final_not_passed": return t("Permit: final inspection not passed");
    case "paid_unknown": return t("Paid status is unknown: there is no executed agreement");
    case "not_paid":
      // The money reason keeps its role rule: the figure only for the reader of money, the General contractor's plain word, and the others' bare reason.
      return money ? tp("Balance outstanding: {1}", usdText(money.outstanding)) : role === "general_contractor" ? t("Balance: Not paid") : t("Balance outstanding");
    default: return r.message;
  }
}

/** Where a reason leads: the Payments tab for the balance, the Owner's alone. Every other reason has no destination of its own and is drawn as plain text. */
const reasonHref = (r: ReasonView, jobId: string, owner: boolean): string => (r.code === "not_paid" && owner ? `/projects/${encodeURIComponent(jobId)}/payments` : "");

/** The document of a kind the closeout read holds as current. */
const docOf = (c: CloseoutBody, kind: DocumentView["kind"]): DocumentView | undefined => c.documents.find((d) => d.kind === kind);

/** The warranty record has what the warranty prints: the years it was written with, the product, the color and the start day. */
export function warrantyReady(w: WarrantyView | null): boolean {
  return !!w && w.laborYears !== null && !!w.product && !!w.color && !!w.startsOn;
}

const tileCls = (ok: boolean) => "pg-tile" + (ok ? " is-ok" : " is-warn");
const PILL_OK = "kit-pill is-sent";
const PILL_OPEN = "kit-pill is-held-back";

// ---------- the quiet bag: every key of the page with its quiet value ----------

function quiet(): Bag {
  return {
    ...repinKeys(),
    // The page
    kitAnch: "", kitChips: {}, kitFrFull: false, kitStale: false, kitStaleKeep: noop, shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {},
    shCloseBtn: noop, shScrim: noop, shMenuKey: noop,
    pgFull: false, pgNotStarted: false, pgNsCards: [], pgP: "", pgAsOf: false, pgReady: false, pgFirst: false, pgFirstText: "", pgLoading: false, pgUnavail: false, pgRetry: noop,
    pgOwner: false, pgNotOwner: false, pgOffline: false,
    // The trio and the close
    pgPh: {}, pgPw: {}, pgBal: {}, pgNrTitle: "", pgNrAny: false, pgNrNone: false, pgReasons: [], pgNrCount: "", pgNrPill: PILL_OPEN, pgNrDone: "", pgPermitLine: "",
    pgCloseOn: false, pgCloseOff: true, pgCloseAny: false, pgCloseWhy: [], pgComm: "", pgClosedLine: "", pgCloseGo: noop, pgFu: "",
    // The checklist, the stages, the punch list
    pgChecks: [], pgCkCount: "", pgStages: [], pgCamOn: false, pgCamGo: noop, pgPunch: [], pgPunchAdd: noop,
    // Documents and the warranty pack
    pgDocsOn: false, pgDocsDeny: false, pgDocs: [], pgLaborLine: "", pgSetLink: false, pgWp: [], pgWpCount: "", pgWpPill: PILL_OPEN, pgWpPhoto: false, pgWpCam: noop, pgExport: noop, pgRegGo: noop, pgRegNo: noop,
    // The follow-up, the callback, the lien dates
    pgFuOn: false, pgFuDeny: false, pgCallLine: "", pgCallGo: noop, pgRevLine: "", pgRevGo: noop, pgResOff: true, pgResWhy: "", pgResGo: noop, pgStormOn: "false", pgStormLine: "", pgStormGo: noop,
    pgCbRule: "", pgCbLabel: "", pgCbOff: true, pgCbWhy: "", pgCbGo: noop, pgCbAny: false, pgCbs: [],
    pgLienUnknown: "", pgLienKnown: false, pgLienFile: "", pgLien: [], pgWorkAdd: noop, pgLienGo: noop,
    // The sheets (drawn only while one is open)
    pgF: {}, pgErr: {}, pgBadA: {}, pgIn: {}, pgStaleOn: false, pgStaleReload: noop, pgSaveOff: true, pgSaveLabel: "", pgOffLine: "",
    pgMdName: "", pgKinds: [], pgKPhoto: false, pgKFile: false, pgKNote: false, pgPhotoLabel: "", pgPhotoTake: noop, pgFileName: "", pgFileIn: noop, pgMdSave: noop,
    pgWalkWho: [], pgWalkPhoto: noop, pgWalkPhotos: "", pgWalkGc: false, pgRates: [], pgWalkSave: noop,
    pg91: {}, pg91Save: noop, pg92: {}, pg92Save: noop, pgRevLabel: "", pgRevSave: noop, pgRg: {}, pgRegSave: noop, pgCloseFacts: [], pgCloseLabel: "", pgCloseSave: noop,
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

/** The page's bag. While the job is read it draws nothing (the page says it is loading); a job that cannot be opened draws the permission panel. */
export function closeoutBag(i: CloseoutInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head, closeout } = i.data;
  const back = t("Back to Pipeline");
  if (head === "denied" || closeout === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this page."), back) };
  if (head === "missing" || closeout === "missing") return { ...base, ...denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), back) };
  if (head === "unavailable") return { ...base, ...denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), back) };
  if (head === "loading") return base;
  return { ...base, ...loaded(i, head, closeout) };
}

function loaded(i: CloseoutInput, head: Exclude<PageData["head"], string>, cl: PageData["closeout"]): Bag {
  const { jobId, ui, act } = i;
  const zone = i.timeZone ?? "America/Chicago";
  const o = typeof i.data.overview === "string" ? null : i.data.overview;
  const levels = i.data.levels;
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
    kitFrCrumbTab: t("Closeout"),
    kitFrTabsList: JOB_TABS.filter(([k]) => mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: tabHref(k) }, "closeout", [])),
    // The track's Closeout and Follow Up steps lead here (the shared frame still words their address as the planned page).
    kitFrTrack: (frame.kitFrTrack as Array<{ sid: string; href: string }>).map((x) => (x.sid === "closeout" || x.sid === "follow-up" ? (x.href ? { ...x, href: tabHref("closeout") } : x) : x)),
    ...(o ? {} : { kitFrTrack: [], kitFrStepName: "" }),
  };
  const jobNo = head.jobNumber;
  const pageFacts: Bag = { shPageOk: true, kitFrFull: true, pgP: jobNo, pgProdHref: tabHref("production"), pgPayHref: tabHref("payments"), pgOffline: !i.online };
  if (cl === "loading") return { ...frameBag, ...pageFacts, pgFull: true, pgLoading: true };
  if (typeof cl === "string") return { ...frameBag, ...pageFacts, pgFull: true, pgUnavail: true, pgRetry: act.retry };
  return { ...frameBag, ...pageFacts, ...ready(i, head, cl, o, zone, today, tabHref) };
}

type Head = Exclude<PageData["head"], string>;
type Over = Exclude<PageData["overview"], string> | null;

function ready(i: CloseoutInput, head: Head, c: CloseoutBody, o: Over, zone: string, today: string | null, tabHref: (k: string) => string): Bag {
  const { jobId, ui, act, role } = i;
  const owner = role === "owner_admin";
  const gc = role === "general_contractor";
  const pm = role === "project_manager";
  const sales = role === "estimator";
  const closed = !!c.records.closed;
  // Gates 3 (2026-12-16: nothing for the Owner is blocked): the Owner's tiles for physical completion and a callback no longer wait for the
  // rule. The server warns, the sheet shows the warning with its Acknowledge, and the press goes through. The sample job is no
  // exception: it is the Owner's practice job, so it warns the same way.
  const warns = owner;
  const physical = c.records.physical;
  const paperwork = c.records.paperwork;
  const dayOf = (iso: string): string => dayText(todayIn(new Date(iso), zone));
  // The General contractor writes by the server's count rule (gcMayWriteJob): any job with one General contractor in the company, only his assigned jobs with two or more; the Owner and Admins always.
  const writes = owner || (gc && gcMayWrite(i.data));
  const manyGc = (i.data.generalContractors ?? 0) >= 2; // the "two or more" line below shows only when the company has them
  const online = i.online;
  const notice = (text: string) => () => act.notice(text);

  // ---- the facts
  const cert = docOf(c, "completion_certificate");
  const warr = docOf(c, "warranty");
  const bothDocs = !!cert && !!warr;
  const openPunch = c.punch.filter((p) => p.status === "open");
  const missingStages = STAGE_ORDER.filter((s) => c.stages.missing.includes(s));
  const presentStages = STAGE_ORDER.filter((s) => c.stages.present.includes(s));
  const physWhy = openPunch.length ? (openPunch.length === 1 ? t("1 punch item is open.") : tp("{1} punch items are open.", openPunch.length)) : missingStages.length ? tp("{1} has no uploaded photo.", stageWord(missingStages[0]!)) : "";
  const labor = c.laborWarranty.years !== null;
  const paid = c.flags.paid.known ? c.flags.paid.value : null;
  const reasons = c.closeAllowed.ok ? [] : c.closeAllowed.reasons;
  const reasonRows = closed ? [] : reasons.map((r) => ({ t: reasonText(r, role, c.money), href: reasonHref(r, jobId, owner), link: r.code === "not_paid" && owner, plain: !(r.code === "not_paid" && owner) }));
  // The permit line says what the permit record holds: "No permit needed" recorded, or the permit Completed (the close gate's own rule, packages/domain permitFinalPassed).
  const permitOk = !!c.permit && (c.permit.required === "no" || (c.permit.required === "yes" && c.permit.status === "completed"));
  const w = c.warranty;
  const squares = o ? o.sections.filter((s) => s.measured && s.squares !== null).reduce((n, s) => n + Number(s.squares), 0) : null;
  const hasMeasured = !!o && o.sections.some((s) => s.measured);

  // ---- the trio
  const physBtn = !physical && writes;
  const pgPh = {
    word: physical ? t("Recorded") : t("Not recorded"),
    meta: physical ? tp("Recorded by {1}, work finished {2}", physical.name ?? t("unknown"), physical.completedOn ? dayText(physical.completedOn) : t("unknown")) : t("Needs 4 stages with photos and no open punch item"),
    cls: tileCls(!!physical), btn: physBtn, label: t("Record physical completion…"), popup: "dialog", off: !!physWhy && !warns, why: physWhy,
    go: () => { if (!physWhy || warns) act.open("rec", { which: "physical" }); },
  };
  const pgPw = {
    word: paperwork ? t("Recorded") : t("Not recorded"),
    meta: paperwork ? `${paperwork.name ?? t("unknown")} · ${dayOf(paperwork.at)}` : t("Needs the completion certificate and the warranty"),
    cls: tileCls(!!paperwork), btn: owner && !paperwork, off: !bothDocs, why: bothDocs ? "" : t("Generate the completion certificate and the warranty first."),
    go: () => { if (bothDocs) act.open("rec", { which: "paperwork" }); },
  };
  const outstanding = c.money ? usdText(c.money.outstanding) : null;
  const pgBal = {
    word: paid === true ? t("Paid") : paid === false ? (owner && outstanding ? tp("Outstanding · {1}", outstanding) : owner || sales || pm ? t("Outstanding") : t("Not paid")) : t("unknown"),
    cls: tileCls(paid === true), link: owner,
    meta: owner ? (c.money ? tp("{1} collected of {2}", usdText(c.money.collected), usdText(c.money.contract)) : t("unknown")) : sales || pm ? t("Payment amounts are for the Owner or an Admin") : t("Payments are for the Owner or an Admin"),
  };

  // ---- not ready to close, and Close the job
  const closeWhys = closed ? [] : reasonRows.map((r) => ({ t: r.t }));
  const permitLine = closed || !permitOk ? "" : c.permit!.required === "no" ? t("Permit: recorded not required") : t("Permit: final inspection passed");
  const comm = owner && !closed && c.commission?.hasSeller ? t("Closing trues up the seller’s commission from the job’s actual costs.") : "";
  const closeFacts = [
    { t: tp("Physical work status: {1}", physical ? tp("Recorded on {1}", physical.completedOn ? dayText(physical.completedOn) : t("unknown")) : t("not recorded")) },
    { t: tp("Paperwork status: {1}", paperwork ? tp("Recorded on {1}", dayOf(paperwork.at)) : t("not recorded")) },
    { t: paid === true ? t("Balance: Paid. Nothing outstanding, held or waiting.") : tp("Balance status: {1}", paid === false ? t("Not paid") : t("unknown")) },
  ].concat(permitLine ? [{ t: permitLine }] : []);

  // ---- the checklist: six lines, two from the page's own facts, four from the checklist rows the server keeps
  const when = (iso: string) => tp("Recorded on {1}", dayOf(iso));
  const checkRow = (lineKey: string, name: string) => {
    const r = c.checks.find((x) => x.lineKey === lineKey);
    const done = !!r && r.done;
    return {
      name, done, word: done ? t("Done") : t("Missing"), pill: done ? PILL_OK : PILL_OPEN, icon: done ? "kitg-tick" : "kitg-stop", icls: "pg-ic" + (done ? " is-ok" : " is-miss"),
      ev: done && r!.note ? `“${r!.note}”` : "", href: "", evLink: false, evText: done && !!r!.note, why: "", who: done ? when(r!.at) : "",
      canMark: !done && writes && lineKey !== "customer_walkthrough", mark: () => act.open("md", { line: lineKey, lineName: name, f: { kind: "Note" } }),
      canWalk: !done && writes && lineKey === "customer_walkthrough", walk: () => act.open("walk"),
    };
  };
  const photosHref = `/projects/${encodeURIComponent(jobId)}`;
  const checks = [
    {
      name: t("Stage photos"), done: !missingStages.length, word: !missingStages.length ? t("Done") : t("Missing"), pill: !missingStages.length ? PILL_OK : PILL_OPEN, icon: !missingStages.length ? "kitg-tick" : "kitg-stop",
      icls: "pg-ic" + (!missingStages.length ? " is-ok" : " is-miss"), ev: tp("{1} of 4 stages have uploaded photos", presentStages.length), href: photosHref, evLink: !missingStages.length, evText: false,
      why: missingStages.length ? tp("{1} has no uploaded photo.", stageWord(missingStages[0]!)) : "", who: "", canMark: false, mark: noop, canWalk: false, walk: noop,
    },
    {
      name: t("Punch list"), done: !openPunch.length, word: !openPunch.length ? t("Done") : t("Missing"), pill: !openPunch.length ? PILL_OK : PILL_OPEN, icon: !openPunch.length ? "kitg-tick" : "kitg-stop",
      icls: "pg-ic" + (!openPunch.length ? " is-ok" : " is-miss"), ev: c.punch.length ? tp("{1} items, all done", c.punch.length) : t("No punch items"), href: "", evLink: false, evText: !openPunch.length,
      why: openPunch.length ? (openPunch.length === 1 ? t("1 item is open.") : tp("{1} items are open.", openPunch.length)) : "", who: "", canMark: false, mark: noop, canWalk: false, walk: noop,
    },
    checkRow("cleanup", t("Cleanup")),
    checkRow("inspection_documents", t("Inspection documents")),
    checkRow("warranty_packet", t("Warranty packet")),
    checkRow("customer_walkthrough", t("Customer walkthrough")),
  ];

  // ---- stage photos, the punch list
  const pgStages = STAGE_ORDER.map((s) => {
    const has = c.stages.present.includes(s);
    return { name: stageWord(s), n: has ? t("1 or more") : "0", word: has ? t("Uploaded") : t("Missing"), pill: has ? PILL_OK : PILL_OPEN, cls: "pg-stage sv-f" + (has ? "" : " is-miss"), phone: "", href: photosHref,
      aria: tp("{1}: {2}. Open the photos", stageWord(s), has ? t("uploaded") : t("no uploaded photo")) };
  });
  const pgPunch = c.punch.map((p) => {
    const done = p.status === "done";
    return { t: p.text, word: done ? t("Done") : t("Open"), pill: done ? PILL_OK : PILL_OPEN, icon: done ? "kitg-tick" : "kitg-stop", icls: "pg-ic" + (done ? " is-ok" : " is-miss"),
      meta: done ? (p.photoId ? t("done · photo") : t("done")) : t("open"), canFix: !done && writes, fix: () => act.open("fix", { punchId: p.id }) };
  });

  // ---- documents
  const docRow = (k: "certificate" | "warranty") => {
    const d = k === "certificate" ? cert : warr;
    const isW = k === "warranty";
    const noYears = isW && !labor;
    const ready = isW ? warrantyReady(w) : !!physical;
    const genWhy = !d && owner
      ? (!physical ? (isW ? t("Generate once physical completion is recorded. The warranty prints that date.") : t("Generate once physical completion is recorded. The certificate prints that date."))
        : noYears ? t("Set the labor warranty years in Settings first. The warranty prints them.")
        : isW && w && (w.laborYears === null || !w.startsOn) && labor && physical ? t("Save the product again so the warranty record takes the labor years and the start day.")
        : isW && !ready ? t("Enter the product and the color in the warranty pack first. The warranty prints them.") : "")
      : "";
    // The older stored versions, newest first. The board's row is text only (no link hole), so each reads as a Superseded line with its stored day.
    const oldRows = (d?.old ?? []).map((x) => ({ t: tp("Superseded · stored {1}", dayOf(x.createdAt)) }));
    return {
      name: isW ? t("Warranty") : t("Completion certificate"), word: d ? tp("Stored in the app on {1}", dayOf(d.createdAt)) : t("Not generated yet"), pill: d ? PILL_OK : "kit-pill is-draft", icon: d ? "kitg-tick" : "kitg-stop", icls: "pg-ic" + (d ? " is-ok" : ""),
      prints: isW ? t("Property, completion date, color and squares, labor warranty, how to make a claim, registration number.") : t("Property, agreement and contract version, completion date, scope, the company signature. “Completion is not payment.”"),
      warranty: isW, meta: "", sent: d && owner && !i.viewing ? sentLine(i.data.deliveries, d.id, dayOf) : "", old: oldRows, hasOld: oldRows.length > 0,
      canGen: owner && !d, genOff: !physical || noYears || (isW && !ready), why: genWhy,
      gen: () => { if (physical && !noYears && (!isW || ready)) act.open("doc", { doc: k, rep: false }); },
      // Send by email / by text: the Owner or an Admin, on the current stored paper (an older version is only a Superseded line) of an executed agreement with someone to offer.
      canSend: owner && !i.viewing && !!d && sendOn(i.data.send), email: () => act.send(isW ? "warranty" : "certificate", "email"), text: () => act.send(isW ? "warranty" : "certificate", "text"),
      sendMail: isW ? t("Send the warranty by email") : t("Send the completion certificate by email"), sendText: isW ? t("Send the warranty by text") : t("Send the completion certificate by text"),
      canRep: owner && !!d, repOff: noYears || (isW && !ready), rep: () => { if (!noYears && (!isW || ready)) act.open("doc", { doc: k, rep: true }); },
      href: d ? `/api/closeout-documents/${encodeURIComponent(d.id)}/document.pdf` : tabHref("closeout"), openLabel: d ? t("Open") : t("Not stored yet"),
    };
  };

  // ---- the warranty pack: product, color, squares, the two photos and the registration number
  const packEd = writes;
  const sq = hasMeasured && squares !== null ? tp("{1} from the measured contract", squares.toFixed(2)) : t("unknown");
  const regNum = w?.registrationNumber ?? null;
  const edRow = (k: string, v: string | null, what: RegWhat, aria: string) => ({ k, v: v ?? t("not entered"), lab: v ? t("entered") : "", labCls: "kit-lab is-entered", phone: "", miss: !v, acts: false, ed: packEd, edLabel: v ? t("Change…") : t("Enter it…"), edAria: aria,
    edGo: () => act.open("reg", { regWhat: what, f: { num: v ?? "" } }) });
  const pgWp = [
    edRow(t("Product"), w?.product ?? null, "product", t("Change the product")),
    edRow(t("Color"), w?.color ?? null, "colour", t("Change the color")),
    { k: t("Roof squares"), v: sq, lab: hasMeasured ? t("measured") : "", labCls: "kit-lab is-measured", phone: "", miss: false, acts: false, ed: false, edLabel: "", edAria: "", edGo: noop },
    { k: t("Shift-code photo"), v: w?.shiftCodeDocumentId ? t("present") : t("not entered"), lab: "", labCls: "", phone: "", miss: !w?.shiftCodeDocumentId, acts: false, ed: false, edLabel: "", edAria: "", edGo: noop },
    { k: t("Store receipt"), v: w?.receiptDocumentId ? t("present") : t("not entered"), lab: "", labCls: "", phone: "", miss: !w?.receiptDocumentId, acts: false, ed: false, edLabel: "", edAria: "", edGo: noop },
    { k: t("Manufacturer registration number"), v: regNum ?? t("not entered"), lab: regNum ? t("entered") : "", labCls: "kit-lab is-entered", phone: "", miss: !regNum, ed: false, edLabel: "", edAria: "", edGo: noop, acts: !regNum && packEd },
  ];
  const wpMiss = pgWp.filter((x) => x.miss).length;

  // ---- follow-up, the callback, the lien
  const contact = i.data.contact;
  const rvTo = owner ? (contact && contact !== "skipped" ? [contact.name, contact.phone].filter(Boolean).join(" · ") || t("unknown") : t("unknown")) : "";
  const cbs = c.callbacks.map((k) => ({ id: t("the callback"), t: `${k.nextAction} · ${k.status}`, href: `/projects/${encodeURIComponent(k.id)}` }));
  const cbRule = writes ? t("A callback takes no quote. Its cost posts to the original job.") : t("A callback takes no quote.");
  const twoGc = t("With two or more General contractors, a callback you create waits for the Owner, an Admin or the Project manager to assign it.");
  const cbWhy = !physical ? t("Record physical completion first. A callback starts once the work is done.") : gc && manyGc ? twoGc : "";
  const lien = o?.lien;
  const basisWord = lien?.basis === "work_day" ? t("the last day of work") : lien?.basis === "material_delivery" ? t("the last material delivery") : lien?.basis === "both" ? t("the last day of work and the last material delivery") : t("unknown");
  const chip = (id: string, name: string, who: string, status = "Unset") => settingChip({ id, name, who, status }, false, () => act.go("/settings"));
  const owners = t("the Owner or an Admin");
  const addr = address(head);

  // ---- the review request and the storm watch: each reads only for a role whose access has the key (data.ts); a read that failed stays "not read".
  const review = i.data.review !== "skipped" ? i.data.review : null;
  const reviewKey = !gc && i.data.review !== "skipped"; // the role has the key (delivery.handover): the page asked for it
  const REV_RESULT: Record<string, () => string> = { left_a_review: () => t("left a review"), said_not_now: () => t("said not now"), no_answer: () => t("did not answer"), other: () => t("other") };
  const rq = review?.request ?? null;
  const resLine = rq?.result ? (rq.result.kind === "other" && rq.result.other ? tp("Result logged {1}: {2}", dayOf(rq.result.at), rq.result.other) : tp("Result logged {1}: {2}", dayOf(rq.result.at), (REV_RESULT[rq.result.kind] ?? (() => t("unknown")))())) : "";
  const revLine = !reviewKey ? "" : review === null ? t("Not read") : !rq ? t("Not handed over yet.") : [tp("Handed over to {1} by {2} on {3}.", rq.handedToName ?? t("unknown"), rq.handedByName ?? t("unknown"), dayOf(rq.handedAt)), resLine].filter(Boolean).join(" ");
  const resWhy = !reviewKey ? t("The Owner, an Admin, the Project manager or Sales log the review request’s result.") : review === null ? t("The review request was not read, so its result cannot be logged.") : !rq ? t("Hand the request over first. The result is logged after it is sent.") : rq.result ? t("The result is logged.") : t("The result is logged by the person who sent the request. It is not logged on this page yet.");
  const storm = i.data.storm !== "skipped" ? i.data.storm : null;
  const stormKey = !gc && i.data.storm !== "skipped";
  const stormOn = storm ? String(storm.watching) : "false";
  const stormLine = !stormKey ? t("The Owner, an Admin, the Project manager and Sales watch an address for storms.") : storm === null ? t("Not read") : storm.watching ? (storm.since ? tp("Watching since {1}", dayOf(storm.since)) : t("Watching")) : t("Not watched");
  const stormWhy = !stormKey ? t("The Owner, an Admin, the Project manager and Sales watch an address for storms. Nothing was changed.") : t("The storm watch was not read, so it was not changed.");

  // ---- the sheets
  const F = ui.f;
  const busy = ui.busy;
  const pop = ui.sheet;
  const pgIn = Object.fromEntries(["note", "when", "said", "text", "num", "what", "where", "date", "who"].map((k) => [k, (e: { target?: { value?: string } } | string) => act.field(k, typeof e === "string" ? e : (e?.target?.value ?? ""))]));
  const kitIn = pgIn;
  const pgErr = ui.err;
  const pgBadA = Object.fromEntries(["photo", "file", "note", "when", "text", "num"].map((k) => [k, ui.err[k] ? "true" : "false"]));
  const offAct: Record<string, string> = {
    md: t("Marking a line done"), walk: t("Recording the walkthrough"), rec: ui.which === "paperwork" ? t("Recording paperwork completion") : t("Recording physical completion"), doc: t("Storing the document"),
    rev: t("Handing over the request"), reg: t("Saving the warranty pack entry"), close: t("Closing the job"), punch: t("Adding a punch item"), fix: t("Resolving a punch item"), cb: t("Creating a callback"),
  };
  const sheetOn = (s: string) => pop === s;
  const offLine = !online && pop && offAct[pop] ? tp("{1} needs a connection. Nothing was saved.", offAct[pop]!) : ui.msg;
  const saveOff = busy || !online;
  const recPaper = ui.which === "paperwork";
  const regWords: Record<RegWhat, { title: string; label: string; help: string }> = {
    product: { title: t("Warranty product"), label: t("Product"), help: t("It prints on the warranty. The change is kept with your name and the time.") },
    colour: { title: tp("Shingle color · {1}", jobNo(head)), label: t("Color"), help: t("It prints on the warranty. The change is kept with your name and the time.") },
    num: { title: t("Manufacturer registration number"), label: t("Registration number"), help: t("It prints on the warranty. This is recorded and cannot be edited later. A correction is a new entry.") },
  };
  const certMode = ui.doc === "certificate";
  const docStored = certMode ? cert : warr;
  const docLines = certMode
    ? [[t("Heading"), t("Certificate of completion")], [t("Property"), addr ? `${addr}, ${head.city ?? ""}`.replace(/, $/, "") : t("unknown")], [t("Work completed on"), physical?.completedOn ? dayText(physical.completedOn) : t("unknown")], [t("Closing line"), t("Completion is not payment.")]]
    : [[t("Heading"), t("Workmanship warranty")], [t("Property"), addr ? `${addr}, ${head.city ?? ""}`.replace(/, $/, "") : t("unknown")], [t("Product"), w?.product ?? t("unknown")], [t("Color"), w?.color ?? t("unknown")], [t("Labor warranty"), w?.laborYearsDisplay ?? c.laborWarranty.display], [t("Manufacturer registration"), regNum ?? t("not entered")]];
  const kitBase = { ...kitLive(today), kitOffHold: saveOff, kitOffLine: offLine, kitStale: false, kitF: F, kitIn, kitBad: Object.fromEntries(Object.keys(ui.err).map((k) => [k, ui.err[k] ? "true" : "false"])), kitErr: ui.err, kitPeople: [{ v: "me", label: t("Me") }] };
  const kit: Bag = sheetOn("punch")
    ? { ...kitBase, kitOn: { P89: true }, kitSheetS: true, kitSheetId: "P-89", kitSheetTitle: tp("Add a punch item · {1}", jobNo(head)), kitSheetW: "width:440px", kitCloseAria: t("Close the punch item"),
        kitPu: { item: "", photoLabel: t("Take a photo"), addLabel: busy ? t("Adding…") : t("Add"), resLabel: "", off: true }, kitPuPhoto: notice(t("A photo of a closeout item is taken from the phone camera, which is not on this page yet. The item saves without one.")), kitPuAdd: act.save }
    : sheetOn("fix")
      ? { ...kitBase, kitOn: { P90: true }, kitSheetS: true, kitSheetId: "P-90", kitSheetTitle: t("Resolve a punch item"), kitSheetW: "width:440px", kitCloseAria: t("Close the punch item"),
          kitPu: { item: (c.punch.find((p) => p.id === ui.punchId)?.text ?? "") + " · " + t("open"), photoLabel: t("Take a photo"), addLabel: "", resLabel: busy ? t("Saving…") : t("Resolve"), off: saveOff },
          kitPuPhoto: notice(t("A photo of a closeout item is taken from the phone camera, which is not on this page yet. The item saves without one.")), kitPuResolve: act.save }
      : sheetOn("cb")
        ? { ...kitBase, kitPh: { ...(kitBase as Bag).kitPh, date: today ?? "" }, kitOn: { P94: true }, kitSheetS: true, kitSheetId: "P-94", kitSheetTitle: tp("Create a callback · {1}", jobNo(head)), kitSheetW: "width:480px", kitCloseAria: t("Close the callback"),
            kitCb: { job: [jobNo(head), addr].filter(Boolean).join(" · "), rule: cbRule, held: gc && manyGc ? twoGc : "", off: saveOff || !physical, label: busy ? t("Creating…") : t("Create") },
            kitPu: { item: "", photoLabel: t("Take a photo"), addLabel: "", resLabel: "", off: true }, kitPuPhoto: notice(t("A photo of a closeout item is taken from the phone camera, which is not on this page yet. The item saves without one.")), kitCbGo: act.save }
        : { kitOn: {} };

  return {
    pgFull: true, pgNotStarted: false, pgReady: true, pgFirst: false, pgFirstText: "", pgOwner: owner, pgNotOwner: !owner,
    pgTrioTitle: tp("Three separate facts · {1}", jobNo(head)), pgPh, pgPw, pgBal,
    pgNrTitle: closed ? t("Closed") : reasonRows.length ? t("Not ready to close") : t("Ready to close"), pgNrAny: reasonRows.length > 0, pgNrNone: !reasonRows.length, pgReasons: reasonRows,
    pgNrCount: closed ? t("Closed") : reasonRows.length ? (reasonRows.length === 1 ? t("1 reason") : tp("{1} reasons hold it back", reasonRows.length)) : t("Ready"), pgNrPill: reasonRows.length ? PILL_OPEN : PILL_OK,
    pgNrDone: closed ? t("The job is in Paid.") : owner ? t("Physical work and paperwork are recorded and nothing is outstanding, held or waiting.") : t("The Owner or an Admin closes the job."),
    pgCloseOn: owner && !closed, pgCloseOff: closeWhys.length > 0, pgCloseAny: closeWhys.length > 0, pgCloseWhy: closeWhys, pgComm: comm, pgPermitLine: permitLine,
    pgCloseGo: () => { if (!closeWhys.length && !closed) act.open("close"); },
    pgClosedLine: closed ? tp("Closed {1} by {2}. A follow-up task was written for the person who follows up.", dayOf(c.records.closed!.at), c.records.closed!.name ?? t("unknown")) : "",
    pgFu: c.followUpName ?? t("the follow-up person"), pgFuDue: t("due day unknown"), pgCloseNote: t("Closing moves this job to Paid and adds a follow-up task 30 days out."),
    pgChecks: checks, pgCkCount: tp("{1} of 6 lines done", checks.filter((x) => x.done).length),
    pgStages, pgCamOn: false, pgPunch, pgPunchAdd: () => (writes ? act.open("punch") : act.notice(t("The Owner, an Admin or the General contractor adds punch items."))),
    pgDocsOn: owner || gc, pgDocsDeny: pm || sales, // The rows (and so their links) are built only for a role the Index rule lets open them.
    pgDocs: owner || gc ? [docRow("certificate"), docRow("warranty")] : [],
    pgCertNote: t("The Owner or an Admin generates and sends the certificate and the warranty."),
    pgLaborLine: labor ? tp("Labor warranty: {1}, set in Settings.", c.laborWarranty.display) : t("Labor warranty: not set."), pgSetLink: owner && !labor,
    pgWp, pgWpCount: wpMiss ? tp("{1} entries missing", wpMiss) : t("All there"), pgWpPill: wpMiss ? PILL_OPEN : PILL_OK, pgWpPhoto: false,
    pgExport: notice(t("Exporting the warranty pack is not on this page yet. Nothing was exported.")),
    pgRegGo: () => act.open("reg", { regWhat: "num", f: { num: "" } }), pgRegNo: notice(t("“Not required” is not recorded yet. Nothing was saved.")),
    pgFuOn: !gc, pgFuDeny: gc, pgFuNote: t("The Owner, an Admin, the Project manager and Sales run the customer follow-up."),
    pgCallTitle: t("Call the customer one week after the walk"), pgCallLine: "", pgCallGo: notice(t("A call is not logged on this page yet. Nothing was saved.")),
    pgRevLine: revLine, pgRevGo: () => (owner ? act.open("rev", { f: { text: t("Hi, thank you for having us on your roof. If you have a minute, a short review of the work would help us a lot.") } }) : act.notice(t("The Owner or an Admin hands over the review request."))),
    pgResOff: !(review && review.request && !review.request.result), pgResWhy: resWhy, pgResGo: notice(t("Logging the result is not on this page yet. Nothing was saved.")),
    pgStormOn: stormOn, pgStormLine: stormLine,
    pgStormGo: storm ? () => i.onStorm?.(!storm.watching) : notice(stormWhy),
    pgWatchLabel: addr ? tp("Watch {1} for storms", addr) : t("Watch this address for storms"),
    pgCbRule: cbRule, pgCbLabel: writes ? t("Create a callback…") : t("Ask for a callback…"), pgCbOff: !physical && !warns, pgCbWhy: cbWhy,
    pgCbGo: () => { if (!physical && !warns) return; if (writes) act.open("cb"); else act.notice(t("Ask the Owner or an Admin to create the callback. Nothing was sent.")); },
    pgCbAny: cbs.length > 0, pgCbs: cbs,
    pgLienKnown: !!lien?.known, pgLienUnknown: lien && !lien.known ? lien.label : lien ? "" : t("unknown"), pgLienFile: lien?.known && lien.deadline ? dayText(lien.deadline) : "",
    pgLien: lien?.known ? [{ k: t("Counted from"), v: basisWord }, { k: t("Deadline"), v: t("provisional, until counsel confirms it") }] : [],
    pgWorkAdd: () => act.go(tabHref("payments")), pgLienGo: notice(t("The lien deadline counts from the later of the last work day and the last material delivery. It stays provisional until counsel confirms it.")),
    kitChips: { CLK9: chip("CLK-9", t("Lien deadline"), t("counsel"), "Provisional"), REVIEW: chip("REVIEW", t("Review link"), owners), WWORDING: chip("WWORDING", t("Warranty wording"), owners) },
    // The frame's two buttons: the walkthrough and a punch item, for a person who may write.
    ...(writes ? (() => { const a = frameActions([{ label: t("Record the walkthrough"), popup: "dialog", go: () => act.open("walk") }, { label: t("Add punch item"), popup: "dialog", go: () => act.open("punch") }]); return { kitFrActs: a, kitFrHasActs: a.length > 0 }; })() : { kitFrActs: [], kitFrHasActs: false }),
    // The sheets
    shp: { PGMD: sheetOn("md"), PGWALK: sheetOn("walk"), PG91: sheetOn("rec"), PG92: sheetOn("doc"), PGREV: sheetOn("rev"), PGREG: sheetOn("reg"), PGCLOSE: sheetOn("close") },
    shCloseBtn: act.close, shScrim: act.close,
    pgF: { note: "", when: "", said: "", text: "", num: "", ...F }, pgErr, pgBadA, pgIn, pgStaleOn: false, pgStaleReload: act.reload, pgSaveOff: saveOff, pgSaveLabel: busy ? t("Saving…") : t("Save"), pgOffLine: offLine,
    pgMdName: ui.lineName, pgKinds: [{ label: t("Note"), aria: null, pressed: "true", pick: () => act.field("kind", "Note") }], pgKPhoto: false, pgKFile: false, pgKNote: true, pgPhotoLabel: t("Take a photo"), pgPhotoTake: noop, pgFileName: t("No file chosen"), pgFileIn: noop, pgMdSave: act.save,
    pgWkTitle: tp("Record the walkthrough · {1}", jobNo(head)),
    pgWalkWho: WALK_WHO().map(([k, label]) => ({ label, pressed: (F.who ?? "").split(",").includes(k!) ? "true" : "false",
      pick: () => { const cur = (F.who ?? "").split(",").filter(Boolean); act.field("who", (cur.includes(k!) ? cur.filter((x) => x !== k) : [...cur, k!]).join(",")); } })),
    pgWalkPhoto: notice(t("A photo of the walkthrough is taken from the phone camera, which is not on this page yet. Nothing was saved.")), pgWalkPhotos: t("No photos yet"), pgWalkGc: false, pgRates: [], pgWalkSave: act.save,
    pg91: {
      title: recPaper ? tp("Record paperwork completion · {1}", jobNo(head)) : tp("Record physical completion · {1}", jobNo(head)), fact: recPaper ? t("Paperwork complete") : t("Physical work complete"), label: busy ? t("Recording…") : t("Record"),
      ev: (recPaper ? [t("Completion certificate stored"), t("Warranty stored")] : [tp("{1} of 4 stages have uploaded photos", presentStages.length), t("No punch item is open"), today ? tp("The day the work was finished: {1}", dayText(today)) : t("The day the work was finished: unknown")]).map((x) => ({ t: x })),
    },
    pg91Save: act.save,
    pg92: {
      title: ui.rep ? (certMode ? tp("Replace the completion certificate · {1}", jobNo(head)) : tp("Replace the warranty · {1}", jobNo(head))) : certMode ? tp("Generate the completion certificate · {1}", jobNo(head)) : tp("Generate the warranty · {1}", jobNo(head)), lines: docLines.map(([k, v]) => ({ k, v })),
      sign: certMode ? t("Only the Owner or an Admin signs the certificate for the company.") : "", rep: ui.rep && docStored ? t("This stores a new version. The version on file stays and reads Superseded.") : "",
      href: (owner || gc) && docStored ? `/api/closeout-documents/${encodeURIComponent(docStored.id)}/document.pdf` : tabHref("closeout"), label: busy ? t("Storing…") : ui.rep ? t("Store a new version") : t("Store this copy"),
    },
    pg92Save: act.save,
    pgRvTitle: tp("Draft the review request · {1}", jobNo(head)), pgRvTo: rvTo, pgRevLabel: busy ? t("Handing over…") : t("Hand over"), pgRevSave: act.save,
    pgRg: regWords[ui.regWhat], pgRegSave: act.save,
    pgClTitle: tp("Close the job · {1}", jobNo(head)), pgCloseFacts: closeFacts, pgCloseLabel: busy ? t("Closing…") : t("Close the job"), pgCloseSave: act.save,
    ...kit,
  };
}

const jobNo = (head: Head): string => head.jobNumber;
const address = (head: Head): string | null => (head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null);

