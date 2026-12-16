// The Measure tab's page bag (A30): every value the generated page (app/ui/generated/_pages/Project-Measure.tsx, PageBody and PageAfter, and the project frame it
// draws first) reads, from the job's own data. Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the
// design's logic (once app/ui/legacy/Project-Measure.logic.ts, now the sample board's app/sample/measure-design.ts, pageVals), read and not imported; tests/unit/a30-measure-parity.test.ts holds the two together.
//
// What this bag does that the design does not:
//   * It never computes or adds money. A price, a total and a materials total are the server's strings; a price the server leaves out is a column that is
//     not drawn. Squares are added as whole hundredths (they are not money), and a total of squares with no known part reads "unknown", never "0.00".
//   * What a person may do comes from `may` (the server decides it from the role, the assignment and the lock), never from the role here. With no `may` every
//     control is off. With no `locked` the job is read as unlocked.
//   * Only a measured or entered value is priced: a section with only a draft area shows the draft beside, and its price cell reads unknown.
//   * Sheets are closed (T3 and T4 open them). Every sheet key exists and is quiet.
//   * Held (an open item, not drawn): leaving a structure out of scope, the inspection document link, photos of a section.
import { STEEP_FROM_RISE } from "@rooftec/domain";
import type { MemberRole } from "../../../lib/viewer";
import { settingChip } from "../../../kit/SettingChip";
import { frameActions, frameTab, frameValues, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord, type JobHead, type Load } from "../overview/data";
import { fileValueText, momentText } from "../overview/bag";
import { repinKeys } from "./repin-keys";
import { t, tp } from "./words";

// ---------- the live input: GET /projects/:id/inspection (server/inspection.ts; its measure part is server/measurements.ts measurementsView) ----------

export type Maybe<T> = { known: true; value: T } | { known: false; reason: string };
/** A formatted amount ("$6,808.00") or unknown with its reason. The client never adds money. */
export type Money = Maybe<string>;
type PitchText = { exact: string | number | null; low: string | number | null; high: string | number | null; highInclusive: boolean | null };

export interface MeasurementV {
  id: string;
  kind: string;
  value: string | null;
  display: string;
  method: string;
  label: "measured" | "entered";
  source: string;
  /** A typed report total that already includes waste (P10): a correction or retraction of it sends this on, or the server stores it as a net area. */
  includesWaste: boolean;
  retracted: boolean;
  measuredAt: string;
  recordedByName: string | null;
  recordedAt: string;
}
export interface ChainV {
  current: Maybe<MeasurementV>;
  headId: string | null;
  versions: number;
}
export interface SectionV {
  id: string;
  structureId: string;
  name: string;
  /** The record's revision: a PATCH of the section sends it (invariant 7). */
  revision?: number;
  pitchText: PitchText;
  pitchLabel: "measured" | "entered" | null;
  pitchSource?: string | null;
  eaveOverhangIn?: string | number | null;
  stories: number | null;
  layers: number | null;
  system: string | null;
  excluded: boolean;
  exclusionReason: string | null;
  roofArea: ChainV;
  planArea: ChainV;
  draft: { value: string; label: string; source: string; producedAt: string } | null;
  scope: { kind: "in-scope" } | { kind: "excluded"; reason: string } | { kind: "unsupported"; system: string | null };
  area: { squares: Maybe<string>; method: string | null; exactSqFt: string | null };
  slopeFactor: Maybe<string>;
  twoMode: { fromFootprint: Maybe<string>; difference: Maybe<string>; differencePercent: Maybe<string>; agrees: Maybe<boolean> } | null;
  draftBeside: { draft: string | null; measured: Maybe<string>; difference: Maybe<string> };
}
export interface StructureV {
  id: string;
  name: string;
  kind: string;
  revision?: number;
  edges: Record<string, ChainV>;
  counts: Record<string, ChainV>;
  sections: SectionV[];
}
export interface WarningV {
  code: string;
  constant: string | null;
  sectionId?: string;
  structureId?: string;
  message: string;
}
export interface PhotoRef {
  linkId: string;
  photoId: string;
  stage: string;
  state: string;
}
interface Rec {
  id: string;
  createdByName: string | null;
  createdAt: string;
}
export interface AnswerRec extends Rec {
  line: string;
  answer: string;
  note: string | null;
}
export interface ChecklistV {
  line: string;
  label: string;
  answer: Maybe<AnswerRec>;
  history: AnswerRec[];
  photos: PhotoRef[];
}
export interface FindingV {
  current: Rec & { kind: string; note: string; retracted: boolean };
  history: unknown[];
  photos: PhotoRef[];
}
export interface HiddenRec extends Rec {
  what: string;
  sectionId: string | null;
  sheets: number | null;
  note: string | null;
  photos: PhotoRef[];
}
export interface TakeoffLineV {
  id: string;
  structureId: string;
  name: string;
  scope: { kind: string };
  area: unknown;
  draftBeside: unknown;
  /** Present only for a reader of the job's amounts. */
  customerPrice?: { cash: Money; insurance: Money } | { known: false; reason: string };
}
export interface MaterialV {
  key: string;
  label: string;
  basis: "area" | "linear" | "count";
  quantity: Maybe<{ net: string; withWaste: string; exactUnits: string; units: string; warnings: string[] }>;
  /** `price` and `extended` are present only for a reader of supplier prices. */
  price?: { state: "missing" | "unavailable" | "current" | "stale" | "freshness-unknown"; unitPrice?: string; reason?: string; ageHours?: string; reasons?: string[] } | null;
  extended?: Money;
}
/** The engine contract the screen codes against (docs/briefs/a30-measure-screen.md, "Engine contract for the screen"). The engine PR adds them. */
export interface LockedV {
  versionNumber: number;
  acceptedAt: string;
  /** pitch is text as the server writes it ("6.00/12", or "a-b/12" for a range). A section's customerPrice is the takeoff line's shape: cash and insurance, or unknown. */
  /** `scope` "out" is a section left out of the scope: shown on the card, never added to its totals. Missing reads as in. */
  sections: Array<{ id: string; structureId: string; name: string; scope?: "in" | "out"; pitch: Maybe<string>; squares: Maybe<string>; /** How the area was measured: the area chain's method ("sloped_area_on_roof", "typed_report_total", "footprint", "studio_model_total"). Missing reads as no method word. */ method?: string | null; customerPrice?: { cash: Money; insurance: Money } | { known: false; reason: string } }>;
  total?: { customerPrice: Money };
}
export interface MayV {
  editMeasure: boolean;
  recordInspection: boolean;
  linkPhoto: boolean;
  reportHidden: boolean;
  setWaste: boolean;
}
export interface InspectionBody {
  measure: { project?: { propertyId: string }; structures: StructureV[]; warnings: WarningV[] };
  checklist: ChecklistV[];
  findings: FindingV[];
  hiddenCondition: { current: Maybe<HiddenRec>; history: HiddenRec[] };
  waste: { current: Maybe<{ percent: string; reason: string; createdByName: string | null; createdAt: string }>; history: unknown[] };
  takeoff: { complete: boolean; lines: TakeoffLineV[]; total?: { customerPrice: { cash: Money; insurance: Money; scope?: string } }; waste?: { source: "job" | "company"; known: boolean; percent?: string; reason?: string }; materials: MaterialV[]; materialsTotal?: Money; warnings: WarningV[] };
  /** null while the job has no accepted version (A30 engine contract). Absent reads as null. */
  locked?: LockedV | null;
  may?: MayV;
}

