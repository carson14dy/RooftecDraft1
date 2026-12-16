// The Project-Lead page's bag (A29): every value the generated page (app/ui/generated/_pages/Project-Lead.tsx, PageBody and PageAfter, and the project frame it
// draws first) reads, from the job's own data. Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the
// design's logic (once app/ui/legacy/Project-Lead.logic.ts, now the sample board's app/sample/lead-design.ts, pageVals), read and not imported; tests/unit/a29-lead-parity.test.ts holds the two together.
//
// What this bag does that the design does not:
//   * What a person may do comes from the server's `may` block (GET /projects/:id), never from the role here. With no `may` every control is off.
//   * Unknown is not zero and not "none": a fact the response does not carry (roof history, the building draft, storms, a possible duplicate, an opt-out) draws
//     no claim at all, neither a value nor "none". Consent is yes, no (a recorded answer of no) or unknown (never recorded).
//   * A call note the server withheld (an absent `note` key, the General contractor on a job that is not his) is blank, never "No note.".
//   * Names come from the server (`byName`, `changedByName`, `consentRecordedByName`, `soldByName`), never from an id.
//   * Sheets are closed (T3 and T5 open them). Every sheet key exists and is quiet.
//   * Held, each an open item in docs/briefs/a29-lead-screen.md (decisions 1, 5 to 8): changing the lead source (G6), editing a contact (G7), sending a text or
//     an email (the kit's sender is not live), the visit kind and its outcomes (G9), an area-only lead, Sent by and the storm day (G10), Keep separate and
//     lifting an opt-out (G11), speed to lead (G4), "Lead from" for anyone but the Owner or an Admin, and Sales changing the language.
import { LEAD_SOURCES, RETIREMENT_REASONS } from "@rooftec/domain";

import type { MemberRole } from "../../../lib/viewer";
import { frameValues, projectTabHref, todayIn, TRACK, wordOf } from "../../../shell/ProjectFrame";
import type { Entry } from "../../property/values";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord, type JobHead, type Load } from "../overview/data";
import { repinKeys, speedNote } from "./repin-keys";
import { t, tp } from "./words";

// ---------- the live input: GET /projects/:id (server/projects.ts; the A29 engine adds `may`, the names and the seller's name) ----------

export interface MayV {
  manage: boolean;
  consent: boolean;
  /** The engine names this flag `leadFrom` or `leadType`; either is read. */
  leadFrom?: boolean;
  leadType?: boolean;
  language: boolean;
  historyConfirm: boolean;
  movePin: boolean;
  dnc: boolean;
  logCall: boolean;
  bookVisit: boolean;
}
export interface PointV {
  id: string;
  kind: string;
  value: string;
  call: boolean;
  text: boolean;
  email: boolean;
  /** Text is offered only with the person's text consent and while no opt-out is recorded for that person or number on any job of the company. */
  mayText: boolean;
  consentRecordedAt: string | null;
  consentRecordedByName?: string | null;
  /** The record's revision, read by the consent write. */
  revision?: number;
}
export interface ContactV {
  id: string;
  name: string;
  role: string | null;
  is_primary: boolean;
  /** The contact's revision, read by the contact write. */
  revision?: number;
  points: PointV[];
}
/** `note` is absent (not null) when the server withheld it from this reader. */
export interface CallV {
  id: string;
  at: string;
  outcome: string;
  note?: string | null;
  byName?: string | null;
}
export interface AppointmentV {
  id: string;
  starts_at: string;
  ends_at: string | null;
  state: "proposed" | "confirmed" | "cancelled";
  rescheduled_from: string | null;
  cancel_reason: string | null;
  arrived_at?: string | null;
  arrivedByName?: string | null;
  confirm_note?: string | null;
  /** The record's revision, read by every visit write. */
  revision?: number;
}
export interface LanguageChangeV {
  id: string;
  previous: string;
  language: string;
  note?: string | null;
  changedByName?: string | null;
  changedAt: string;
}
/** The job's own row, with what the lead page reads beside it. Every field past `JobHead` is optional: an older server leaves it out and the page draws no claim. */
export interface LeadHead extends JobHead {
  /** The shared Property record the job sits on; the roof history is read from it (GET /api/properties/:id). */
  property_id?: string;
  lead_source_other?: string | null;
  /** The source as the company words it (owner-finish-lead-sources): the key an added source has, and its label from the company's list. */
  leadSourceKey?: string;
  leadSourceLabel?: string;
  sales_language?: "en" | "es";
  inquiry_received_at?: string | null;
  first_contact_at?: string | null;
  retirement_reason?: string | null;
  /** Owner or Admin only. */
  leadFrom?: "company" | "found";
  soldBy?: string | null;
  soldByName?: string | null;
  may?: MayV;
  /** Any contact point of the job may be texted. */
  mayText?: boolean;
  contacts?: ContactV[];
  calls?: CallV[];
  appointments?: AppointmentV[];
  /** The job's encounter outcomes: an `opt_out` here means the customer asked us to stop. */
  outcomes?: { id: string; kind: string }[];
  salesLanguageHistory?: LanguageChangeV[];
}

