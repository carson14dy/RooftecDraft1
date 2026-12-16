// The Overview's page bag (A28): every value the generated page (app/ui/generated/_pages/Survey2-Project.tsx, PageBody and PageAfter, and the
// project frame it draws first) reads, from the job's own data. Pure: no I/O, no clock of its own, no design logic and no sample data. The
// meaning of each key follows the design's logic (once app/ui/legacy/Survey2-Project.logic.ts, now the sample board's app/sample/overview-design.ts, pageVals), read and not imported; only its data-driven
// paths are here:
//   * `pgShow` is always false (it is the design's drawn sample job); `pgRich` is true, `pgCompact` is true on the Summary tab, `pgOther` is false.
//   * Claim details are A34's (`pgClaimOn` false); messages and draft replies are A44a's, so the activity feed holds the job's history rows only.
//   * Controls the live app has no sheet for (log a contact, the photo viewer, the next-action sheet, the clock explainers) are left off or
//     lead where the thing really is; nothing here draws a button that does nothing.
// Unknown is never zero. A withheld amount is not "unknown": the server leaves it out and the page does not draw it (server/project-overview.ts).
import { PHOTO_STAGES, RETIREMENT_REASONS } from "@rooftec/domain";

import type { MemberRole } from "../../../lib/viewer";
import { dayText, frameValues, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import { settingChip } from "../../../kit/SettingChip";
import type { Bag } from "../../../ui/runtime";
import { type FileKind, type HistoryRow, headSourceWord, type OverviewBody, type OverviewData } from "./data";
import { money } from "../../../components/measurements/view";
import { t, tp } from "./words";
import { repinKeys } from "./repin-keys";

export type Tab = "summary" | "photos" | "history";

/** What the person has typed or chosen on the page (React state in Overview.tsx). */
export interface UiState {
  moreOpen: boolean;
  fileOpen: boolean;
  stage: string;
  actKind: string;
  hKind: string;
  hWho: string;
  modelAsk: boolean;
  phAsk: boolean;
  fileForm: { kind: string; note: string; name: string; err: string; ask: boolean };
  /** A line the page says about the last thing it did (an attach, a file, an export), or "". */
  status: string;
}

export const NO_UI: UiState = { moreOpen: false, fileOpen: false, stage: "all", actKind: "all", hKind: "all", hWho: "all", modelAsk: false, phAsk: false, fileForm: { kind: "Permit", note: "", name: "", err: "", ask: false }, status: "" };

/** What the page's controls do (Overview.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  patch: (p: Partial<UiState>) => void;
  toggleMore: () => void;
  openRetire: () => void;
  exportJob: () => void;
  importStudio: () => void;
  openFile: () => void;
  closePop: () => void;
  pickFile: (f: File | null) => void;
  saveFile: () => void;
  attachModel: (f: File | null) => void;
  /** Saves the chosen photos on this device under `stage` and uploads them (the crew phone's path: app/lib/photo-capture.ts, app/lib/uploader.ts). */
  addPhotos: (files: File[], stage: string) => void;
  viewPhoto: (id: string) => void;
  openModel: () => void;
  retry: () => void;
  /** Opens Log a call (P-17) for this job; none where the office layout offers none. */
  logCall?: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
}

const noop = () => {};
export const NO_ACTIONS: Actions = {
  go: noop, patch: noop, toggleMore: noop, openRetire: noop, exportJob: noop, importStudio: noop, openFile: noop, closePop: noop, pickFile: noop, saveFile: noop, attachModel: noop,
  addPhotos: noop, viewPhoto: noop, openModel: noop, retry: noop, menuKey: noop,
};

export interface OverviewInput {
  jobId: string;
  role: MemberRole;
  userId: string;
  timeZone?: string;
  tab: Tab;
  data: OverviewData;
  /** The moment to read the clock at; null before the page has mounted (every clock text is then empty, so the server's render and the first client render match). */
  now: Date | null;
  offline: boolean;
  ui: UiState;
  act: Actions;
  /** The shell's own values (sh* keys). */
  office?: Bag;
}