/** The frame's facts the way A28's overview bag takes them: the step now, who is accountable, the next action. */
export interface MeasureStep {
  id: string;
  label: string;
  accountable?: string | null;
  next?: string | null;
  due?: string | null;
}

export interface MeasureData {
  head: Load<JobHead>;
  inspection: Load<InspectionBody>;
  step?: MeasureStep | null;
  /** The role's level on each access area (GET /api/me/access); a tab whose area reads "none" is not drawn. null until read. */
  levels?: Record<string, string> | null;
  /** The role may list the job's photos (GET /api/projects/:id/overview, canListPhotos: the server's answer for GET /projects/:id/photos). Unread or false draws no Add photo. */
  canListPhotos?: boolean;
}

/** What the person has chosen on the page (React state in the page). Sheets are closed here. */
export interface UiState {
  warnOpen: boolean;
}
export const NO_UI: UiState = { warnOpen: true };

/** What the page's controls do (the page wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  addSection: (structureId?: string) => void;
  addStructure: () => void;
  editSection: (id: string) => void;
  rowMenu: (id: string) => void;
  answer: (line: string, answer: string) => void;
  note: (line: string) => void;
  addFinding: () => void;
  editEdges: () => void;
  setWaste: () => void;
  fix: (sectionId: string | null, floor: boolean) => void;
  photos: (photoIds: string[]) => void;
  camera: (target: string) => void;
  reportHidden: () => void;
  toggleWarn: () => void;
  openSetting: (id: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = {
  go: noop, addSection: noop, addStructure: noop, editSection: noop, rowMenu: noop, answer: noop, note: noop, addFinding: noop, editEdges: noop, setWaste: noop,
  fix: noop, photos: noop, camera: noop, reportHidden: noop, toggleWarn: noop, openSetting: noop, retry: noop, menuKey: noop,
};

export interface MeasureInput {
  jobId: string;
  role: MemberRole;
  timeZone?: string;
  data: MeasureData;
  /** The moment to read the clock at; null before the page has mounted. */
  now: Date | null;
  offline: boolean;
  /** When the data on screen was read (the offline "As of" time). */
  asOf?: Date | null;
  ui: UiState;
  act: Actions;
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
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const words = (code: string) => code.replaceAll("_", " ").replaceAll("-", " ");

/** "As of 10:12 am" (the offline time), in the company's zone. "" when there is no time. */
export function asOfText(at: Date | null | undefined, zone?: string): string {
  if (!at || Number.isNaN(at.getTime())) return "";
  const s = new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(zone), hour: "numeric", minute: "2-digit", hour12: true }).format(at).replace(" AM", " am").replace(" PM", " pm");
  return `As of ${s}`;
}

/** "Fri Nov 6": the day a value was recorded, in the company's zone ("" when it cannot be read). */
export function dayWord(iso: string | null | undefined, zone?: string): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const z = zoneOf(zone);
  const wk = new Intl.DateTimeFormat("en-US", { timeZone: z, weekday: "short" }).format(d);
  const md = new Intl.DateTimeFormat("en-US", { timeZone: z, month: "short", day: "numeric" }).format(d);
  return `${wk} ${md}`;
}

/** Squares as text ("18.40") to whole hundredths, or null when it is not a plain number. Sums are made on these, never on floats. */
export function hundredths(s: string | null | undefined): number | null {
  const m = s == null ? null : /^(\d+)(?:\.(\d{1,2}))?$/.exec(s.trim());
  return m ? Number(m[1]) * 100 + Number(((m[2] ?? "") + "00").slice(0, 2)) : null;
}
export const fromHundredths = (n: number): string => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;

/** A rise as the page writes it: "7" and "7.5" read "7.00" and "7.50"; nothing is rounded. */
export function riseText(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  const [a = "", b = ""] = String(v).split(".");
  return `${a}.${(b + "00").slice(0, 2)}`;
}
const riseHundredths = (v: string | number | null | undefined): number | null => hundredths(riseText(v));
/** The rise from which a roof counts as steep, in hundredths (LAB-2, docs/spec/constants.md, through the client constants). */
const STEEP = hundredths(STEEP_FROM_RISE) ?? Number.POSITIVE_INFINITY;

/** The section's pitch text ("7.00/12", "6.00 to 8.00/12") or "unknown". */
export function pitchOf(p: PitchText): string {
  if (p.exact !== null && p.exact !== undefined && String(p.exact) !== "") return `${riseText(p.exact)}/12`;
  if (p.low !== null && p.low !== undefined && p.high !== null && p.high !== undefined) return `${riseText(p.low)} to ${riseText(p.high)}/12`;
  return t("unknown");
}
const hasPitch = (p: PitchText) => pitchOf(p) !== t("unknown");