export interface LeadStep {
  id: string;
  label: string;
  accountable?: string | null;
  next?: string | null;
  due?: string | null;
}
export interface LeadData {
  head: Load<LeadHead>;
  step?: LeadStep | null;
  /** The role's level on each access area (GET /api/me/access); a tab whose area reads "none" is not drawn. null until read. */
  levels?: Record<string, string> | null;
  /** A General contractor only: the job's live assignment is his. Read, not used to hide anything. */
  assignedToMe?: boolean | null;
  /** The property's roof history (GET /api/properties/:id, the same read the property page uses). Absent or "loading" draws nothing; "unavailable" says it could not be read; "denied" draws nothing (the server decided). */
  history?: "loading" | "unavailable" | "denied" | Entry[];
}

/** What the person has chosen on the page (React state in the page). Sheets are closed here. */
export interface UiState {
  moreOpen: boolean;
}
export const NO_UI: UiState = { moreOpen: false };

/** The customer block's edit form (Owner): what is typed, what is wrong, and what its buttons do. The page keeps the state; the tests pass none. */
export interface ContactEditUi {
  open: boolean;
  F: { name: string; phone: string; email: string };
  E: Record<string, string>;
  /** The stale sentence ("" when the contact has not changed under the person). */
  staleText: string;
  setField: (k: "name" | "phone" | "email", v: string) => void;
  go: () => void;
  cancel: () => void;
  save: () => void;
  reload: () => void;
  keep: () => void;
}

/** What the page's controls do (the page wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  toggleMore: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  logCall: () => void;
  bookVisit: () => void;
  confirmVisit: () => void;
  rescheduleVisit: () => void;
  cancelVisit: () => void;
  arriveVisit: () => void;
  /** The Owner's Mark arrived on a visit that was cancelled (the server warns, and an Acknowledge books it again). */
  arriveCancelledVisit: () => void;
  text: () => void;
  changeLeadFrom: () => void;
  changeLanguage: () => void;
  consent: (channel: "call" | "text" | "email") => void;
  doNotContact: () => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = {
  go: noop, retry: noop, toggleMore: noop, menuKey: noop, logCall: noop, bookVisit: noop, confirmVisit: noop, rescheduleVisit: noop, cancelVisit: noop, arriveVisit: noop, arriveCancelledVisit: noop,
  text: noop, changeLeadFrom: noop, changeLanguage: noop, consent: noop, doNotContact: noop,
};

export interface LeadInput {
  jobId: string;
  role: MemberRole;
  timeZone?: string;
  data: LeadData;
  /** The moment to read the clock at; null before the page has mounted (so the server's render and the first client render match). */
  now: Date | null;
  offline: boolean;
  /** When the data on screen was read (the offline "As of" time). */
  asOf?: Date | null;
  ui: UiState;
  act: Actions;
  /** The customer block's edit form; absent where nothing edits (the tests). */
  edit?: ContactEditUi;
  /** The shell's own values (sh* keys). */
  office?: Bag;
}

// ---------- small helpers ----------