const STAGE_WORD: Record<string, string> = {
  before_work: t("Before work"),
  decking_repairs: t("Decking and repairs"),
  underlayment_flashing: t("Underlayment and flashing"),
  finished_cleanup: t("Finished roof and cleanup"),
};
const STAGES = Object.keys(PHOTO_STAGES);
const OPEN: Record<string, string> = {
  agreement: t("Open Agreement"), payments: t("Open Payments"), materials: t("Open Materials"), production: t("Open Production"), closeout: t("Open Closeout"), measure: t("Open Measure"), quote: t("Open Quote"),
};
const FILE_KIND_OF: Record<string, FileKind> = { Permit: "permit", Insurance: "insurance_paper", Supplier: "supplier_file", Other: "other" };
const KIND_WORD: Record<string, string> = { permit: "Permit", insurance_paper: "Insurance", supplier_file: "Supplier", other: "Other" };
export const fileKindOf = (word: string): FileKind => FILE_KIND_OF[word] ?? "other";
const ACTION_WORD: Record<HistoryRow["action"], string> = { added: t("Added"), changed: t("Changed"), removed: t("Removed") };

/** The reasons Retire job… offers, in the route's order. */
export const RETIRE_REASONS: ReadonlyArray<readonly [string, string]> = Object.entries(RETIREMENT_REASONS);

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

/** A recorded moment as "Dec 10, 2026, 2:05 pm" in the company's zone ("" when it cannot be read). Not the clock: the same text at any time. */
export function momentText(iso: string | null | undefined, zone?: string): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(zone), month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace(" AM", " am").replace(" PM", " pm");
}