const STRUCT_KIND: Record<string, string> = { house: t("House"), detached_garage: t("Detached garage"), other: t("Other") };
const SYSTEM_WORD: Record<string, string> = { asphalt_shingle: t("asphalt shingle"), low_slope: t("low slope"), metal: t("metal"), other: t("other") };
const METHOD_WORD: Record<string, string> = { sloped_area_on_roof: t("Sloped area on the roof"), typed_report_total: t("Typed from a report"), footprint: t("Footprint") };
export const ANSWER_WORD: Record<string, string> = { ok: t("OK"), issue: t("Issue"), not_inspected: t("Not inspected") };
export const FINDING_WORD: Record<string, string> = { pre_existing_damage: t("Pre-existing damage"), access_limitation: t("Access limitation") };
export const HIDDEN_WORD: Record<string, string> = { soft_decking: t("Soft decking"), extra_layer: t("Extra layer"), other: t("Other") };
const EDGES: ReadonlyArray<readonly [string, string]> = [["eave", t("Eaves")], ["rake", t("Rakes")], ["hip", t("Hips")], ["ridge", t("Ridges")], ["valley", t("Valleys")]];
const COUNTS: ReadonlyArray<readonly [string, string]> = [["roof_vent", t("Vents")], ["pipe_boot", t("Pipe boots")]];
/** What each recipe line is driven by (the recipe, packages/domain/src/recipe.ts; the view carries the basis only). */
const DRIVER: Record<string, string> = {
  shingles: t("squares"), starter: t("eaves and rakes"), hip_ridge: t("ridge and hip"), underlayment: t("squares"), ice_water: t("eaves and valleys"),
  drip_edge: t("eaves and rakes"), vents: t("vents"), pipe_boots: t("pipe boots"), fasteners: t("squares"),
};
const NET_UNIT: Record<string, string> = { area: t("sq"), linear: t("ft"), count: "" };
const LINES_TOTAL = 6;
const NO_MAY: MayV = { editMeasure: false, recordInspection: false, linkPhoto: false, reportHidden: false, setWaste: false };

const FIELDS = ["line", "name", "rise", "rise2", "sqft", "eave", "stories", "layers", "system", "note", "why", "val", "kind", "field", "struct",
  "eavesFt", "eavesIn", "rakesFt", "rakesIn", "ridgeFt", "ridgeIn", "valleysFt", "valleysIn", "vents", "boots", "what", "other", "n", "where"] as const;

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  return {
    ...repinKeys(), // A30 T1: pgAsOfText and pgStaleText, both empty until filled
    shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", kitAnch: "", shCloseBtn: noop, shScrim: noop, shMenuKey: noop, shp: {},
    kitFrFull: false, kitStale: false, kitStaleKeep: noop, kitChips: {},
    pgEmptyNote: "", pgEmptyOn: false, pgLock: false, pgLiveCards: false, pgP: "", pgOffline: false, pgOnline: true, pgOwner: false, pgNotGc: true, pgGc: false, pgGridCls: "pg-grid",
    // locked
    pgLockFind: "", pgLockLine: "", pgLockRows: [], pgLockMoney: false, pgLockTotal: "", pgLockPrice: "", pgLockCo: false, pgLockCoHref: "", pgLockQHref: "", pgLockQT: "",
    pgHcNone: true, pgHcOn: false, pgHcWhat: "", pgHcText: "", pgHcBy: "", pgHcCan: false, pgLockPhT: "", pgLockPhOn: false, pgLockPhotos: noop, pgLockCam: noop, pgHcGo: noop,
    // the sections
    pgFind: "", pgFindCls: "pg-find", pgCk: [], pgCkDone: "", pgCkBy: "", pgCkOff: false, pgCanAnswer: false, pgReadAnswer: true, pgCanCam: false, pgFinds: [], pgFindNone: true, pgFindGo: noop,
    pgCkPhOn: false, pgCkPhNone: true, pgCkPhotos: "", pgAllPhotos: noop, pgExportOn: false, pgExportHref: "", pgWarnN: "", pgWarnHas: false, pgWarnTog: noop, pgWarnTogT: "", pgWarnNone: true,
    pgWarnList: false, pgWarnX: "true", pgWarns: [], pgTwOn: false, pgTwNone: true, pgTwSec: "", pgTwA: "", pgTwB: "", pgTwBsub: "", pgTwAw: "", pgTwBw: "", pgTwD: "", pgTwTol: false, pgTwJ: false, pgTwJudge: "",
    pgAsOf: false, pgSecAddOn: false, pgSecBtns: false, pgAddSec: noop, pgAddStr: noop, pgPnReady: false, pgColDraft: true, pgColDiff: false, pgColPrice: false, pgColAct: false, pgRows: [],
    pgTotSub: "", pgTotDraft: "", pgTotSq: "", pgTotPrice: "", pgTotKnown: false, pgTotKnownT: "", pgPnFirst: false, pgPnFirstT: "", pgPnFirstS: "", pgPnFirstAdd: false, pgPnLoad: false, pgPnUnav: false, pgPnRetry: noop,
    pgEdgesOn: true, pgEditOn: false, pgEdgeGo: noop, pgEdgeCards: [], pgEdgeMeta: "", pgWasteNone: true, pgWasteOn: false, pgWasteT: "", pgWasteChip: {}, pgWasteBtn: false, pgWasteGo: noop, pgWasteBtnT: "",
    pgTkState: false, pgTkCost: false, pgTk: [], pgTkTotal: "", pgTkKnown: false, pgTkKnownT: "", pgTkMeta: "", pgReadyOn: false, pgReadyCls: "pg-rt", pgReadyT: "", pgReady: false, pgNotReady: true, pgQuoteHref: "",
    // the sheets (closed): the fields, their errors and every sheet's shape
    pgF: Object.fromEntries(FIELDS.map((k) => [k, ""])), pgErr: {}, pgBadA: Object.fromEntries(FIELDS.map((k) => [k, "false"])), pgIn: Object.fromEntries(FIELDS.map((k) => [k, noop])),
    pgMsg: "", pgMsgOn: false, pgLabel: "", pgSaveOff: false, pgOffLine: "", pgStaleReload: noop,
    pgSec: { title: "", isEdit: false, structs: [], pmodes: [], range: false, hint: "", hintCls: "kit-p kit-muted", hows: [], areas: [], foot: false, areaLab: "", traced: [], sqT: "", corr: false, corrT: "", label: "" },
    pgRm: { on: false, name: "", items: [] }, pgCor: { name: "", fields: [], isSq: false, isPitch: false, cur: "", pmodes: [], range: false, label: "", retLabel: "" },
    pgStrKinds: [], pgEdgeHows: [], pgEdgeRows: [], pgFindKinds: [], pgHcWhats: [], pgHcWheres: [], pgHcOther: false, pgHcWas: "", pgHcPhT: "", pgHcPhoto: noop,
    pgSecSave: noop, pgCorSave: noop, pgRetSave: noop, pgStrSave: noop, pgEdgeSave: noop, pgFindSave: noop, pgNoteSave: noop, pgHcSave: noop,
    // the project frame's own keys
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasActs: false, kitFrHasMore: false, kitFrMoreX: "false",
    kitFrMoreOpen: noop, kitOn: {}, kitFrMore: [], kitFrWhoAv: PLAIN_AVATAR, kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "",
    kitFrCanStrip: false, kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false,
    kitFrFirst: { title: "", text: "" }, kitJobId: "",
  };
}