const DEFAULT_ZONE = "America/Chicago";
const zoneOf = (z: string | undefined) => {
  try {
    if (!z) return DEFAULT_ZONE;
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return DEFAULT_ZONE;
  }
};
const PLAIN_AVATAR = "background:#ECEEF2;color:#3B4A5A";
const NO_MAY: MayV = { manage: false, consent: false, language: false, historyConfirm: false, movePin: false, dnc: false, logCall: false, bookVisit: false };
const dateOf = (iso: string | null | undefined): Date | null => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** "As of 10:12 am" (the offline time), in the company's zone. "" when there is no time. */
export function asOfText(at: Date | null | undefined, zone?: string): string {
  if (!at || Number.isNaN(at.getTime())) return "";
  const s = new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(zone), hour: "numeric", minute: "2-digit", hour12: true }).format(at).replace(" AM", " am").replace(" PM", " pm");
  return tp("Data shown as of {1}", s);
}
/** "10:12 am". */
export function timeText(iso: string | null | undefined, zone?: string): string {
  const d = dateOf(iso);
  return d ? new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(zone), hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace(" AM", " am").replace(" PM", " pm") : "";
}
/** "Fri Nov 13". */
export function dayWord(iso: string | null | undefined, zone?: string): string {
  const d = dateOf(iso);
  if (!d) return "";
  const z = zoneOf(zone);
  return `${new Intl.DateTimeFormat("en-US", { timeZone: z, weekday: "short" }).format(d)} ${new Intl.DateTimeFormat("en-US", { timeZone: z, month: "short", day: "numeric" }).format(d)}`;
}
/** "Fri Nov 13, 5:10 pm" (the day and the time a thing was recorded; "" when it cannot be read). */
export const stamp = (iso: string | null | undefined, zone?: string): string => (dateOf(iso) ? `${dayWord(iso, zone)}, ${timeText(iso, zone)}` : "");

const OUTCOME: Record<string, string> = { answered: t("Answered"), no_answer: t("No answer"), left_message: t("Left a message"), wrong_number: t("Wrong number"), call_back_requested: t("Call back requested") };
const CONSENT_WORD: Record<string, string> = { yes: t("yes"), no: t("no"), unknown: t("unknown") };
/** Each channel and answer is a whole sentence of its own: a row with a free value this short would match what a person typed. */
const MAY_LABEL: Record<Channel, Record<string, string>> = {
  call: { yes: t("May call: yes"), no: t("May call: no"), unknown: t("May call: unknown") },
  text: { yes: t("May text: yes"), no: t("May text: no"), unknown: t("May text: unknown") },
  email: { yes: t("May email: yes"), no: t("May email: no"), unknown: t("May email: unknown") },
};
const MAY_ARIA: Record<Channel, Record<string, string>> = {
  call: { yes: t("May call, yes. Change it"), no: t("May call, no. Change it"), unknown: t("May call, unknown. Change it") },
  text: { yes: t("May text, yes. Change it"), no: t("May text, no. Change it"), unknown: t("May text, unknown. Change it") },
  email: { yes: t("May email, yes. Change it"), no: t("May email, no. Change it"), unknown: t("May email, unknown. Change it") },
};
type Channel = "call" | "text" | "email";