const PLAIN_AVATAR = "background:#ECEEF2;color:#3B4A5A";
/** A job-file value the server wrote as plain dollars ("9100.00", or "v2 approved, -250.00" for a change order) as "$9,100.00"; any other text stays. */
export const fileValueText = (v: string): string => (/^-?\d+\.\d\d$/.test(v) ? money(v) : v.replace(/, (-?\d+\.\d\d)$/, (_m, d: string) => `, ${money(d)}`));
/** A sentence with ISO days (2026-12-16) in it, the days written as the page's other lines write them (Dec 16, 2026). */
export const daysInText = (s: string): string => s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => dayText(d));
/** A role code as its name (Overview rail: who acts next); a word that is not a role code stays as it is. */
export const roleWord = (code: string): string => (({ owner_admin: t("Owner/Admin"), project_manager: t("Project manager"), estimator: t("Estimator"), general_contractor: t("General contractor"), crew: t("Crew") }) as Record<string, string>)[code] ?? code;
const initialsOf = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  return {
    ...repinKeys(), // A28 P2: the re-pin's holes, all empty live
    shPageOk: false, kitFrFull: false, pgRich: true, pgOther: false, pgShow: false, pgSum: false, pgCompact: false, pgTabPh: false, pgTabHi: false, pgOwner: false, pgTabs: [],
    // Drawn only for the design's sample job: always off.
    pgToHouse: noop, pgNowLine: "", pgWaitOn: false, pgWaitH: "", pgDraftOpen: false, pgDraftsLeft: "", pgShowText: false, pgDraftText: "", pgEditing: false, pgEditText: "",
    pgEditIn: noop, kitStale: false, pgReload: noop, pgSaveOff: false, pgEditSave: noop, pgSaveLabel: "", pgEditCancel: noop, pgSaveEmpty: false, pgOffline: false, pgSent: false,
    pgSentAt: "", pgCanSend: false, pgSendOff: false, pgSend: noop, pgCanEdit: false, pgEditX: "false", pgEdit: noop, pgSendWhy: "", pgNowFrac: "0", pgNowTag: "", pgDays: [], pgLane: {},
    pgClock: {}, pgWinCls: "", pgSdText: "", pgFtcText: "", pgHeld: false, pgReleasable: false, pgReleased: false, pgDiaCls: "", pgOvrText: "", pgOrderHeld: false, pgHoldX: "false",
    pgHoldWhy: noop, pgOrderGo: false, pgOvrWait: false, pgOvrGo: false, pgGcHoldOn: false, pgGcHold: "", pgHoldLineOn: false, pgHoldLine: "", pgChipLink: false, pgChipText: false,
    pgOvrLineOn: false, pgOvrLine: "", pgHoldReasons: [], pgPhoto: {},
    // Claim details (A34).
    pgClaimOn: false, pgClaimX: "false", pgClaimOpen: noop, pgClaimSum: "", pgClaimView: [], pgClaimFields: [], pgClaimPayer: "", pgClaimPayerIn: noop, pgClaimPayers: [], pgPapersNone: true,
    pgPapers: [], pgPaperOn: false, pgPaperAskGo: noop, pgPaperAdd: noop, pgPaperAsk: false, pgClaimOffLine: false, pgClaimOff: false, pgClaimSave: noop,
    // The deposit chip and the balance chip (settings chips: not drawn).
    pgDepChip: false, pgBalChip: false, pgBalChipT: false, kitChips: {},
    // The other-jobs card (the design's non-rich jobs): never.
    pgOtherLine: "", pgOtherModel: "", pgOtherHref: "", pgOtherLabel: "",
    shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {}, kitAnch: "", shCloseBtn: noop, shScrim: noop,
    // The rest of the page, filled by a loaded job.
    pgTrio: [], pgBalUnk: false, pgRailNone: false, pgRailNoneText: "", pgRailCount: "", pgRail: [], pgLienOn: false, pgLienText: "", pgLien: noop, pgClkLine: "", pgHouseH: "",
    pgMNone: false, pgMHas: false, pgMAria: "", pgMBg: "", pgModel: noop, pgMCapOn: false, pgCanAttach: false, pgModelAskGo: noop, pgModelAttach: noop, pgModelAsk: false,
    pgPhHref: "", pgAllLabel: "", pgHTiles: [], pgSecs: [], pgAsOf: false, pgCanCall: false, pgCall: noop, pgChipsOn: false, pgActChips: [], pgGcScope: false, pgReady: false,
    pgFeed: [], pgToWait: noop, pgWaitLink: "", pgFeedNone: false, pgFeedNoneText: "", pgFirst: false, pgFirstText: "", pgLoading: false, pgUnavailable: false, pgRetry: noop,
    pgFile: [], pgFund: "", pgDocsNone: false, pgDocsNoneText: "", pgDocs: [], pgSendL: "", pgCanFile: false, pgFileX: "false", pgFileOpen: noop, pgFilesNone: false, pgFiles: [],
    pgFileJob: "", pgFileAskGo: noop, pgFilePick: noop, pgFF: { kind: "Permit", note: "", name: "" }, pgFileAskOn: false, pgFileErr: "", pgFileKind: noop, pgFileKinds: [],
    pgFileOpens: "", pgFileNote: noop, pgFileOff: false, pgFileSave: noop,
    pgPhCanAdd: false, pgPhAsk: noop, pgPhAdd: noop, pgPhSum: "", pgPhRO: false, pgPhROText: "", pgPhAskOn: false, pgPhAskText: "", pgPhOffline: false, pgStChips: [], pgStages: [],
    pgCanExport: false, pgExport: noop, pgHiScope: "", pgHWho: "all", pgHWhoIn: noop, pgHWhos: [], pgHKinds: [], pgHiNone: false, pgHiNoneText: "", pgHiSome: false, pgHRows: [],
    kitJobId: "",
    // The project frame's own keys.
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasMore: false, kitFrMoreX: "false",
    kitFrMoreOpen: noop, kitOn: {}, shMenuKey: noop, kitFrMore: [], kitFrWhoAv: PLAIN_AVATAR, kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "",
    kitFrCanStrip: false, kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false,
    kitFrFirst: { title: "", text: "" },
  };
}

/** The shell's own keys (popups, menus, the page's role check), as the Dashboard takes them: what the office layout passes, else safe defaults. */
function shellKeys(office: Bag | undefined): Bag {
  return Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));
}

function denied(title: string, text: string, link: string): Bag {
  return { shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link };
}