const shellKeys = (office: Bag | undefined): Bag => Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));
const denied = (title: string, text: string, link: string): Bag => ({ shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link });

/** The page's bag. While the job is read it draws nothing; a job that cannot be opened draws the permission panel; the sections' own states are the panel's. */
export function measureBag(i: MeasureInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head, inspection } = i.data;
  const word = (s: string) => (s === "denied" ? [t("Permission needed"), t("Your role does not open this job.")] : s === "missing" ? [t("Job not found"), t("This job does not exist, or it belongs to another company.")] : [t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline.")]);
  const said = [head, inspection].find((s) => s === "denied" || s === "missing");
  if (said === "denied" || said === "missing") return { ...base, ...denied(word(said)[0]!, word(said)[1]!, t("Back to Pipeline")) };
  if (head === "unavailable") return { ...base, ...denied(word("unavailable")[0]!, word("unavailable")[1]!, t("Back to Pipeline")) };
  if (head === "loading" || head === "denied" || head === "missing") return base;
  const frame = frameOf(i, head);
  // The sections table's own states: loading, or cannot be shown (not the same as none).
  if (inspection === "loading") return { ...base, ...frame, shPageOk: true, kitFrFull: true, pgLiveCards: true, pgP: head.jobNumber, pgPnLoad: true, pgAsOf: i.offline, pgAsOfText: asOfText(i.asOf, i.timeZone), pgOnline: !i.offline, pgOffline: i.offline };
  if (inspection === "unavailable") return { ...base, ...frame, shPageOk: true, kitFrFull: true, pgLiveCards: true, pgP: head.jobNumber, pgPnUnav: true, pgPnRetry: i.act.retry, pgFind: t("Sections cannot be shown right now."), pgReadyOn: false, pgOnline: !i.offline, pgOffline: i.offline };
  if (inspection === "denied" || inspection === "missing") return base;
  return { ...base, ...frame, ...loaded(i, head, inspection) };
}

/** The cash price of a section's line: the server's plain dollars ("8140.00") as "$8,140.00", or unknown. */
function cashOf(cp: NonNullable<TakeoffLineV["customerPrice"]>): string {
  const c = "cash" in cp ? cp.cash : null;
  return c && c.known ? fileValueText(c.value) : t("unknown");
}

function frameOf(i: MeasureInput, head: JobHead): Bag {
  const zone = zoneOf(i.timeZone);
  const levels = i.data.levels ?? null;
  const mayOpen = (tab: string): boolean => (levels ? (levels[tab] ?? "full") !== "none" : tab !== "payments");
  const step = i.data.step ?? { id: "", label: "" };
  const retired = head.status === "retired";
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const frame = frameValues({
    sample: head.sample === true, jobId: i.jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: retired ? "lost-dead" : step.id, label: retired ? "Lost & Dead" : step.label },
    accountable: step.accountable ?? null, next: step.next ?? null, due: step.due ?? null,
    today: i.now ? todayIn(i.now, zone) : null,
    mayOpen, moreOpen: false, moreToggle: noop, menuKey: i.act.menuKey, moreItems: [],
  });
  // frameValues draws the Overview as the current tab; this page is the Measure tab.
  return {
    ...frame,
    kitFrCrumbTab: JOB_TABS.find(([k]) => k === "measure")![1],
    kitFrTabsList: JOB_TABS.filter(([k]) => mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: projectTabHref(k, i.jobId) }, "measure", [])),
  };
}