/** Yes (recorded true), no (recorded false) or unknown (never recorded): an answer that was never given is not a no. */
const consentOf = (p: PointV | null, ch: Channel): "yes" | "no" | "unknown" => (!p ? "unknown" : p[ch] === true ? "yes" : p.consentRecordedAt ? "no" : "unknown");

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  const FIELDS = ["how", "note", "val", "year", "work", "detail", "kind", "given", "says", "q", "srcName"];
  return {
    ...repinKeys(), // A29 T1: the re-pin's holes, all empty until a branch that reads them is given real text
    shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", kitAnch: "", shCloseBtn: noop, shScrim: noop, shMenuKey: noop, shp: {},
    kitFrFull: false, kitStale: false, kitStaleKeep: noop, kitChips: {},
    pgAct: false, pgOff: false, pgOffB: false, pgOwner: false, pgRoOn: false, pgRoT: "", pgRet: false, pgRetT: "", pgRestoreOn: false, pgRestore: noop,
    // lead source, Lead from, Sales language, the history of changes
    pgSrc: "", pgSrcs: [], pgSrcOff: true, pgSrcNote: "", pgSrcIn: noop, pgSrcOther: noop, pgMeasHref: "", pgSrcRo: false, pgSrcRoT: "",
    pgLf: { words: "", can: false, noneOn: false, go: noop }, pgSl: { value: "", can: false, go: noop }, pgLh: { on: false, rows: [] },
    // speed to lead, the send controls, the contact log
    pgSp: { inq: "", first: "", hasFirst: false, waiting: false, none: true, chip: "", hasChip: false, chipCls: "", waitAria: "", callNow: false },
    pgCallNow: noop, pgLogCall: noop, pgCallCaution: "", pgCallCautionOn: false,
    pgTextOff: true, pgTextWhy: "", pgTextWhyOn: false, pgEmailOff: true, pgEmailWhy: "", pgEmailWhyOn: false, pgText: noop, pgEmail: noop,
    pgLock: false, pgLockT: "", pgLogReady: false, pgLogEmpty: false, pgLogLoading: false, pgLogUnav: false, pgLogAsOf: false, pgLogAsOfText: "", pgRetry: noop, pgLog: [],
    // the visit card
    pgV: { has: false, none: true, cancelled: false, kind: "", when: "", sub: "", who: "", moved: "", movedOn: false, past: "", pastOn: false, state: "", stateCls: "kit-pill is-draft", hasState: false,
      box: "pg-vbox", arrivedT: "", arrivedOn: false, startHref: "", canConfirm: false, canResched: false, canCancel: false, canArrive: false, canRecord: false, outcome: "", outcomeOn: false, oldT: "", canBook: false, canArriveCancelled: false },
    pgVConfirm: noop, pgVResched: noop, pgVCancel: noop, pgVArrive: noop, pgVArriveCancelled: noop, pgVRecord: noop, pgBook: noop,
    // customer and consent
    pgCu: { name: "", phone: "", email: "", href: "", link: false, plain: true, canEdit: false, editing: false, readOnly: false, readT: "", own: "", ownOn: false, open: false },
    pgCons: [], pgDnc: false, pgDncT: "", pgCanDnc: false, pgCanLift: false, pgDncGo: noop, pgLiftGo: noop,
    pgEf: { name: "", phone: "", email: "" }, pgEfErr: {}, pgEfBad: { name: "false", phone: "false", email: "false" }, pgEfIn: { name: noop, phone: noop, email: noop }, pgEditGo: noop, pgEditCancel: noop,
    pgEditSave: noop, pgEdStale: false, pgEdReload: noop, pgEdKeep: noop, pgEdOffOn: false,
    // property, draft, roof history, storms, duplicates
    pgPr: { addr: "", noAddr: false, loc: "", mapHref: "", area: false, noArea: false, pinStyle: "", geoDown: false, canAddAddr: false, canMove: false, moving: false, mapAria: "" },
    pgAddAddr: noop, pgMoveGo: noop, pgNudge: [], pgMoveSave: noop, pgMoveCancel: noop, pgMoveOff: false, pgMoveT: "",
    pgDr: { loading: false, unav: false, show: false, none: false, noneT: "", canRefresh: false, label: "" }, pgDraftGo: noop,
    pgHist: [], pgHistNone: false, pgHistAdd: false, pgHistAddGo: noop, pgHistDis: false, pgHistNoChoose: false,
    pgSt: { hit: false, none: false, area: false, mapped: false, map: "", unav: false, loading: false, day: "", canvass: "" },
    pgDup: { on: false, line: "", href: "", open: false, kept: false, keptT: "", merged: false, mergedT: "", canMerge: false, canKeep: false }, pgDupKeep: noop, pgDupMerge: noop,
    // the sheets (closed): the fields, their errors and every sheet's shape
    pgF: Object.fromEntries(FIELDS.map((k) => [k, ""])), pgErr: {}, pgBadA: Object.fromEntries(FIELDS.map((k) => [k, "false"])), pgIn: Object.fromEntries(FIELDS.map((k) => [k, noop])),
    pgMsg: "", pgMsgOn: false, pgLabel: "", pgSaveOff: false, pgOffLine: "", pgStaleReload: noop, pgStaleText: "",
    pgSrcSave: noop, pgLfJob: "", pgLfOpts: [], pgSlOpts: [], pgSlHint: "", pgLfSave: noop, pgSlSave: noop, pgConfHows: [], pgConfWhat: "", pgConfLabel: "", pgConfSave: noop,
    pgConsT: "", pgConsOpts: [], pgConsHint: "", pgConsSave: noop, pgHistKinds: [], pgHistSave: noop, pgAddr: { results: [], has: false, down: false, up: true, picked: "", pickedOn: false },
    pgAddrSave: noop, pgAddrPin: noop,
    // the project frame's own keys
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasActs: false, kitFrHasMore: false, kitFrMoreX: "false",
    kitFrMoreOpen: noop, kitOn: {}, kitFrMore: [], kitFrWhoAv: PLAIN_AVATAR, kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "",
    kitFrCanStrip: false, kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false,
    kitFrFirst: { title: "", text: "" }, kitJobId: "",
  };
}

const shellKeys = (office: Bag | undefined): Bag => Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));
const denied = (title: string, text: string, link: string): Bag => ({ shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link });