/** The page's bag. While the job is read it draws nothing (the page says it is loading); a job that cannot be opened draws the permission panel. */
export function overviewBag(i: OverviewInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head, overview } = i.data;
  if (head === "denied" || overview === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this job."), t("Back to Pipeline")) };
  if (head === "missing" || overview === "missing") return { ...base, ...denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), t("Back to Pipeline")) };
  if (head === "unavailable" || overview === "unavailable") return { ...base, ...denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), t("Back to Pipeline")) };
  if (head === "loading" || overview === "loading") return base;
  return { ...base, ...loaded(i, head, overview) };
}

function loaded(i: OverviewInput, head: Exclude<OverviewData["head"], string>, o: OverviewBody): Bag {
  const { role, tab, ui, act, jobId } = i;
  const owner = role === "owner_admin";
  const gc = role === "general_contractor";
  const zone = zoneOf(i.timeZone);
  const history = i.data.history;
  const rows: HistoryRow[] = typeof history === "string" ? [] : history.history;
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const jobNumber = head.jobNumber;
  const tabHref = (k: string) => projectTabHref(k, jobId);
  // Every tab is drawn for every role, and linked to, as the pinned design draws them (the `role-overview-gc` golden draws all eight; delta 6 F2.3):
  // a page the role cannot open shows its own refusal when the person lands on it. OPEN QUESTION FOR CARSON: should a tab a role has no
  // access to ("none" in GET /api/me/access, today Payments for every role but the Owner/Admin) be left out of the bar? Until he decides
  // the seam stays (`frameValues` takes mayOpen) and the page passes an always-true answer, so the access answer (i.data.levels) changes nothing drawn.
  const mayOpen = (_tab: string): boolean => true;
  const retired = head.status === "retired";

  // ---- the frame
  const squaresMeasured = o.sections.filter((s) => s.measured && s.squares !== null).reduce((n, s) => n + Number(s.squares), 0);
  const frame = frameValues({
    sample: head.sample === true, jobId, jobNumber, address,
    sub: [jobNumber, wordOf(head.work_type), o.funding ? `Funding: ${o.funding}` : "", o.sections.some((s) => s.measured) ? tp("{1} squares measured", squaresMeasured.toFixed(2)) : "", head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: retired ? "lost-dead" : o.step.id, label: retired ? "Lost & Dead" : o.step.label },
    accountable: o.step.accountable?.name ?? null,
    next: o.step.due?.text ?? null,
    due: o.step.due?.on ?? null,
    today: i.now ? todayIn(i.now, zone) : null,
    mayOpen, moreOpen: ui.moreOpen, moreToggle: act.toggleMore, menuKey: act.menuKey,
    moreItems: [
      ...(owner ? [{ label: t("Export this job"), pick: act.exportJob }] : []),
      ...(owner && !retired ? [{ label: t("Import from Roof Layer Studio…"), pick: act.importStudio }] : []),
      ...(i.data.mayManage && !gc && !retired ? [{ label: t("Retire job…"), pick: act.openRetire }] : []),
    ],
  });

  // ---- tabs
  const tabs = ([["summary", t("Summary"), "?tab=summary"], ["photos", t("Photos"), "?tab=photos"], ["history", t("History"), "?tab=history"]] as const).map(([k, label, q]) => ({ label, href: tabHref("overview") + q, cur: tab === k ? "page" : null }));

  // ---- where the job stands (words only), before the next step
  const tri = o.trio.map((r) => {
    const closeout = r.k !== "Balance";
    const tabKey = closeout ? "closeout" : "payments";
    const where = closeout ? t("Open Closeout") : t("Open Payments");
    // A row whose tab the person cannot open is the word alone: no address, no "Open ..." text.
    const open = mayOpen(tabKey);
    return { k: r.k, v: r.v, href: open ? tabHref(tabKey) : undefined, aria: open ? `${r.k}: ${r.v}. ${where}` : `${r.k}: ${r.v}`, go: open ? where : "", cls: "pg-tri-v" + (r.v === "Unknown" ? " is-unk" : r.v === "Paid" || r.v === "Recorded" ? " is-ok" : "") };
  });
  const balance = o.trio.find((r) => r.k === "Balance");
  const RAIL_TAB: Record<string, string> = { agreement: "agreement", pre_start_payment: "payments", materials: "materials", permits_holds: "production", crew: "production", crew_documents: "production", schedule: "production", site_weather_safety: "production", punch: "closeout" };
  const rail = o.rail.map((r) => {
    const tabKey = RAIL_TAB[r.id] ?? "overview";
    return {
      id: r.id, word: r.word, block: r.block, pre: cap(r.text), post: "", chip: false, p: null, hasP: !!r.who, noP: !r.who, init: r.who ? initialsOf(roleWord(r.who)) : "", av: PLAIN_AVATAR, who: r.who ? roleWord(r.who) : "",
      cls: "pg-rail-r" + (r.block ? " is-block" : ""), wcls: "pg-rw" + (r.block ? " is-block" : ""), link: tabKey !== "overview" && mayOpen(tabKey), read: false, readLabel: "",
      chipBtn: false, chipTxt: false, whoLine: r.who ? tp(", for {1}", roleWord(r.who)) : t(", no one needs to act"), href: mayOpen(tabKey) ? tabHref(tabKey) : "", act: OPEN[tabKey] ?? "", may: true,
    };
  });
  const blocking = o.railCount;

  // ---- clocks and the lien line (the server's strings and dates)
  const lienText = o.lien.known ? tp("File before {1} ({2}).", dayText(o.lien.deadline ?? ""), o.lien.label) : o.lien.label;
  const clk9 = settingChip({ id: "CLK-9", name: t("Lien deadline"), who: t("counsel"), status: "Provisional" }, false, () => act.go("/settings"));

  // ---- the house: model, photos, sections
  const model = o.model;
  const photos = o.photos;
  const stageWord = (s: string) => STAGE_WORD[s] ?? cap(s.replaceAll("_", " "));
  const stateWord = (s: string) => (s === "uploaded" ? t("Uploaded") : t("On phone"));
  // A photo's original opens only for a role that holds photo.read (server: canOpenPhotos); the others see each photo's stage and state, not a button.
  const openPh = o.canOpenPhotos;
  const tile = (p: OverviewBody["photos"][number]) => ({ subject: stageWord(p.stage), state: stateWord(p.state), aria: tp("Photo: {1} ({2}). Open the photo", stageWord(p.stage), stateWord(p.state)), view: () => act.viewPhoto(p.id) });
  const secs = o.sections.map((s) => ({ t: s.name + (s.squares !== null ? `, ${s.squares} sq` : "") + (s.pitch ? ` at ${s.pitch}` : ""), href: tabHref("measure"), lock: s.measured, draft: !s.measured, note: "" }));

  // ---- the activity feed: the job's history rows the person may see
  const kinds = [...new Set(rows.map((r) => r.kind))];
  const actKind = kinds.includes(ui.actKind as HistoryRow["kind"]) ? ui.actKind : "all";
  const feedRows = rows.filter((r) => actKind === "all" || r.kind === actKind).slice(0, 12);
  const feed = feedRows.map((r) => ({ when: momentText(r.at, zone), src: r.kind, what: `${r.record} ${r.action}`, toWait: false }));
  const histState = history;
  const ready = typeof histState !== "string" && rows.length > 0;
  const firstUse = typeof histState !== "string" && rows.length === 0;

  // ---- the job file
  const FILE_TAB: Record<string, string> = { "Accepted version": "quote", Quote: "quote", Contract: "agreement", "Change order": "quote", Measured: "measure", Collected: "payments", Balance: "payments", Crew: "production" };
  const file = o.file.map((r) => {
    const to = gc || !FILE_TAB[r.k] || !mayOpen(FILE_TAB[r.k]!) ? "" : tabHref(FILE_TAB[r.k]!);
    return { k: r.k, v: daysInText(fileValueText(r.v)), href: to, plain: !to };
  });
  const files = o.files.map((f) => {
    const kindWord = KIND_WORD[f.kind] ?? cap(f.kind);
    const name = f.fileName || kindWord;
    return { name, line: `${kindWord} · added by ${f.by ?? t("not recorded")}, ${momentText(f.at, zone)}`, note: "" };
  });
  // A32: a document the app stores opens on its own page, /documents/<document id>?from=…. The closeout and payment rows carry the document's own id; a quote's and an
  // agreement's row carries the version's or the agreement's id, so they open there only when the server names the document (`documentId`), and otherwise keep their old link.
  const OWN_ID = new Set(["Warranty", "Completion certificate", "invoice", "receipt", "credit_memo"]);
  const docHref = (d: { id: string; kind: string; href: string }) => {
    const named = (d as { documentId?: string }).documentId;
    const id = named ?? (OWN_ID.has(d.kind) ? d.id : "");
    return id ? `/documents/${encodeURIComponent(id)}?from=${encodeURIComponent("Survey2-Project")}` : "";
  };
  const docs = o.docs.map((d) => ({
    label: d.kind === "Quote" ? d.label : d.kind,
    href: docHref(d) || (["Contract", "Notice of cancellation", "Execution record"].includes(d.kind) ? tabHref("agreement") : d.href),
    state: d.state, rec: "", hasRec: false, send: false, sendAria: "", go: noop,
  }));
  const ff = ui.fileForm;
  const OPENS: Record<string, string> = {
    Permit: t("Everyone who can open this job can open it."),
    Insurance: t("The Owner, an Admin, the Project manager and Sales on their own jobs can open it. A General contractor opens only his own."),
    Supplier: t("Only the Owner and an Admin can open it."),
    Other: t("The Owner, an Admin, the Project manager and Sales on their own jobs can open it. A General contractor opens only his own."),
  };
  // Add file is drawn only where the server would take it (server/project-overview.ts canAddFile); the Supplier kind only for the Owner or an Admin.
  const mayFile = o.canAddFile;

  // ---- photos tab: full on a job assigned to the General contractor and for the office roles, read only on any other job for him
  const gcFull = !gc || i.data.assignedToMe === true;
  // Add photos (Carson, 2026-12-14: blocked features are finished with the recommended choice; this revises A28's "not wired" reading). It is drawn
  // only where the server takes a photo (photo.upload, server/authorize.ts): the Owner/Admin on any job, the General contractor on a job assigned to
  // him (server/photos.ts assertGcScope). The Project manager and Sales hold no photo.upload, so they get no control.
  const canAddPh = !retired && (role === "owner_admin" || (gc && i.data.assignedToMe === true));
  const stagesShown = ui.stage === "all" || STAGES.includes(ui.stage) ? ui.stage : "all";
  const mkTile = (p: OverviewBody["photos"][number]) => {
    const phone = p.state !== "synced" && p.state !== "uploaded";
    return {
      subject: stageWord(p.stage), word: stateWord(p.state), icon: phone ? "kitg-phone" : "kitg-cloud", cls: phone ? "kit-tile is-phone" : "kit-tile is-uploaded", btn: openPh, flat: !openPh,
      view: () => act.viewPhoto(p.id), long: phone ? `${stateWord(p.state)}. ${t("It uploads when that phone has signal.")}` : "", aria: tp("Photo: {1} ({2}). Open the photo", stageWord(p.stage), stateWord(p.state)),
    };
  };
  const upN = photos.filter((p) => p.state === "uploaded").length;
  const onPh = photos.length - upN;
  const addStage = stagesShown === "all" ? STAGES[0]! : stagesShown;
  const one = photos.length === 1;
  const phSum = onPh
    ? one ? tp("1 photo on {1}: {2} uploaded · {3} still on a phone, saved there until it has signal.", jobNumber, upN, onPh) : tp("{1} photos on {2}: {3} uploaded · {4} still on a phone, saved there until it has signal.", photos.length, jobNumber, upN, onPh)
    : one ? tp("1 photo on {1}: {2} uploaded.", jobNumber, upN) : tp("{1} photos on {2}: {3} uploaded.", photos.length, jobNumber, upN);

  // ---- history tab
  const hKinds = [...new Set(rows.map((r) => r.kind))];
  const hKind = hKinds.includes(ui.hKind as HistoryRow["kind"]) ? ui.hKind : "all";
  const whos = [...new Set(rows.map((r) => r.who))].filter((w) => w !== "not recorded");
  const hWho = whos.includes(ui.hWho) ? ui.hWho : "all";
  const hRows = rows.filter((r) => (hKind === "all" || r.kind === hKind) && (hWho === "all" || r.who === hWho)).map((r) => ({ when: momentText(r.at, zone), who: r.who, what: ACTION_WORD[r.action], rec: r.record }));

  return {
    ...frame,
    shPageOk: true, kitFrFull: true, pgRich: true, pgOther: false, pgShow: false, pgSum: tab === "summary", pgCompact: tab === "summary", pgTabPh: tab === "photos", pgTabHi: tab === "history", pgOwner: owner,
    pgTabs: tabs,
    pgTrio: tri,
    // "No payment schedule yet" is said only where it is known: the Owner's job file says it (Collected); for another role the word Unknown is read as the same (a recorded reading: the server's Unknown also covers a part-known schedule).
    pgBalUnk: balance?.v === "Unknown" && (!owner || o.file.some((r) => r.k === "Collected" && r.v === "no payment schedule yet")), pgBalChip: false, pgBalChipT: false,
    pgRail: rail, pgRailNone: !rail.some((r) => r.block),
    pgRailNoneText: gc && o.rail.some((r) => r.block) ? t("No crew or materials item is blocking the next step.") : t("Nothing is blocking the next step."),
    pgRailCount: blocking ? (blocking === 1 ? t("1 thing blocks the next step. Unknown counts as blocking.") : tp("{1} things block the next step. Unknown counts as blocking.", blocking)) : "",
    pgClkLine: daysInText(o.clocks.line), pgLienOn: true, pgLienText: lienText, pgLien: () => act.go("/settings"), kitChips: { CLK9: clk9 },
    pgHouseH: t("House: model, photos and sections"), pgMNone: !model, pgMHas: !!model, pgMAria: tp("Model of the house at {1}", address ?? jobNumber),
    pgMBg: model ? `background:center/contain no-repeat url(/api/projects/${jobId}/model-file/content?v=${model.sha256.slice(0, 12)})` : "",
    pgModel: act.openModel, pgMCapOn: !!model || (o.canAttach && !model), pgCanAttach: o.canAttach && !model, pgModelAskGo: () => act.patch({ modelAsk: true }), pgModelAsk: ui.modelAsk,
    pgModelAttach: (e: { target?: { files?: FileList | null; value?: string } }) => {
      act.attachModel(e?.target?.files?.[0] ?? null);
      if (e?.target) e.target.value = "";
    },
    pgPhHref: tabHref("overview") + "?tab=photos", pgAllLabel: photos.length >= 200 ? t("The newest 200 photos") : photos.length === 1 ? t("All 1 photo") : `All ${photos.length} photos`,
    pgHTiles: openPh ? photos.slice(0, 5).map(tile) : [], pgSecs: secs,
    pgAsOf: i.offline, pgCanCall: !!act.logCall && i.data.mayManage && !gc && !retired && !i.offline, pgCall: act.logCall ?? noop, pgChipsOn: !gc && kinds.length > 0,
    pgActChips: gc ? [] : [{ k: "all", label: t("All") }, ...kinds.map((k) => ({ k, label: k }))].map((c) => ({ label: c.label, on: actKind === c.k ? "true" : "false", pick: () => act.patch({ actKind: c.k }) })),
    pgGcScope: gc, pgReady: ready, pgFeed: feed, pgFeedNone: ready && feed.length === 0, pgFeedNoneText: actKind === "all" ? t("No activity on this job yet.") : `No ${actKind.toLowerCase()} activity on this job yet.`,
    pgFirst: firstUse, pgFirstText: t("Nothing has happened on this job yet."), pgLoading: histState === "loading", pgUnavailable: histState === "unavailable" || histState === "denied" || histState === "missing", pgRetry: act.retry,
    pgFile: file, pgFund: o.funding ? `Funding: ${o.funding}` : t("Funding: unknown"),
    pgDocsNone: docs.length === 0, pgDocsNoneText: gc ? t("The customer documents on this job stay with the office.") : t("No document on this job yet."), pgDocs: docs, pgSendL: t("Send…"),
    pgCanFile: mayFile, pgFileX: ui.fileOpen ? "true" : "false", pgFileOpen: act.openFile, pgFilesNone: files.length === 0, pgFiles: files,
    shp: { PGFILE: ui.fileOpen }, shCloseBtn: act.closePop, shScrim: act.closePop,
    pgFileJob: tp("Add a file to {1}", jobNumber), pgFileAskGo: noop,
    pgFilePick: (e: { target?: { files?: FileList | null } }) => act.pickFile(e?.target?.files?.[0] ?? null),
    pgFF: { kind: ff.kind, note: ff.note, name: ff.name }, pgFileAskOn: false, pgFileErr: ff.err,
    pgFileKind: (e: { target?: { value?: string } }) => act.patch({ fileForm: { ...ff, kind: e?.target?.value ?? "Permit" } }),
    pgFileKinds: ["Permit", "Insurance", ...(o.canAddSupplierFile ? ["Supplier"] : []), "Other"].map((v) => ({ v })), pgFileOpens: OPENS[ff.kind] ?? "",
    pgFileNote: (e: { target?: { value?: string } }) => act.patch({ fileForm: { ...ff, note: e?.target?.value ?? "" } }), pgFileOff: i.offline, pgFileSave: act.saveFile,
    pgPhCanAdd: canAddPh, pgPhOffline: canAddPh && i.offline, pgPhRO: !canAddPh,
    pgPhROText: gcFull ? t("Read only: this role does not add photos. They come from the crew phone.") : t("Read only: this job is not assigned to you."),
    pgPhAsk: () => act.patch({ phAsk: true }), pgPhAskOn: ui.phAsk && canAddPh,
    pgPhAskText: stagesShown === "all" ? tp("Choose one or more photos. They go into {1}; pick a stage above to file them elsewhere.", stageWord(addStage)) : tp("Choose one or more photos. They go into {1}.", stageWord(addStage)),
    pgPhAdd: (e: { target?: { files?: FileList | null; value?: string } }) => {
      // Offline nothing is saved (the page says so); the files are not taken.
      if (!i.offline) act.addPhotos(Array.from(e?.target?.files ?? []), addStage);
      if (e?.target) e.target.value = "";
    },
    pgPhSum: phSum,
    pgStChips: [{ k: "all", label: `All stages · ${photos.length}` }, ...STAGES.map((s) => ({ k: s, label: `${stageWord(s)} · ${photos.filter((p) => p.stage === s).length}` }))].map((c) => ({ label: c.label, on: stagesShown === c.k ? "true" : "false", pick: () => act.patch({ stage: c.k }) })),
    pgStages: STAGES.filter((s) => stagesShown === "all" || s === stagesShown).map((s) => {
      const ts = photos.filter((p) => p.stage === s).map(mkTile);
      return { name: stageWord(s), n: String(ts.length), hid: "pg-stg-" + s.replaceAll("_", "-"), tiles: ts, empty: ts.length === 0, emptyText: t("No photos yet. Closeout needs at least one uploaded photo of this stage.") };
    }),
    pgCanExport: owner, pgExport: act.exportJob,
    pgHiScope: owner ? tp("Every recorded action on {1}, newest first. History is read only: nothing here can be edited or deleted.", jobNumber) : gc ? tp("Your own actions on {1}, newest first. History is read only.", jobNumber) : t("Your own actions and the customer’s, newest first. History is read only."),
    pgHWho: hWho, pgHWhoIn: (e: { target?: { value?: string } }) => act.patch({ hWho: e?.target?.value ?? "all" }), pgHWhos: [{ v: "all", label: t("Everyone") }, ...whos.map((v) => ({ v, label: v }))],
    pgHKinds: [{ k: "all", label: t("All kinds") }, ...hKinds.map((k) => ({ k, label: k }))].map((c) => ({ label: c.label, on: hKind === c.k ? "true" : "false", pick: () => act.patch({ hKind: c.k }) })),
    pgHiNone: hRows.length === 0,
    pgHiNoneText: rows.length === 0 ? (gc ? t("None of your actions are recorded on this job yet.") : t("Nothing on this job is yours to see here yet.")) : t("Nothing matches these filters."),
    pgHiSome: hRows.length > 0, pgHRows: hRows,
  };
}