function loaded(i: MeasureInput, head: JobHead, b: InspectionBody): Bag {
  const { role, act, ui, offline } = { role: i.role, act: i.act, ui: i.ui, offline: i.offline };
  const owner = role === "owner_admin";
  const gc = role === "general_contractor";
  const zone = zoneOf(i.timeZone);
  const may = b.may ?? NO_MAY;
  const locked = b.locked ?? null;
  const jobNumber = head.jobNumber;
  const levels = i.data.levels ?? null;
  const mayOpen = (tab: string): boolean => (levels ? (levels[tab] ?? "full") !== "none" : tab !== "payments");
  const edit = may.editMeasure && !locked;
  const answer = may.recordInspection && !locked;
  // Add photo and the picker draw only where the viewer can list the job's photos as well as link one (Carson, 2026-12-10: the Project manager and Sales on their own jobs may list; server-decided).
  const link = may.linkPhoto && i.data.canListPhotos === true;
  const by = (n: string | null | undefined) => n || t("not recorded");

  const common: Bag = {
    shPageOk: true, kitFrFull: true, pgP: jobNumber, pgOwner: owner, pgNotGc: !gc, pgGc: gc, pgOffline: offline, pgOnline: !offline, pgGridCls: "pg-grid" + (gc ? " is-one" : ""),
    pgAsOf: offline, pgAsOfText: asOfText(i.asOf, i.timeZone),
    kitChips: {
      QTY3: settingChip({ id: "QTY-3", name: t("Bundles (waste factor)"), who: "Carson", status: "Unset" }, false, () => act.openSetting("QTY-3")),
      QTY6: settingChip({ id: "QTY-6", name: t("Two-way measurement tolerance"), who: "Carson", status: "Unset" }, false, () => act.openSetting("QTY-6")),
      PRC3: settingChip({ id: "PRC-3", name: t("Pitch add-on"), who: "Carson", status: "Unset" }, false, () => act.openSetting("PRC-3")),
    },
    pgPnRetry: act.retry, pgLabel: t("Save"), pgSaveOff: offline,
  };

  // ---------- locked: the pinned measurements of the accepted version, no edit controls ----------
  if (locked) {
    const left = (s: LockedV["sections"][number]) => s.scope === "out";
    // A section left out of the scope is named on the card and read "not in this scope" (as the board's section rows do); it is not in the totals.
    const rows = locked.sections.map((s) => ({
      name: s.name,
      pitch: !s.pitch.known ? t("unknown") : s.pitch.value.includes("/") ? s.pitch.value : `${riseText(s.pitch.value)}/12`,
      sq: left(s) ? t("not in this scope") : s.squares.known ? s.squares.value : t("unknown"),
      // Sample 4 re-pin: the design wrote "on the roof" for every row; live is the row's own method word, nothing when it has none (never a guess).
      how: left(s) || !s.squares.known ? "" : s.method === "studio_model_total" ? t("Studio model total") : (METHOD_WORD[s.method ?? ""] ?? ""),
      price: s.customerPrice === undefined ? "" : left(s) ? t("not in this scope") : "cash" in s.customerPrice && s.customerPrice.cash.known ? fileValueText(s.customerPrice.cash.value) : t("unknown"),
    }));
    const inScope = locked.sections.filter((s) => !left(s));
    const hs = inScope.map((s) => (s.squares.known ? hundredths(s.squares.value) : null));
    const sum = inScope.length > 0 && hs.every((h) => h !== null) ? (hs as number[]).reduce((a, h) => a + h, 0) : null;
    const money = locked.total !== undefined || locked.sections.some((s) => s.customerPrice !== undefined);
    const hc = b.hiddenCondition.current;
    const hcRec = hc.known ? hc.value : null;
    const where = hcRec?.sectionId ? (locked.sections.find((s) => s.id === hcRec.sectionId)?.name ?? t("Whole roof")) : t("Whole roof");
    const phs = hcRec ? hcRec.photos.length : 0;
    return {
      ...common,
      pgLock: true, pgLiveCards: false,
      pgLockFind: tp("Measurements are frozen in accepted Quote v{1#}. A change makes a change order.", locked.versionNumber),
      pgLockLine: tp("Measured values behind version {1#} are locked. A change goes through a change order.", locked.versionNumber),
      pgLockRows: rows, pgLockMoney: money,
      pgLockTotal: sum === null ? t("unknown") : tp("{1#} billable squares", fromHundredths(sum)),
      pgLockPrice: locked.total === undefined ? "" : locked.total.customerPrice.known ? fileValueText(locked.total.customerPrice.value) : t("unknown"),
      pgLockCo: !gc && mayOpen("production"), pgLockCoHref: projectTabHref("production", i.jobId), pgLockQHref: projectTabHref("quote", i.jobId), pgLockQT: tp("Open Quote v{1#}", locked.versionNumber),
      pgHcOn: !!hcRec, pgHcNone: !hcRec,
      pgHcWhat: hcRec ? (hcRec.what === "other" && hcRec.note ? hcRec.note : (HIDDEN_WORD[hcRec.what] ?? cap(words(hcRec.what)))) : "",
      pgHcText: hcRec ? [hcRec.sheets === null ? "" : hcRec.sheets === 1 ? t("1 sheet") : tp("{1#} sheets", hcRec.sheets), where].filter(Boolean).join(", ") : "",
      pgHcBy: hcRec ? `${tp("Recorded by {1}", by(hcRec.createdByName))} · ${phs === 1 ? t("1 photo") : tp("{1#} photos", phs)} · Carson decides what happens next.` : "",
      // Add photo and Record a hidden condition share one block in the board; a hidden condition is reported with photos of the job, so both rights are needed.
      pgHcCan: may.reportHidden && link, pgHcGo: act.reportHidden, pgLockCam: () => act.camera("lock"),
      pgLockPhT: "", pgLockPhOn: false, pgLockPhotos: noop,
    };
  }

  // ---------- the sections ----------
  const structs = b.measure.structures;
  const allSecs = structs.flatMap((s) => s.sections);
  const warns = b.measure.warnings;
  const takeW = b.takeoff.warnings;
  const priceOf = (id: string) => b.takeoff.lines.find((l) => l.id === id);
  const amounts = b.takeoff.total !== undefined || b.takeoff.lines.some((l) => l.customerPrice !== undefined);
  const supplier = b.takeoff.materials.some((m) => m.price !== undefined) || b.takeoff.materialsTotal !== undefined;
  const fu = allSecs.length === 0;
  const inS = allSecs.filter((s) => !s.excluded && s.scope.kind !== "excluded");
  const sqH = (s: SectionV): number | null => (s.area.squares.known ? hundredths(s.area.squares.value) : null);
  // The section's own name, as typed: the word lookup turns a sentence into Spanish only around a name that is capitalized or a known word.
  const nameOf = (s: SectionV) => s.name;
  const crosses = (s: SectionV) => warns.some((w) => w.code === "pitch-range-crosses-threshold" && w.sectionId === s.id);
  const pitchOfSec = (s: SectionV) => pitchOf(s.pitchText);

  const blockArea = inS.filter((s) => sqH(s) === null);
  const blockPitch = inS.filter((s) => sqH(s) !== null && !hasPitch(s.pitchText));
  const first = blockArea[0] ?? blockPitch[0] ?? null;
  const ready = !first && inS.length > 0;

  type Item = { text: string; sectionId: string | null; floor: boolean };
  const groups: Array<{ kind: string; items: Item[] }> = [
    { kind: t("Area not measured"), items: blockArea.map((s) => ({ text: tp("{1} has no measured area.", s.name), sectionId: s.id, floor: false })) },
    { kind: t("Pitch unknown"), items: blockPitch.map((s) => ({ text: tp("{1} has no pitch, so it prices as unknown.", s.name), sectionId: s.id, floor: false })) },
    { kind: t("Crosses the steep threshold"), items: inS.filter(crosses).map((s) => ({ text: tp("{1} is a range across 7.00/12: this section prices as unknown.", s.name), sectionId: s.id, floor: false })) },
    { kind: t("Pitch add-on unknown"), items: takeW.filter((w) => w.code === "addon-unset" && w.sectionId && inS.some((s) => s.id === w.sectionId)).map((w) => ({ text: tp("{1} is at {2}: its pitch add-on has no amount.", inS.find((s) => s.id === w.sectionId)!.name, pitchOfSec(inS.find((s) => s.id === w.sectionId)!)), sectionId: w.sectionId!, floor: false })) },
  ];
  // Every other server warning about the measurements keeps its own group, worded by the server.
  const known = new Set(["area-missing", "pitch-unknown", "pitch-range-crosses-threshold"]);
  const others = new Map<string, Item[]>();
  for (const w of warns) if (!known.has(w.code)) others.set(w.code, [...(others.get(w.code) ?? []), { text: w.message, sectionId: w.sectionId ?? null, floor: false }]);
  for (const [code, items] of others) groups.push({ kind: cap(words(code)), items });
  if (owner && takeW.some((w) => w.code === "floor-not-checked")) groups.push({ kind: t("Margin floor not checked"), items: [{ text: t("The margin floor is not checked on approval. It does not block."), sectionId: null, floor: true }] });
  const shown = fu ? [] : groups.filter((g) => g.items.length);
  const wn = shown.reduce((a, g) => a + g.items.length, 0);

  // ---- rows
  // The Diff column (draft against measured squares, not money) is the Owner's and the General contractor's, as in the design.
  const cols = 7 + (owner || gc ? 1 : 0) + (amounts ? 1 : 0) + (edit ? 1 : 0);
  const rows: Bag[] = [];
  for (const st of structs) {
    const secs = st.sections;
    const kindWord = STRUCT_KIND[st.kind] ?? cap(words(st.kind));
    rows.push({
      isStruct: true, isStructD: false, isSec: false, isHist: false, name: st.name, draftT: "", sqT: "", diff: "", kind: kindWord === st.name ? "" : kindWord, cols, open: "", openOn: false,
      outT: "", outOn: false, none: secs.length === 0, canAdd: edit && secs.length === 0, canOut: false, canBack: false,
      add: () => act.addSection(st.id), offOut: noop, back: noop, offOff: offline,
    });
    for (const s of secs) {
      const sq = sqH(s);
      const lab = s.roofArea.current.known ? s.roofArea.current.value : s.planArea.current.known ? s.planArea.current.value : null;
      const label = lab?.label ?? (hasPitch(s.pitchText) ? s.pitchLabel : null);
      const meas = sq !== null || hasPitch(s.pitchText);
      const out = s.excluded || s.scope.kind === "excluded";
      const outWhy = s.scope.kind === "excluded" ? s.scope.reason : (s.exclusionReason ?? "");
      const line = priceOf(s.id);
      const cp = line?.customerPrice;
      const addon = takeW.some((w) => w.code === "addon-unset" && w.sectionId === s.id);
      // A price is shown only for a measured or entered area: a draft-only section reads unknown whatever the server sent.
      const price = out ? t("not in this scope") : sq === null ? t("unknown · not measured") : !cp ? "" : cashOf(cp);
      const draft = s.draftBeside.draft;
      const diffK = s.draftBeside.difference;
      const pitchT = pitchOfSec(s);
      const pr = hasPitch(s.pitchText) ? riseHundredths(s.pitchText.exact ?? s.pitchText.low) : null;
      rows.push({
        isStruct: false, isSec: true, isHist: false, key: s.id, name: s.name, struct: st.name, ds: null, cols,
        pitch: pitchT,
        pitchSub: hasPitch(s.pitchText) ? (crosses(s) ? t("crosses the steep threshold") : pr !== null && pr >= STEEP ? t("steep") : t("not steep")) : sq === null ? t("not measured") : t("not entered"),
        sls: [s.stories === null ? t("stories unknown") : s.stories === 1 ? t("1 story") : tp("{1#} stories", s.stories), s.layers === null ? t("layers unknown") : s.layers === 1 ? t("1 layer") : tp("{1#} layers", s.layers), s.system ? (SYSTEM_WORD[s.system] ?? words(s.system)) : t("system not chosen")].join(" · "),
        labCls: !meas ? "kit-lab" : label === "entered" ? "kit-lab is-entered" : "kit-lab is-measured", lab: !meas ? t("not measured") : label === "entered" ? t("entered") : t("measured"),
        how: !meas ? (draft !== null ? t("Not walked yet") : t("Nothing entered yet")) : [lab?.method === "studio_model_total" ? t("Studio model total") : (METHOD_WORD[s.area.method ?? ""] ?? ""), dayWord(lab?.measuredAt, zone)].filter(Boolean).join(", ") + (lab?.recordedByName ? ` · ${lab.recordedByName}` : ""),
        // Photos of a section are not in the response: held.
        phBtn: false, phT: "", noEdit: !edit, ph: noop, phIdx: false,
        draftOn: draft !== null, draftT: draft ?? "", draftNone: draft === null, draftNoneT: t("no draft"),
        sqOn: sq !== null, sqT: s.area.squares.known ? s.area.squares.value : "", sqNone: sq === null,
        diff: draft === null ? t("no draft to compare") : !diffK.known ? t("unknown") : diffK.value.startsWith("-") ? `−${diffK.value.slice(1)} sq` : `+${diffK.value} sq`,
        priceT: price, chip: !out && sq !== null && addon, chipId: "pg-chip-" + s.id, chipGo: () => act.openSetting("PRC-3"),
        outOn: out, outT: out ? tp("Left out of scope: {1}", outWhy) : "",
        editId: "pg-sec-" + s.id, menuId: "pg-rm-" + s.id, menuX: "false", canEdit: edit, edit: () => act.editSection(s.id), menu: () => act.rowMenu(s.id),
      });
    }
  }

  const knownSq = inS.map(sqH).filter((h): h is number => h !== null);
  const unmeasured = inS.filter((s) => sqH(s) === null).map((s) => s.name);
  const draftSum = inS.map((s) => hundredths(s.draftBeside.draft)).filter((h): h is number => h !== null);
  const totalPrice = b.takeoff.total?.customerPrice.cash;

  // ---- two-way check
  const tw = inS.find((s) => s.twoMode !== null && sqH(s) !== null);
  const twm = tw?.twoMode ?? null;
  const twoWay: Bag = tw && twm
    ? {
        pgTwOn: true, pgTwNone: false, pgTwSec: `${tw.name} · ${pitchOfSec(tw)}`, pgTwJ: twm.agrees.known, pgTwTol: !twm.agrees.known,
        pgTwA: tw.area.exactSqFt ? `${tw.area.exactSqFt} sq ft` : "", pgTwB: twm.fromFootprint.known ? `${twm.fromFootprint.value} sq ft` : t("unknown"),
        pgTwBsub: tw.slopeFactor.known ? tp("footprint x {1} at {2}", tw.slopeFactor.value, pitchOfSec(tw)) : t("unknown"),
        ...twoBars(tw.area.exactSqFt, twm.fromFootprint.known ? twm.fromFootprint.value : null),
        pgTwD: twm.difference.known && twm.differencePercent.known ? `${twm.difference.value.startsWith("-") ? `−${twm.difference.value.slice(1)}` : `+${twm.difference.value}`} sq ft (${twm.differencePercent.value}%)` : t("unknown"),
        pgTwJudge: twm.agrees.known ? (twm.agrees.value ? t("Agreement: within the two-way tolerance") : t("Agreement: outside the two-way tolerance")) : "",
      }
    : { pgTwOn: false, pgTwNone: true };

  // ---- edges and counts: the newest entry of each, per structure
  const cards: Bag[] = [];
  let newest: MeasurementV | null = null;
  for (const st of structs) {
    const prefix = structs.length > 1 ? `${st.name} · ` : "";
    for (const [kind, name, c] of [...EDGES.map(([k, n]) => [k, n, st.edges] as const), ...COUNTS.map(([k, n]) => [k, n, st.counts] as const)]) {
      const cur = c[kind]?.current;
      const m = cur && cur.known ? cur.value : null;
      if (m && (!newest || m.recordedAt > newest.recordedAt)) newest = m;
      cards.push({ name: prefix + name, v: m ? m.display : t("unknown"), has: !!m, cls: m ? (m.label === "entered" ? "kit-lab is-entered" : "kit-lab is-measured") : "kit-lab", lab: m ? (m.label === "entered" ? t("entered") : t("measured")) : t("not entered") });
    }
  }
  const edgeMeta = newest ? `${(newest.method === "tape" || newest.method === "count") ? t("Taped and counted on the roof") : newest.method === "studio_model_total" ? t("Studio model total") : t("Typed from a report")} · ${by(newest.recordedByName)}, ${momentText(newest.recordedAt, zone)}` : t("No edges or counts entered yet. A blank stays unknown.");

  // ---- waste
  const wasteCur = b.waste.current;
  const waste = wasteCur.known ? wasteCur.value : null;

  // ---- takeoff
  const priceWord = (m: MaterialV): [string, string] => {
    const p = m.price;
    if (!p || p.state === "missing") return [t("No price: unknown"), "kit-pill is-failed"];
    if (p.state === "unavailable") return [t("Unavailable: unknown"), "kit-pill is-failed"];
    if (p.state === "stale") return [t("Stale"), "kit-pill is-failed"];
    if (p.state === "current") return [t("Current"), "kit-pill is-sent"];
    return [t("Freshness unknown (MAT-7)"), "kit-pill is-draft"];
  };
  const tk = b.takeoff.materials.map((m) => {
    const q = m.quantity;
    const [ps, pc] = priceWord(m);
    const unit = NET_UNIT[m.basis] ?? "";
    return {
      line: m.label, drv: DRIVER[m.key] ?? "",
      netT: q.known ? `${q.value.net}${unit ? " " + unit : ""}` : tp("Unknown for this reason: {1}", q.reason),
      wT: q.known ? (m.basis === "count" ? t("no waste on counts") : `${q.value.withWaste}${unit ? " " + unit : ""}`) : t("unknown"),
      qT: q.known ? q.value.units : t("unknown"),
      // The unit a product is sold in is not in the response: held.
      unit: "", ps, pc,
      up: m.price?.unitPrice !== undefined ? fileValueText(m.price.unitPrice) : m.price?.state === "missing" ? t("unknown: price not entered") : t("unknown"),
      ext: m.extended === undefined ? t("unknown") : m.extended.known ? fileValueText(m.extended.value) : t("unknown"),
    };
  });

  // ---- checklist, findings
  const lines = b.checklist.map((l) => {
    const cur = l.answer.known ? l.answer.value : null;
    const photos = l.photos;
    const hist = l.history.slice(1).map((h, n) => {
      const prev = l.history[n]!;
      return h.answer !== prev.answer
        ? { text: tp("Answer changed by {1}, {2}", by(h.createdByName), momentText(h.createdAt, zone)), was: ANSWER_WORD[prev.answer] ?? prev.answer }
        : { text: tp("Note changed by {1}, {2}", by(h.createdByName), momentText(h.createdAt, zone)), was: prev.note ? `“${prev.note}”` : t("no note") };
    });
    return {
      name: l.label, ans: cur ? (ANSWER_WORD[cur.answer] ?? cur.answer) : t("not answered"),
      ansCls: cur?.answer === "ok" ? "kit-pill is-sent" : cur?.answer === "issue" ? "kit-pill is-failed" : "kit-pill is-draft",
      note: cur?.note || t("No note"), noteCls: cur?.note ? "kit-p" : "kit-p kit-muted",
      segs: Object.entries(ANSWER_WORD).map(([k, label]) => ({ label, pressed: cur?.answer === k ? "true" : "false", off: offline, pick: () => { if (cur?.answer !== k && !offline) act.answer(l.line, k); } })),
      hist, histOn: hist.length > 0, phT: photos.length ? (photos.length === 1 ? t("1 photo") : tp("{1#} photos", photos.length)) : t("No photos"), phOn: photos.length > 0,
      ph: () => act.photos(photos.map((p) => p.photoId)), cam: () => act.camera("line:" + l.line), noteGo: () => act.note(l.line), aria: tp("The answer for {1}", l.label),
    };
  });
  const answered = b.checklist.filter((l) => l.answer.known && (l.answer.value.answer === "ok" || l.answer.value.answer === "issue")).length;
  const lastAnswer = b.checklist.flatMap((l) => (l.answer.known ? [l.answer.value] : [])).sort((a, c) => (a.createdAt < c.createdAt ? 1 : -1))[0] ?? null;
  const finds = b.findings.map((f) => {
    const n = f.photos.length;
    return {
      kind: FINDING_WORD[f.current.kind] ?? cap(words(f.current.kind)), note: f.current.note, by: tp("Recorded {1} by {2}", dayWord(f.current.createdAt, zone), by(f.current.createdByName)),
      phT: n ? (n === 1 ? t("1 photo") : tp("{1#} photos", n)) : t("No photos"), phOn: n > 0, phNone: n === 0, ph: () => act.photos(f.photos.map((p) => p.photoId)), cam: () => act.camera("finding:" + f.current.id),
    };
  });
  const linked = [...new Set([...b.checklist.flatMap((l) => l.photos), ...b.findings.flatMap((f) => f.photos)].map((p) => p.photoId))];

  const noMeasure = !!first && blockArea.includes(first);
  const sectionReady = !fu;
  const findLine = fu ? t("No sections yet.") : ready ? t("Ready: every section is measured.") : !inS.length ? t("The draft quote is incomplete. First cause: no section is in scope.") : (noMeasure ? tp("The draft quote is incomplete. First cause: section {1} is not measured.", nameOf(first!)) : tp("The draft quote is incomplete. First cause: section {1} has no pitch.", nameOf(first!)));

  return {
    ...common,
    pgLiveCards: true, pgEmptyOn: false, pgEmptyNote: "",
    pgFind: findLine, pgFindCls: "pg-find" + (fu ? "" : ready ? " is-ok" : " is-warn"),
    // checklist
    pgCk: lines, pgCkDone: tp("{1#} of {2#} inspected", answered, LINES_TOTAL), pgCkOff: answer && offline, pgCanAnswer: answer, pgReadAnswer: !answer, pgCanCam: link,
    pgCkBy: lastAnswer ? tp("Last recorded {1} by {2}", momentText(lastAnswer.createdAt, zone), by(lastAnswer.createdByName)) : t("No answer is recorded yet."),
    pgCkPhOn: linked.length > 0, pgCkPhNone: linked.length === 0, pgCkPhotos: linked.length === 1 ? t("1 photo linked") : tp("{1#} photos linked", linked.length), pgAllPhotos: () => act.photos(linked),
    pgFinds: finds, pgFindNone: finds.length === 0, pgFindGo: act.addFinding,
    // The inspection document and photos of a section are held.
    pgExportOn: false, pgExportHref: "",
    // warnings
    pgWarnN: wn ? tp("{1#} open", wn) : t("none open"), pgWarnHas: wn > 0, pgWarnNone: wn === 0, pgWarnList: wn > 0 && ui.warnOpen, pgWarnX: ui.warnOpen ? "true" : "false", pgWarnTog: act.toggleWarn,
    pgWarnTogT: ui.warnOpen ? t("Hide the list") : t("Show the list"),
    pgWarns: shown.map((g) => ({ kind: g.kind, n: g.items.length, items: g.items.map((x) => ({ text: x.text, fix: () => act.fix(x.sectionId, x.floor), pop: x.floor ? "dialog" : "false", aria: tp("Fix this warning: {1}", x.text) })) })),
    ...twoWay,
    // sections table
    pgSecAddOn: edit && !fu, pgSecBtns: edit, pgAddSec: () => act.addSection(), pgAddStr: act.addStructure, pgPnReady: !fu, pgPnFirst: fu, pgPnFirstAdd: edit,
    pgPnFirstT: t("No sections yet."), pgPnFirstS: edit ? t("Add the first one from the roof.") : t("They show here once the person measuring this roof adds them."),
    pgColDraft: true, pgColDiff: owner || gc, pgColPrice: amounts, pgColAct: edit, pgCols: cols, pgRows: rows,
    pgTotSq: knownSq.length ? fromHundredths(knownSq.reduce((a, h) => a + h, 0)) : t("unknown"),
    pgTotSub: fu ? t("no sections yet") : unmeasured.length ? tp("{1} not measured", unmeasured.join(", ")) : t("every section measured"),
    pgTotDraft: draftSum.length ? fromHundredths(draftSum.reduce((a, h) => a + h, 0)) : t("none"),
    pgTotPrice: totalPrice?.known ? fileValueText(totalPrice.value) : t("unknown"), pgTotKnown: false, pgTotKnownT: "",
    pgOutN: allSecs.filter((s) => s.excluded || s.scope.kind === "excluded").length,
    // edges and counts, waste
    pgEdgesOn: true, pgEditOn: edit, pgEdgeGo: act.editEdges, pgEdgeCards: cards, pgEdgeMeta: edgeMeta,
    pgWasteOn: !!waste, pgWasteNone: !waste, pgWasteT: waste ? tp("{1}% entered for this job · {2}", waste.percent, waste.reason || t("no reason on file")) : "",
    // pgWasteBtn is held (false): the board's waste button opens P-72, which lives in the shell template and belongs to A35 (docs/briefs/a30-measure-screen.md). The design draws it for the Owner (`owner`).
    pgWasteChip: { cls: "kit-chip sv-f", label: "", aria: "", go: () => act.openSetting("QTY-3") }, pgWasteBtn: false, pgWasteGo: act.setWaste, pgWasteBtnT: waste ? t("Change waste for this job…") : t("Enter waste for this job…"),
    // takeoff
    pgTkState: supplier, pgTkCost: supplier, pgTk: tk, pgTkTotal: b.takeoff.materialsTotal && b.takeoff.materialsTotal.known ? fileValueText(b.takeoff.materialsTotal.value) : t("unknown"), pgTkKnown: false, pgTkKnownT: "",
    pgTkMeta: supplier ? t("Unit prices are internal costs, before rebates and tax. A quantity is unknown until its coverage and the job’s waste are entered.") : t("A quantity is unknown until its coverage and the job’s waste are entered."),
    // ready bar
    pgReadyOn: !gc, pgReadyCls: "pg-rt" + (ready && sectionReady ? " is-ok" : ""), pgReady: ready && sectionReady, pgNotReady: !(ready && sectionReady),
    pgReadyT: !sectionReady ? t("Not ready: no sections yet") : ready ? t("Ready: every total that can be known is known") : first ? (noMeasure ? tp("Not ready: section {1} is not measured", nameOf(first)) : tp("Not ready: section {1} has no pitch", nameOf(first))) : t("Not ready: no section is in scope"),
    pgQuoteHref: projectTabHref("quote", i.jobId),
    // the live frame's buttons on this tab
    kitFrActs: edit ? frameActions([{ label: t("Add section"), popup: "dialog", go: () => act.addSection() }]) : [], kitFrHasActs: edit,
  };
}

/** The two bars of the two-way check: each as a share of the longer, from the sq ft the server gave (a width only, no value). */
function twoBars(a: string | null, b: string | null): Bag {
  const x = a === null ? null : Number(a);
  const y = b === null ? null : Number(b);
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y) || Math.max(x, y) <= 0) return { pgTwAw: "width:0%", pgTwBw: "width:0%" };
  const max = Math.max(x, y);
  return { pgTwAw: `width:${Math.round((x / max) * 100)}%`, pgTwBw: `width:${Math.round((y / max) * 100)}%` };
}