/** The page's bag. While the job is read it draws nothing; a job that cannot be opened draws the permission panel. */
export function leadBag(i: LeadInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head } = i.data;
  const word = (s: string) => (s === "denied" ? [t("Permission needed"), t("Your role does not open this job.")] : s === "missing" ? [t("Job not found"), t("This job does not exist, or it belongs to another company.")] : [t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline.")]);
  if (head === "denied" || head === "missing" || head === "unavailable") return { ...base, ...denied(word(head)[0]!, word(head)[1]!, t("Back to Pipeline")) };
  if (head === "loading") return base;
  return { ...base, ...frameOf(i, head), ...loaded(i, head) };
}

function frameOf(i: LeadInput, head: LeadHead): Bag {
  const zone = zoneOf(i.timeZone);
  const levels = i.data.levels ?? null;
  const mayOpen = (tab: string): boolean => (levels ? (levels[tab] ?? "full") !== "none" : tab !== "payments");
  const step = i.data.step ?? { id: "", label: "" };
  const retired = head.status === "retired";
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  return frameValues({
    sample: head.sample === true, jobId: i.jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), sourceLabel(head) ? tp("Source: {1}", sourceLabel(head)) : ""],
    step: { id: retired ? "lost-dead" : step.id, label: retired ? "Lost & Dead" : step.label },
    accountable: step.accountable ?? null, next: step.next ?? null, due: step.due ?? null,
    today: i.now ? todayIn(i.now, zone) : null,
    mayOpen, moreOpen: i.ui.moreOpen, moreToggle: i.act.toggleMore, menuKey: i.act.menuKey, moreItems: [],
  });
}

/** The lead source as words: the frame's one rule (overview/data.ts `headSourceWord`). "" when none is recorded. */
const sourceLabel = (h: LeadHead): string => headSourceWord(h, wordOf);

function loaded(i: LeadInput, h: LeadHead): Bag {
  const { act, offline } = i;
  const zone = zoneOf(i.timeZone);
  const may = h.may ?? NO_MAY;
  const mayLeadFrom = (may.leadType ?? may.leadFrom) === true;
  const owner = i.role === "owner_admin";
  const step = i.data.step?.id ?? "";
  const retired = h.status === "retired" || step === "lost-dead";
  const idx = (id: string) => TRACK.findIndex((x) => x.id === id);
  const past = !retired && idx(step) >= 0 && idx(step) > idx("inspection");
  // The lead is worked (the design's `act`): by whoever the server lets log a call or book a visit on this job. Carson, 2026-12-10: Sales work a job they own,
  // so `manage` alone no longer says it; each control below follows its own flag.
  const works = may.manage || may.logCall === true || may.bookVisit === true;
  const work = works && !retired;
  const pgAct = work && !past;
  const address = h.address_line ? [h.address_line, h.unit].filter(Boolean).join(", ") : "";
  const src = sourceLabel(h);
  const by = (n: string | null | undefined) => n || t("not recorded");

  // ---- Retired, read only, offline
  const reason = h.retirement_reason ? (RETIREMENT_REASONS as Record<string, string>)[h.retirement_reason] ?? wordOf(h.retirement_reason) : "";
  const roT = i.role === "estimator" && !works ? t("Read only. This job is not yours. The Owner, the Project manager and the Sales person who sold it work its leads, calls and visits.") : t("Read only. The Owner, the Project manager and Sales work leads, calls and visits.");
  const out: Bag = {
    shPageOk: true, kitFrFull: true, pgAct, pgOff: offline, pgOffB: work && offline, pgOwner: owner,
    pgRoOn: !works, pgRoT: roT,
    pgRet: retired, pgRetT: tp("Retired {1}. The lead is in Lost & Dead and the Archive.", reason),
    pgAsOfText: tp("{1}. Calls, visits and changes on this lead need a connection. Nothing is saved until you are back online.", asOfText(i.asOf, zone)),
    pgLogAsOf: offline, pgLogAsOfText: asOfText(i.asOf, zone), pgRetry: act.retry,
  };

  // ---- Lead source (changing it after create is held, G6) and Start measuring
  const added = !!h.lead_source && !Object.hasOwn(LEAD_SOURCES, h.lead_source);
  const options = Object.entries(LEAD_SOURCES).filter(([k]) => (k !== "other" || k === h.lead_source) && !(added && k === "other")).map(([v, label]) => ({ v, label: v === h.lead_source && !added ? src : label }));
  if (added) options.push({ v: h.lead_source, label: src });
  Object.assign(out, {
    pgSrc: h.lead_source ?? "", pgSrcs: (src ? [] : [{ v: "", label: t("Choose a source") }]).concat(options), pgSrcOff: true,
    pgSrcNote: src ? tp("Source: {1}", src) : t("Choose where this lead came from. It is required."),
    pgMeasHref: projectTabHref("measure", i.jobId), pgSrcRo: !pgAct, pgSrcRoT: src || t("not chosen"),
  });

  // ---- Lead from (the server sends it to the Owner or an Admin only) and Sales language
  // A found lead whose finder is gone from the company has no name to show: say so, and never "Company lead" for a lead that was found.
  const leadWords = h.leadFrom === undefined ? "" : h.leadFrom === "found" ? (h.soldByName ? tp("Found by {1}", h.soldByName) : t("Found by a former member")) : t("Company lead");
  const seller = !!h.soldBy;
  const lang = h.sales_language === "es" ? t("Spanish") : h.sales_language === "en" ? t("English") : "";
  const langHist = [...(h.salesLanguageHistory ?? [])].sort((a, b) => (a.changedAt < b.changedAt ? 1 : -1));
  Object.assign(out, {
    pgLf: { words: leadWords, can: mayLeadFrom && work && seller, noneOn: mayLeadFrom && work && !seller, go: mayLeadFrom && work && seller && !offline ? act.changeLeadFrom : noop },
    pgSl: { value: lang, can: may.language && work, go: may.language && work && !offline ? act.changeLanguage : noop },
    pgLh: {
      on: langHist.length > 0,
      rows: langHist.map((r) => ({
        text: (r.changedByName ? tp("Sales language changed to {1} by {2}", r.language === "es" ? t("Spanish") : t("English"), r.changedByName) : tp("Sales language changed to {1}", r.language === "es" ? t("Spanish") : t("English"))) + (stamp(r.changedAt, zone) ? ", " + stamp(r.changedAt, zone) : ""),
        why: r.note ? "Note: " + r.note : "",
      })),
    },
  });

  // ---- The people, their consent, and the send controls (text only with consent; sending itself is held)
  const contacts = h.contacts ?? [];
  const primary = contacts.find((c) => c.is_primary) ?? contacts[0] ?? null;
  const point = (kind: string): PointV | null => primary?.points.find((p) => p.kind === kind) ?? null;
  const phone = point("phone");
  const mail = point("email");
  const cons: Record<Channel, "yes" | "no" | "unknown"> = { call: consentOf(phone, "call"), text: consentOf(phone, "text"), email: consentOf(mail, "email") };
  // Text is gated on the primary phone's own answer (the one whose chip is drawn), with the server's job-level flag as the second key.
  const mayText = h.mayText === true && phone?.mayText === true;
  // The General contractor reads the log and the contact block on any job (plan row 282 gives him read on leads, calls and visits); the design's lock is an open item for Carson.
  const can = work && !offline;
  Object.assign(out, {
    pgCallCaution: cons.call !== "yes" ? tp("May call: {1}. A call the customer asked for still goes ahead.", CONSENT_WORD[cons.call]!) : "",
    pgCallCautionOn: cons.call !== "yes" && work,
    pgTextOff: !can || !mayText, pgTextWhy: mayText ? "" : t("Text is off: no consent on file, or the customer opted out"), pgTextWhyOn: !mayText, pgText: can && mayText ? act.text : noop,
    pgEmailOff: true, pgEmailWhy: t("Email is not sent from here yet"), pgEmailWhyOn: true, pgEmail: noop,
    pgCallNow: can && may.logCall ? act.logCall : noop, pgLogCall: can && may.logCall ? act.logCall : noop,
  });
  const optedOut = (h.outcomes ?? []).some((o) => o.kind === "opt_out");
  const custEdit = may.consent && work;
  const editable = (ch: Channel) => custEdit && (ch === "email" ? !!mail : !!phone); // a channel with no point to answer for has nothing to edit
  // Editing the customer is the Owner's (the consent right), on a lead that has a person to edit; a refused write shows the server's sentence.
  const mayEditContact = custEdit && !!primary;
  const ed = i.edit;
  const editingContact = mayEditContact && !!ed?.open;
  if (ed) {
    const bad = (k: string) => (ed.E[k] ? "true" : "false");
    Object.assign(out, {
      pgEf: ed.F, pgEfErr: ed.E, pgEfBad: { name: bad("name"), phone: bad("phone"), email: bad("email") },
      pgEfIn: Object.fromEntries((["name", "phone", "email"] as const).map((k) => [k, (e: { target?: { value?: string } } | string) => ed.setField(k, typeof e === "string" ? e : (e?.target?.value ?? ""))])),
      pgEditGo: mayEditContact && !offline ? ed.go : noop, pgEditCancel: ed.cancel, pgEditSave: editingContact && !offline ? ed.save : noop,
      pgEdStale: editingContact && !!ed.staleText, pgStaleText: ed.staleText, pgEdReload: ed.reload, pgEdKeep: ed.keep, pgEdOffOn: editingContact && offline,
    });
  }
  const howWe = (p: PointV | null) =>
    p?.consentRecordedAt ? (p.consentRecordedByName ? tp("How we know: recorded by {1}, {2}", p.consentRecordedByName, dayWord(p.consentRecordedAt, zone)) : tp("How we know: recorded {1}", dayWord(p.consentRecordedAt, zone))) : t("How we know: not recorded");
  Object.assign(out, {
    pgCu: {
      name: primary?.name ?? t("Not named yet"), phone: phone?.value ?? t("no phone on file"), email: mail?.value ?? t("no email on file"), href: "", link: false, plain: true,
      canEdit: mayEditContact && !editingContact, editing: editingContact, readOnly: !mayEditContact, readT: t("The Owner changes these."), own: "", ownOn: false, open: true,
    },
    pgCons: (["call", "text", "email"] as const).map((ch) => ({
      ch, label: MAY_LABEL[ch][cons[ch]]!, how: howWe(ch === "email" ? mail : phone), cls: "pg-cons is-" + cons[ch], ed: editable(ch), ro: !editable(ch),
      aria: MAY_ARIA[ch][cons[ch]]!, off: !can || !editable(ch), go: can && editable(ch) ? () => act.consent(ch) : noop,
    })),
    pgCanDnc: may.dnc && !retired && !optedOut, pgDncGo: !offline && may.dnc && !retired && !optedOut ? act.doNotContact : noop,
  });

  // ---- The contact log (newest first): the General contractor's lock on a job that is not his
  const callRows = [...(h.calls ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1)).map((c) => {
    const outcome = OUTCOME[c.outcome] ?? wordOf(c.outcome);
    return {
      when: stamp(c.at, zone), outcome, dir: t("Call"), note: "note" in c ? c.note || t("No note.") : "", who: by(c.byName),
      cls: "kit-pill" + (/Answered/.test(outcome) ? " is-sent" : /No answer|Wrong/.test(outcome) ? " is-held-back" : " is-draft"),
    };
  });
  Object.assign(out, {
    pgLock: false, pgLockT: t("Contact details for customers on your own jobs, read only."),
    pgLogReady: callRows.length > 0, pgLogEmpty: callRows.length === 0, pgLog: callRows,
  });

  // ---- First contact (speed to lead, the timer and its result, is held: G4)
  const inq = stamp(h.inquiry_received_at, zone);
  const first = stamp(h.first_contact_at, zone);
  Object.assign(out, { pgSp: { inq: inq || t("not recorded"), first, hasFirst: !!first, waiting: false, none: !first, chip: "", hasChip: false, chipCls: "kit-pill is-sent", waitAria: "", callNow: false }, pgSpNote: speedNote(zone) });

  // ---- The visit card (the visit's kind and outcomes are held: G9)
  const visits = [...(h.appointments ?? [])].sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
  const cur = [...visits].reverse().find((a) => a.state !== "cancelled") ?? null;
  const gone = cur ? null : [...visits].reverse().find((a) => a.state === "cancelled") ?? null;
  const whenOf = (a: AppointmentV) => (a.ends_at ? tp("{1} to {2}", stamp(a.starts_at, zone), timeText(a.ends_at, zone)) : stamp(a.starts_at, zone));
  const from = cur?.rescheduled_from ? visits.find((a) => a.id === cur.rescheduled_from) ?? null : null;
  const arrived = cur?.arrived_at ? tp("Arrived on site at {1}", timeText(cur.arrived_at, zone)) : "";
  const stateWord = !cur ? "" : arrived ? t("Arrived") : cur.state === "confirmed" ? t("Confirmed") : t("Proposed");
  const today = !!cur && !!i.now && todayIn(i.now, zone) === todayIn(new Date(cur.starts_at), zone);
  const visitOpen = work && may.bookVisit && !!cur && !arrived;
  // Carson, 2026-12-16: nothing is blocked for the Owner. A visit that arrived can still be moved or cancelled, and a cancelled one can still be marked arrived: the
  // server answers 409 acknowledge_required and the page shows the warning with its Acknowledge. Others keep the design's controls.
  const ownerWarns = work && may.bookVisit && owner;
  const noteQuote = cur?.confirm_note ? ` · “${cur.confirm_note}”` : "";
  Object.assign(out, {
    pgV: {
      has: !!cur, none: !cur, cancelled: !!gone, kind: t("Visit"), when: cur ? whenOf(cur) : "",
      sub: cur ? (cur.state === "confirmed" ? t("Confirmed: how not noted") + noteQuote : t("Proposed, not confirmed yet")) : gone ? tp("Visit cancelled: {1}", gone.cancel_reason ?? t("no reason given")) : "",
      who: "", moved: from ? tp("Visit moved from {1}", whenOf(from)) : "", movedOn: !!from, past: "", pastOn: false, state: stateWord,
      stateCls: "kit-pill" + (stateWord === t("Confirmed") || stateWord === t("Arrived") ? " is-sent" : " is-draft"), hasState: !!cur,
      box: "pg-vbox" + (stateWord === t("Proposed") ? " is-prop" : ""), arrivedT: arrived, arrivedOn: !!arrived, startHref: projectTabHref("measure", i.jobId),
      canConfirm: visitOpen && cur!.state === "proposed", canResched: visitOpen || (ownerWarns && !!cur), canCancel: visitOpen || (ownerWarns && !!cur), canArrive: visitOpen && today && cur!.state === "confirmed", canRecord: false,
      outcome: "", outcomeOn: false, oldT: gone ? whenOf(gone) : "", canBook: work && may.bookVisit, canArriveCancelled: ownerWarns && !!gone,
    },
    pgVConfirm: can ? act.confirmVisit : noop, pgVResched: can ? act.rescheduleVisit : noop, pgVCancel: can ? act.cancelVisit : noop, pgVArrive: can ? act.arriveVisit : noop, pgVArriveCancelled: can ? act.arriveCancelledVisit : noop,
    pgBook: can && may.bookVisit ? act.bookVisit : noop,
  });

  // ---- The property: its address and the map. The point's source, the building draft, the roof history, storms and a possible duplicate are not in the
  // response, so none of them is claimed (not even "none"); the storm card points to the map.
  Object.assign(out, {
    pgPr: {
      addr: address || t("No address yet"), noAddr: !address, loc: address ? t("Location: open the map for the point") : t("No address yet. Open the map for the point."), mapHref: "/maps", area: false, noArea: !!address,
      pinStyle: "transform:translate(0px,0px)", geoDown: false, canAddAddr: false, canMove: false, moving: false,
      mapAria: tp("Map of {1}: pin at the property. Open on the map for the full view", address || t("this lead")),
    },
    pgSt: { hit: false, none: false, area: false, mapped: true, map: "/maps", unav: false, loading: false, day: "", canvass: "" },
  });
  // ---- Roof history: the property's own entries (contractor-entered and permit-derived), read from the property. Unknown is not none: a read that is
  // loading, refused or failed never says "No roof history entered". Adding and choosing a source are done on the property page, so both lead there.
  Object.assign(out, roofHistory(i, h, pgAct));
  return out;
}

const SEE_PROPERTY = (id: string) => `/properties/${id}`;
function roofHistory(i: LeadInput, h: LeadHead, pgAct: boolean): Bag {
  const read = i.data.history;
  const page = h.property_id ? SEE_PROPERTY(h.property_id) : "";
  if (read === "unavailable") {
    return { pgHist: [{ line: t("Roof history could not be read right now."), src: "", by: "", dis: false, chosenOn: false, chosenT: "", canChoose: false, aria: "", choose: noop }] };
  }
  if (!Array.isArray(read)) return {};
  const may = h.may?.historyConfirm === true && !i.offline && !!page;
  const rows = read.map((e) => {
    const disagree = e.sources.length > 1 && !e.selected_source_id;
    const year = (e.year ?? "").trim() || t("Date unknown");
    const picked = e.sources.find((s) => s.id === e.selected_source_id);
    const line = [year, e.work, e.detail].filter(Boolean).join(" · ");
    return {
      line,
      src: e.sources.map((s) => [s.kind, tp("Source given by {1}", s.givenBy), s.claim ? `\u201c${s.claim}\u201d` : ""].filter(Boolean).join(" · ")).join("; "),
      by: "",
      dis: disagree, chosenOn: !!picked, chosenT: picked ? tp("Chosen source: {1}. {2}", picked.kind, e.selection_reason ?? "").trim() : "",
      canChoose: disagree && may, aria: tp("Choose this one: {1}, {2}", year, e.work),
      choose: () => i.act.go(page),
    };
  });
  const dis = rows.some((r) => r.dis);
  return { pgHist: rows, pgHistNone: rows.length === 0, pgHistDis: dis, pgHistNoChoose: dis && !may, pgHistAdd: pgAct && !!page, pgHistAddGo: () => i.act.go(page) };
}
