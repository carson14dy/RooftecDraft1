// Settings, part 1 (A49): the values the generated board's Page(v) and PageAfter(v) read, built from the server's own
// answers. A pure builder: no request, no hook, no DOM. The route fetches the data and supplies the actions; the sample
// build draws the same builder on its fixture (app/sample/settings-client.ts, A50b), and nothing here reads the sample's rows.
//
// A part with no server source sets its `has*` flag false (or leaves its list empty) and draws its first-use state:
// the Spanish paperwork versions, the booking contact, the support contact until A20c supplies it, the rules pack, and (A50)
// the peddler licence, the retire reasons, the storm alert settings and the profile's name, phone and password.
//
// A50 T2: the five single-user choices this builder used to make in code (the Roles matrix rows, the Payments state, the rate
// groups, the Time zone row, the other seats' pane list) are data the caller passes in `layout`; every default is what the live
// page drew before, so passing nothing changes nothing. `layout.panes` says which panes are drawn (default: A49's six and the
// app's own Data section). Every new field of the input, the data and the actions is optional.
import { settingChip, type SettingRow } from "../../kit/SettingChip";
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";

/** One line of GET /api/settings (server/settings.ts lineView). */
export interface SettingsLine {
  id: string;
  name: string;
  status: string;
  /** The design's word for the line: Set, Provisional or Unset (displayWord). */
  word: string;
  setters: readonly string[];
  typeable?: boolean;
  customizable?: boolean;
  source: "signed" | "typed" | "custom" | "unknown";
  /** Present only where the role may see it. */
  value?: unknown;
  signedValue?: unknown;
}

/**
 * One stored row of GET /api/settings/:id/history, in either of the two shapes the server gives (server/settings.ts):
 * a custom price line has value_before and value_after; a typed line has the one `value` it was set to (null: cleared).
 */
export type HistoryRow =
  | { value_before: string | null; value_after: string | null; import_file?: string | null; created_at?: string }
  | { value: string | null; created_at?: string };

/** What a source's read is: arrived, not arrived yet, or failed. A null answer is never "none" (invariant 6). */
export type SourceName = "leadSourceList" | "company" | "legal" | "laborWarranty" | "backups" | "city" | "notices" | "storm" | "words" | "me";

/** GET /api/system/backups' `disk` (server/backups.ts DiskFigures): null when unknown, never 0. */
export interface BackupDisk { freeBytes: number; totalBytes: number; usedPct: number }
/** One of GET /api/system/backups' `restoreChecks`, newest first. */
export interface RestoreCheck { checkedAt: string; result: "passed" | "failed"; detail: string | null }
/** One layer of GET /api/city/status (server/city-routes.ts); counts, dates and results only. */
export interface CityLayerStatus {
  store: { dataAsOf: string | null; lastReadAt?: string | null; rowCount: number | null; storedRows?: number | null } | null;
  lastRun: { state: "running" | "done" | "failed"; rowsNew?: number; rowsChanged?: number; failure?: string | null } | null;
  message: string | null;
}
export interface CityStatus {
  permits: CityLayerStatus;
  parcels: CityLayerStatus;
  lastUpload: { uploadedAt: string; rowsInFile: number | null; matched: number | null; unmatched: number | null } | null;
  schedule?: unknown;
  credit?: string;
}
/** GET /api/notifications/choices: the kinds the caller may receive, each on or off. */
export interface NoticeChoices { choices: { kind: string; on: boolean }[] }
/** GET /api/storms/sources. */
export interface StormSources { sources: { source: string; checkedAt: string | null; ok: boolean; reason?: string | null }[]; credit?: string | readonly string[] }
/** The word files and the company's changes (public/words/en.json and es.json, and GET /api/words). */
export interface WordsData { files: { en: Record<string, string>; es: Record<string, string> }; changes: { en: Record<string, string>; es: Record<string, string> } }

/** What the page's routes return, as plain data (null: not read yet). */
export interface SettingsPageData {
  /** True when a read failed: the rates pane says so and offers Retry (that is not the same as none). */
  failed?: boolean;
  /** Per source: true when its read failed. A null source that did not fail is still loading; both draw as unknown, never "Not set". */
  unavailable?: Partial<Record<SourceName, boolean>>;
  company: { name: string; time_zone: string | null; legal_name: string | null; legal_address: string | null; city_license_no: string | null; excise_license_no: string | null; labor_warranty_years: number | null } | null;
  legal: {
    values: { businessForm: string | null; legalName: string | null; signerName: string | null; signerTitle: string | null };
    /** supportEmail and supportPhone are A20c's; absent until it lands. */
    contacts: { companyPhone: string | null; companyEmail: string | null; supportEmail?: string | null; supportPhone?: string | null };
  } | null;
  settings: { settings: SettingsLine[] } | null;
  /** GET /api/company/rates: which lines carry a custom price. */
  rates: { custom: string[] } | null;
  /** Per setting id, the stored rows of GET /api/settings/:id/history, when read. */
  history?: Record<string, HistoryRow[]>;
  backups: {
    notice: { level: "ok" | "warn" | "alert"; message: string };
    runs: { status: string; finishedAt: string | null; offsite: boolean }[];
    /** Absent or null: unknown. */
    disk?: BackupDisk | null;
    /** Absent: unknown. An empty list: none recorded yet. */
    restoreChecks?: RestoreCheck[];
  } | null;
  laborWarranty: { years: number | null; display: string; suggestion: { defaultYears: number; otherYears: number } } | null;
  /** The booking contact (A22, GET /api/tools/booking-contact), read for the Owner and Admin only. Absent: not read, so no row is drawn. */
  booking?: { email: string | null; phone: string | null } | null;
  /** GET /api/lead-sources (the Owner's Lists pane): the company's list, retired sources included. Absent or null: not read. */
  leadSourceList?: LeadSourceRow[] | null;
  /** A50 panes. Each is null or absent until read; `unavailable` says a read failed. */
  city?: CityStatus | null;
  notices?: NoticeChoices | null;
  /** The notice kinds' words (the choices response carries only the kind); a kind without one is drawn by its key. */
  noticeLabels?: Record<string, string>;
  storm?: StormSources | null;
  words?: WordsData | null;
  me?: { language: "en" | "es" } | null;
}

/** One source of GET /api/lead-sources. */
export interface LeadSourceRow { key: string; label: string; builtIn: boolean; retired: boolean; revision: number; projects: number }

export interface SettingsActions {
  go(pane: string): void;
  retry(): void;
  editCompany(e?: unknown): void;
  /** A plain line to the person (the office toast), for a press the page declines. */
  notice?(text: string): void;
  openSetting(id: string, e?: unknown): void;
  restoreRate(id: string): void;
  /** null clears it. */
  setLaborWarranty(years: number | null): void;
  exportRecords(e?: unknown): void;
  /** A50: a press starts a City refresh (never a timer). */
  refreshCity?(layer: "permits" | "parcels"): void;
  uploadCityExport?(e?: unknown): void;
  setNotice?(kind: string, on: boolean): void;
  setLanguage?(language: "en" | "es"): void;
  editWord?(key: string, e?: unknown): void;
  /** Lists (owner-finish-lead-sources): the Add and Rename sheets, and Retire and Restore. */
  addLeadSource?(e?: unknown): void;
  renameLeadSource?(key: string, e?: unknown): void;
  setLeadSourceRetired?(key: string, retired: boolean): void;
  wordBack?(key: string): void;
}

/** Typing in the labor warranty field, kept by the route between renders. */
export interface SettingsUi {
  wyEdit: boolean;
  wyVal: string | null;
  wyErr: string;
  /** Words: the search text, the Changed filter and how many rows are shown. */
  wq?: string;
  wch?: boolean;
  wn?: number;
}
export const NO_SETTINGS_UI: SettingsUi = { wyEdit: false, wyVal: null, wyErr: "" };

export interface SettingsInput {
  viewer: Viewer;
  /** The active pane id (the address); unknown or absent opens the first pane. */
  pane: string | null | undefined;
  data: SettingsPageData;
  actions: SettingsActions;
  /**
   * The office layout's frame bag (useOffice().bag). The Show revenue totals rows are the frame's own `shRevRows`: the layout
   * draws P-118 from its own state, so a switch has to open the popup from those rows, not from rows this page builds.
   */
  bag: Bag;
  ui?: SettingsUi;
  onUi?: (patch: Partial<SettingsUi>) => void;
  offline?: boolean;
  layout?: SettingsLayout;
}

/** One row of the Roles matrix: a cell per column, each read only here. */
export interface RoleMatrixRow {
  thing: string;
  why: string;
  /** The design's cell fields are optional; the defaults are the live page's: read only (lock true, ctl false, sw false, no sub line). */
  cells: { v: string; sr?: string; lock?: boolean; ctl?: boolean; sw?: boolean; sub?: string }[];
}

/** The single-user choices, as data. Each default is what the live page drew before A50. */
export interface SettingsLayout {
  /** Owner panes drawn, by id. Default: A49's six. `website` and `access` are never drawn for the Owner. */
  panes?: readonly string[];
  /** The app's own Data and backups section (st-backup). Default true. */
  backupSection?: boolean;
  /** (5) Pane ids a viewer who is not the Owner gets. Default: Company only. */
  mine?: readonly string[];
  /** (1) The Roles matrix: its columns and rows. Default: the Owner's own role, read only. */
  roles?: { cols: { name: string; who: string }[]; rows: RoleMatrixRow[] };
  /** (2) The Payments state. Default: Off, no service, the switch disabled. `line` is the words under the switch (default: `state`); `dis` the switch's disabled flag (default true). */
  payments?: { state: string; on?: boolean; dis?: boolean; line?: string };
  /** (3) The rate groups: a name and the setting ids, with or without their dash (PRC-1 or PRC1). Default: the live groups. */
  groups?: readonly (readonly [name: string, ids: string])[];
  /** (4) Draw the Time zone row. Default true. */
  timeZoneRow?: boolean;
}

/** A49's six panes, in the design's order: the only panes the live page draws. */
export const PANES: readonly (readonly [id: string, label: string])[] = [
  ["company", "Company"], ["roles", "Roles and visibility"], ["rates", "Rates and settings"], ["paperwork", "Paperwork rules"], ["documents", "Documents and numbering"], ["payments", "Payments"],
];
/**
 * The design's other pane ids: its own Data block, A50's panes and the design's `access`. Every `pgIs.<id>` below is false, always, so the
 * board's blocks for them are never drawn (A49, coordinator 2026-12-09): a URL naming one opens Company instead.
 * `areas` (A60a) is the live page's own pane, for the Owner/Admin: not in PANES and not in the sample's layout, so the sample build never draws it.
 */
const REGISTRY: readonly (readonly [id: string, label: string])[] = [
  ...PANES, ["data", "Data and backups"], ["sources", "Data sources"], ["website", "Website"], ["ready", "Getting ready"], ["lists", "Lists"], ["notices", "Notifications"],
  ["storm", "Storm and map data"], ["areas", "Areas"], ["words", "Words"], ["profile", "Your profile"], ["access", "Your access"],
];
/** Never drawn, whatever the input lists: the Website pane is A23's, and the Owner has no `access` pane. */
const NEVER_OWNER = ["website", "access"];
/** "Data and backups": not the design's Data block but the page's own section (SettingsPage.tsx: the backup notice, the copies and the export). */
export const BACKUP: readonly [id: string, label: string] = ["st-backup", "Data and backups"];
/** The addresses that open that section: /settings/st-backup (the Index link, with /settings#st-backup) and the old /settings/data, unless the design's Data block is drawn. */
const BACKUP_IDS = ["st-backup", "data"];
/** Panes only the Owner or an Admin gets: a viewer who is not the Owner never draws them, whatever `layout.mine` lists. */
const OWNER_ONLY = ["data", "sources", "words", "areas"];
/** A viewer who is not the Owner sees the company's name and contacts, as the server lets them read it. */
const OTHER_SEATS: readonly string[] = ["company"];

/** The rate groups, by id (the design's groups; Commission carries all seven COM lines). */
export const GROUPS: readonly (readonly [name: string, ids: string])[] = [
  ["Quotes", "PRC-1 PRC-2 PRC-3 PRC-5 PRC-6 PRC-7 PRC-8 PRC-9 PRC-10 PRC-11 CLK-10"],
  ["Labor", "LAB-1 LAB-2 LAB-3 LAB-4 LAB-5 LAB-6 LAB-7"],
  ["Materials", "QTY-3 QTY-6 MAT-2 MAT-4 MAT-5 MAT-7"],
  ["Material orders", "CLK-3 CLK-4 CLK-5 CLK-6 CLK-11"],
  ["Deposits and payments", "MNY-6 MNY-7 MNY-4 MNY-8 CLK-8 CLK-9"],
  ["Commission", "COM-1 COM-2 COM-3 COM-4 COM-5 COM-6 COM-7"],
  ["Permits", "PRM-1 PRM-2"],
  ["Documents", "NUM-1"],
  ["Photos", "PHO-1 PHO-2 PHO-3 PHO-4"],
  ["Duplicates and pins", "DUP-1 DUP-2"],
  ["Storm data", "STM-1"],
  ["Montana rules", "MTR-1 MTR-2 MTR-3 MTR-4 MTR-5"],
];
const PAPERWORK_IDS = ["CLK-3", "CLK-4", "CLK-5", "CLK-8", "CLK-6", "CLK-9", "CLK-10", "CLK-11"];
const PAYMENT_IDS = ["MNY-6", "MNY-7", "MNY-4", "MNY-8"];

const PER_SQUARE = ["PRC-1", "PRC-2", "PRC-3", "LAB-1", "LAB-3"];
const key = (id: string) => id.replace(/-/g, "");
const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const notSet = (v: string | null | undefined) => (v && v.trim() ? v : null);
/** The calendar day of a stored time (an ISO string) in the company's time zone, as YYYY-MM-DD; a missing or unknown zone reads in Central, the company's home zone. */
function dayIn(iso: string, zone: string | null | undefined): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso.slice(0, 10);
  const parts = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  try {
    return parts(zone && zone.trim() ? zone : "America/Chicago");
  } catch {
    return parts("America/Chicago");
  }
}

const CO_READ_ONLY = "Only the Owner or an Admin changes the company identity.";

/** A figure with its unit word, the word singular for exactly one. */
const counted = (n: string, one: string, many: string) => `${n} ${n === "1" ? one : many}`;
/** A whole or decimal count, trimmed to two places (8, 1.5, 0.25). */
const trim = (n: number) => String(Math.round(n * 100) / 100);

/**
 * One entry of an object-valued constant, read from the unit its key names (docs/spec/constants.md, "Photo and backup limits"
 * and the storm walk list): bytes in decimal GB and MB (1 GB = 10^9, 1 MB = 10^6), metres, hours, seconds, days, years, percent, points.
 * Any other key reads as its own words, so a new shape never shows braces.
 */
function entryShown(key: string, raw: unknown): string {
  const t = String(raw);
  if (!/^-?\d+(\.\d+)?$/.test(t)) return t;
  const n = Number(t);
  const k = key.toLowerCase();
  if (k.endsWith("bytes")) return n >= 1e9 ? `${trim(n / 1e9)} GB` : n >= 1e6 ? `${trim(n / 1e6)} MB` : n >= 1e3 ? `${trim(n / 1e3)} KB` : counted(t, "byte", "bytes");
  if (k.endsWith("meters")) return `${t} m`;
  if (k.endsWith("hours")) return counted(t, "hour", "hours");
  if (k.endsWith("seconds")) return counted(t, "second", "seconds");
  if (k.endsWith("days")) return counted(t, "day", "days");
  if (k.endsWith("years")) return counted(t, "year", "years");
  if (k.endsWith("percent")) return `${t}%`;
  if (k.endsWith("perinch")) return `${t} points per inch`;
  if (k.startsWith("cap")) return `${t} ${k.endsWith("points") ? "points " : ""}at most`;
  if (k === "floor") return `${t} at least`;
  if (k.endsWith("points")) return counted(t, "point", "points");
  return `${key.replace(/([A-Z])/g, " $1").toLowerCase()} ${t}`;
}

/** A value as the list shows it: the page's own words, a number as typed, LAB-4's band as its rise, an object by the unit its keys name. */
function shown(id: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    const o = v as { rise?: string; inclusive?: boolean };
    if (o.rise) return `${o.rise}/12${o.inclusive ? " and under" : ""}`;
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => entryShown(k, x)).join(", ");
  }
  return String(v);
}

/** The kind of figure a typed line holds, read from the line's own name (the signed list's Constant column): the format hint and the saved value both use it. */
type UnitKind = "percent" | "days" | "hail" | "dollars" | "plain";
function unitKind(l: { id: string; name: string; customizable?: boolean }): UnitKind {
  if (l.id === "LAB-2") return "plain";
  if (l.customizable || PER_SQUARE.includes(l.id)) return "dollars";
  const n = l.name.toLowerCase();
  if (/%|percent|margin|overhead|waste/.test(n)) return "percent";
  if (/\bdays\b/.test(n)) return "days";
  if (/hail size/.test(n)) return "hail";
  if (/\b(price|rate|rates|amount|amounts|cost|fee)\b/.test(n)) return "dollars";
  return "plain";
}

/** The "Format:" line of the Set sheet, from the line's own unit. */
export function formatHint(l: { id: string; name: string; customizable?: boolean }): string {
  if (l.id === "LAB-2") return "a rise per 12, such as 6.50";
  switch (unitKind(l)) {
    case "percent": return "a percent, such as 25";
    case "days": return "a whole number of days, such as 30";
    case "hail": return "a hail size in inches, such as 1.5 or 3/4";
    case "dollars": return "dollars, such as 385.00";
    default: return "a number or text, as the line states it";
  }
}

/** The text the Set sheet and the list show for one line's value (null when none): a typed or custom value carries its unit. */
export function lineValueText(l: SettingsLine, custom = l.source === "custom"): string {
  const t = shown(l.id, l.value);
  if (custom) return customShown(l.id, l.value);
  if (l.source !== "typed" || !/^\d+(\.\d+)?$/.test(t)) return t;
  const k = unitKind(l);
  return k === "percent" ? `${t}%` : k === "days" ? counted(t, "day", "days") : k === "dollars" ? `$${t}` : t;
}
function customShown(id: string, v: unknown): string {
  const t = shown(id, v);
  if (PER_SQUARE.includes(id)) return `$${t} per square`;
  if (id === "LAB-2") return `${t}/12`;
  if (/^\d+(\.\d+)?$/.test(t)) return `$${t}`;
  return t;
}

/** Which field of the company sheet a refusal names (the server's reason opens with the field's name); anything else is the sheet's first field. */
export function companyErrorField(message: string): "dname" | "legal" | "laddr" | "phone" | "email" {
  if (/companyEmail|\bemail\b/i.test(message)) return "email";
  if (/companyPhone|\bphone\b/i.test(message)) return "phone";
  if (/legalAddress/i.test(message)) return "laddr";
  if (/legalName/i.test(message)) return "legal";
  return "dname";
}

/** The server's company refusal in the sheet's words: its field key ("companyEmail …") becomes the field's name, and the email rule reads plainly. */
const CO_FIELD_WORDS: readonly [RegExp, string][] = [[/^companyEmail\b/, "The company email"], [/^companyPhone\b/, "The company phone"], [/^legalName\b/, "The legal name"], [/^legalAddress\b/, "The legal address"]];
export function companyErrorText(message: string): string {
  if (/^companyEmail is an email address/.test(message)) return "The company email must be an email address, such as office@example.com.";
  for (const [key, words] of CO_FIELD_WORDS) if (key.test(message)) return message.replace(key, words);
  return message;
}

/** The company sheet is drawn wherever it was opened from (the Company pane, or a licence row on Getting ready), and only while a draft exists. */
export function companySheetShown(shp: Record<string, unknown> | undefined, hasDraft: boolean): boolean {
  return !!shp?.P60 && hasDraft;
}

/** The history as the page lists it, from either row shape: a custom line's before and after, or a typed line's value read against the one before it. */
export function historyLines(rows: readonly HistoryRow[]): { t: string }[] {
  let prev: string | null = null;
  return rows.map((h) => {
    const on = h.created_at ? ` · ${h.created_at.slice(0, 10)}` : "";
    if ("value_after" in h || "value_before" in h) {
      const x = h as { value_before?: string | null; value_after?: string | null; import_file?: string | null };
      const from = x.import_file ? ` · from ${x.import_file}` : ""; // A43: a price set by a price-list import names its file
      return { t: `${x.value_before ?? "signed default"} to ${x.value_after ?? "signed default (restored)"}${from}${on}` };
    }
    const now = (h as { value: string | null }).value ?? null;
    const t = `${prev ?? "not set"} to ${now ?? "not set (cleared)"}${on}`;
    prev = now;
    return { t };
  });
}

/** The one mapping of a setting to its status word: the kit's (settingWord, through settingChip). */
export function lineView(l: SettingsLine, d: { custom: boolean; history: HistoryRow[]; open: (e?: unknown) => void; restore: () => void }) {
  const isSet = l.source !== "unknown" && l.value !== undefined && l.value !== null && l.word !== "Unset";
  const row: SettingRow = { id: l.id, name: l.name, who: l.setters.join(" and ").toLowerCase(), status: l.word };
  const chip = settingChip(row, isSet, d.open);
  const custom = d.custom || l.source === "custom";
  const value = custom ? customShown(l.id, l.value) : isSet ? lineValueText(l, false) : "";
  const hist = historyLines(d.history);
  return {
    key: key(l.id), rid: "pg-row-" + key(l.id), cls: "", name: l.name, code: l.id, codeShort: l.id, known: isSet, unknown: !isSet, value,
    // A Provisional line with its recorded value in hand is known (its value shows) and keeps the server's word; Off (the switch line) likewise.
    status: custom ? "Custom" : isSet && (l.word === "Provisional" || l.word === "Off") ? l.word : chip.word === "set" ? "Set" : chip.word === "provisional" ? "Provisional" : "Unknown",
    word: chip.word, who: cap(l.setters.join(" and ")), chip,
    setLine: custom ? "Custom price · the signed default stays in the history" : "", note: "",
    pb: false, pbHref: "", pbLabel: "", canSet: !!l.typeable && !custom, canAnswer: false,
    hasAct: !!l.typeable || !!l.customizable, set: d.open, answer: d.open, open: d.open,
    hasHist: hist.length > 0, hist, canRestore: custom, restore: d.restore, hol: false, holOpen: false,
  };
}

export function settingsValues(i: SettingsInput): Bag {
  const { viewer, data, actions } = i;
  const owner = viewer.seat === "owner";
  const offline = !!i.offline;
  const L = i.layout ?? {};
  const wanted = owner ? L.panes ?? PANES.map((p) => p[0]) : (L.mine ?? OTHER_SEATS).filter((id) => !OWNER_ONLY.includes(id));
  let panes = REGISTRY.filter((p) => wanted.includes(p[0]) && (!owner || !NEVER_OWNER.includes(p[0])) && p[0] !== "website");
  if (!owner) panes = wanted.map((id) => panes.find((p) => p[0] === id)).filter((p): p is (typeof REGISTRY)[number] => !!p);
  if (!panes.length) panes = REGISTRY.filter((p) => OTHER_SEATS.includes(p[0]));
  // The design's own Data block, when the input draws it, owns /settings/data; otherwise that address opens the app's Data section.
  const dataBlock = owner && panes.some((p) => p[0] === "data");
  const backupSection = owner && L.backupSection !== false;
  const backup = backupSection && !!i.pane && (dataBlock ? ["st-backup"] : BACKUP_IDS).includes(i.pane);
  // A pane that is not drawn (an A50 address the input does not enable, website, any unknown one) opens the first pane (Company).
  const pane = panes.some((p) => p[0] === i.pane) ? (i.pane as string) : panes[0]![0];
  const is: Record<string, boolean> = {};
  // `areas` (A60a) has a key only when the layout draws it, so the bag of a layout without it (the design's, the sample build's) is unchanged, key for key.
  for (const p of REGISTRY) if (p[0] !== "areas" || panes.some((q) => q[0] === "areas")) is[p[0]] = !backup && panes.some((q) => q[0] === p[0]) && p[0] === pane;
  const out: Record<string, unknown> = {
    pgSub: owner ? "Company facts, access and every setting with its code, value and who sets it." : "What you can see about the company.",
    pgNav: [...panes.map((p) => ({ label: p[1], cur: !backup && p[0] === pane ? "page" : null, go: () => actions.go(p[0]) })),
      ...(backupSection ? [{ label: BACKUP[1], cur: backup ? "page" : null, go: () => actions.go(BACKUP[0]) }] : [])],
    pgPaneName: backup ? BACKUP[1] : panes.find((p) => p[0] === pane)![1], pgIs: is, pgBackup: backup, pgAsOf: false, pgOffline: offline, pgCounter: false, pgOwner: owner,
    pgOffLine: "", pgOffLineRev: offline ? "Changing who sees totals needs a connection. Nothing was saved." : "", pgOffLineSave: offline ? "Saving needs a connection. Nothing was saved." : "",
  };

  // Company: every row from the company record, the legal store and the contacts. "Not set" only after that source was read and
  // has nothing; a source that has not arrived draws "unknown", and one that failed draws "unavailable" (invariant 6).
  const c = data.company, lv = data.legal?.values, ct = data.legal?.contacts;
  const state = (src: SourceName): string | null => (data[src] ? null : data.unavailable?.[src] ? "unavailable" : "unknown");
  const sCo = state("company"), sLe = state("legal");
  const lic1 = notSet(c?.city_license_no), lic2 = notSet(c?.excise_license_no);
  const support = [notSet(ct?.supportEmail), notSet(ct?.supportPhone)].filter(Boolean).join(" · ") || null;
  const bk = data.booking;
  const booking = bk ? [notSet(bk.email), notSet(bk.phone)].filter(Boolean).join(" · ") || null : null;
  /** [label, value, the source's state when unread, sub line] */
  const coRows: [string, string | null, string | null, string][] = [
    ["Display name", c?.name ?? null, sCo, "Shown on screens and document headers."],
    ["Legal name", notSet(lv?.legalName) ?? notSet(c?.legal_name), sLe, "Shown where a legal name belongs."],
    ["Legal address", notSet(c?.legal_address), sCo, ""],
    ["Business form", notSet(lv?.businessForm), sLe, ""],
    ["Signer", notSet(lv?.signerName), sLe, ""],
    ["Signer's title", notSet(lv?.signerTitle), sLe, ""],
    ["City contractor license number", lic1, sCo, ""],
    ["State excise license number", lic2, sCo, ""],
    ...(L.timeZoneRow === false ? [] : ([["Time zone", notSet(c?.time_zone), sCo, ""]] as [string, string | null, string | null, string][])),
    ["Phone", notSet(ct?.companyPhone), sLe, ""],
    ["Email", notSet(ct?.companyEmail), sLe, ""],
    ...(support ? ([["Support contact", support, null, ""]] as [string, string | null, string | null, string][]) : []),
    // Once read (Owner and Admin), the booking contact always has a row: its text, or "Not set" (the Copy booking contact button says so too).
    ...(bk ? ([["Booking contact", booking, null, "Copied from Tools for booking requests."]] as [string, string | null, string | null, string][]) : []),
  ];
  // A value in hand is shown even when it came from the column while the legal store is unread; only an empty value takes the state's word.
  Object.assign(out, {
    pgCo: coRows.map(([k, v, st, sub]) => ({ k, v: v ?? st ?? "Not set", cls: v ? "" : "pg-ns", sub, hasSub: !!sub })),
    // Only the Owner or an Admin saves the company (PATCH /api/company is theirs): any other role reads it, and the edit button says why it does nothing.
    pgCoPractice: !owner ? CO_READ_ONLY : sCo || (lic1 && lic2) ? "" : "Real agreements stay practice copies until both numbers are entered.",
    pgCoEdit: (e?: unknown) => (owner ? actions.editCompany(e) : actions.notice?.(CO_READ_ONLY)),
    hasSupport: !!support, hasBooking: !!bk,
  });

  // Labor warranty: unknown until read; "Not set" with the offer only after a read that says not set; then the years with Change.
  const lw = data.laborWarranty, sLw = state("laborWarranty"), years = lw?.years ?? null, unset = !!lw && years === null;
  const sug = lw?.suggestion ?? { defaultYears: 5, otherYears: 10 };
  const ui = i.ui ?? NO_SETTINGS_UI, onUi = i.onUi ?? (() => {});
  const editing = unset || (!!lw && ui.wyEdit);
  const word = (n: number) => `${n} ${n === 1 ? "year" : "years"}`;
  const save = () => {
    if (offline || !lw) return;
    const t = String(ui.wyVal ?? "").trim().replace(/\s*years?$/i, "");
    if (!/^\d{1,2}$/.test(t) || Number(t) < 1) { onUi({ wyErr: "Enter 1 to 99 years." }); return; }
    onUi({ wyErr: "", wyEdit: false, wyVal: null });
    actions.setLaborWarranty(Number(t));
  };
  Object.assign(out, {
    pgWyUnset: unset, pgWyShow: !!lw && !unset, pgWyNow: lw && !unset ? word(years!) : "", pgWyEditing: editing,
    pgWyHelp: !lw ? `Labor warranty years is ${sLw}.` : unset ? `Suggested: ${word(sug.defaultYears)}. Accept it or type another.` : `${word(sug.otherYears)} is the standard other choice.`,
    pgWyUnsetLine: "Labor warranty years is not set.", pgWyVal: ui.wyVal ?? (lw && !unset ? String(years) : ""), pgWyBad: ui.wyErr ? "true" : "false", pgWyErr: ui.wyErr,
    pgWyIn: (e?: { target?: { value?: string } }) => onUi({ wyVal: e?.target?.value ?? "", wyErr: "" }),
    pgWyChange: () => { if (lw) onUi({ wyEdit: true, wyVal: null, wyErr: "" }); }, pgWyCancel: () => onUi({ wyEdit: false, wyVal: null, wyErr: "" }),
    pgWyAccept: () => { if (!offline && unset) actions.setLaborWarranty(sug.defaultYears); }, pgWyAcceptLabel: unset ? `Accept ${word(sug.defaultYears)}` : "",
    pgWyClear: () => { if (!offline && lw) { onUi({ wyEdit: false, wyVal: null, wyErr: "" }); actions.setLaborWarranty(null); } },
    pgWyCanClear: !!lw && !unset && editing, pgWyChangeBtn: !!lw && !unset && !editing, pgWySave: save,
    pgMfgOpts: [], hasManufacturerRegistration: false,
  });

  // Roles and visibility: the Owner's own role, read only. No cell offers a change.
  const ROWS: [string, string, string][] = [
    ["Company totals (paid, outstanding, revenue)", "Full", "Set with Show revenue totals, below."],
    ["Customer amounts", "Full", "Estimate, quote, contract and change-order amounts, and customer rates."],
    ["Sales commission", "Full", "Read only."],
    ["Supplier prices, labor rates and purchase costs", "Full", ""],
    ["Margin and overhead", "Full", ""],
    ["Payments", "Amounts", "Recording a payment stays with the Owner and an Admin."],
    ["Approve quotes", "Yes", "Fixed: the Owner, an Admin or the Project manager approves a quote version."],
    ["Approve change orders", "Yes", "Fixed: the Owner or an Admin approves a change order."],
  ];
  // The switches are the frame's own rows (bag.shRevRows): the layout wires each switch and draws its P-118 confirm from its own state.
  const frameRows = Array.isArray(i.bag?.shRevRows) ? (i.bag.shRevRows as Bag[]) : [];
  Object.assign(out, {
    pgMxCols: L.roles ? L.roles.cols.map((c) => ({ ...c })) : [{ name: "Owner", who: viewer.name + " · fixed" }],
    pgMx: (L.roles?.rows ?? ROWS.map(([thing, v, why]): RoleMatrixRow => ({ thing, why, cells: [{ v }] }))).map((r) => ({
      thing: r.thing, why: r.why, hasWhy: !!r.why, cells: r.cells.map((c) => { const lock = c.lock ?? true; return { v: c.v, lock, ctl: c.ctl ?? false, sw: c.sw ?? false, sub: c.sub ?? "", hasSub: !!c.sub, sr: c.sr ?? (lock ? ", fixed. Read only." : "") }; }),
    })),
    pgRp: { title: "", now: "", lvl: false, opts: [], swLine: "", btn: "Apply" }, pgRpApply: () => {},
    pgRevRows: frameRows.map((r) => ({ ...r, id: "pg-rev-" + String(r.id).replace(/^sv-rev-/, ""), pop: r.on === "true" ? null : "dialog", dis: offline })),
    pgVa: [], pgGrantLine: "",
  });

  // Rates and settings: the live list, grouped; custom value, history and restore on each custom row.
  const lines = data.settings?.settings ?? null;
  const customs = new Set(data.rates?.custom ?? []);
  const byId = new Map<string, ReturnType<typeof lineView>>();
  for (const l of lines ?? []) {
    byId.set(l.id, lineView(l, { custom: customs.has(l.id), history: data.history?.[l.id] ?? [], open: (e) => actions.openSetting(l.id, e), restore: () => actions.restoreRate(l.id) }));
  }
  // A setting id matches with or without its dash (PRC-1, PRC1).
  const byKey = new Map([...byId].map(([id, v]) => [key(id), v]));
  const rowsOf = (ids: string[]) => ids.filter((id) => byKey.has(key(id))).map((id) => byKey.get(key(id))!);
  const groups = (L.groups ?? GROUPS).map(([name, ids]) => { const rows = rowsOf(ids.split(" ")); return { name, n: rows.length, rows }; }).filter((g) => g.n > 0);
  const failed = !!data.failed && !lines;
  Object.assign(out, {
    pgCounter: is.rates, pgGroups: groups, pgRReady: !!lines, pgRLoading: !lines && !failed, pgRUnavailable: failed, pgRetry: () => actions.retry(),
    shSetCount: lines ? `${lines.filter((l) => l.source === "unknown" || l.word === "Unset").length} held at unknown` : "", shSetWhoSets: "",
  });

  // Paperwork rules, numbering and payments rows (the same live lines).
  let A: ReturnType<typeof lineView>[] = [], B: ReturnType<typeof lineView>[] = [];
  if (is.paperwork) A = rowsOf(PAPERWORK_IDS).map((r) => ({ ...r, canAnswer: false, hasAct: r.canSet }));
  if (is.documents) A = rowsOf(["NUM-1"]);
  if (is.payments) { A = rowsOf(PAYMENT_IDS.slice(0, 2)); B = rowsOf(PAYMENT_IDS.slice(2)); }
  Object.assign(out, {
    pgRowsA: A, pgRowsB: B, pgHasA: A.length > 0, pgHasB: B.length > 0,
    pgRules: [] as { t: string }[],
    pgSign: { cls: "kit-chip sv-f", label: "unknown · Counsel sign-off · counsel", aria: "Counsel sign-off, unknown", open: () => {} },
    pgSignLine: "The sign-off is not on file. Counsel decides.",
    pgHolX: "false", pgHolLabel: "", pgHolToggle: () => {}, pgHol: [],
  });

  // Documents: the Spanish paperwork versions have no server source, so they stay off.
  Object.assign(out, { pgWv: [], hasSpanishVersions: false, pgWvS: { title: "", now: "", btn: "Save as a new version" }, pgWvSave: () => {} });

  // Payments: reads Off and names no service.
  const pay = L.payments ?? { state: "Off", on: false };
  Object.assign(out, { pgCapDis: pay.dis ?? true, pgCapOn: pay.on ? "true" : "false", pgCapLine: pay.line ?? pay.state, pgCapToggle: () => {}, paymentsState: pay.state });

  // Data and backups: the notice, the copies and the export, drawn by SettingsPage (pgBackup), not by the design's Data block.
  // Owner/Admin only: any other viewer gets none of it, even when the caller passed it (defence in depth).
  const b = owner ? data.backups : null, sBk = owner ? state("backups") : null;
  const last = b?.runs?.[0];
  // Until the read arrives (or when it failed) nothing is claimed about the copies: unknown, never "not set up" or "none yet".
  const copies = !owner ? [] : b
    ? [["Offsite copy", last ? (last.offsite ? "set up" : "not set up") : "not set up"], ["Second offsite copy", "not set up"]].map(([name, st]) => ({ name, state: st, last: "Last result: " + (last && name === "Offsite copy" ? last.status : "none yet") }))
    : ["Offsite copy", "Second offsite copy"].map((name) => ({ name, state: sBk!, last: "Last result: " + sBk }));
  Object.assign(out, {
    pgExport: (e?: unknown) => actions.exportRecords(e),
    hasBackupNote: !!b, pgBackupNote: b ? { level: b.notice.level, message: b.notice.message } : null,
    pgBackupLine: !owner ? "" : "Every record, and every photo synced by the moment you ask; a large export comes in parts.",
    pgCopies: copies,
  });

  // Data and backups: the backups disk and the drill's records, from the server's own answer. Unknown stays unknown: a null or absent disk
  // draws "unknown" and never a figure; no restore check is "none yet" only when the server sent an empty list.
  const gb = (n: number) => (n / 1e9).toFixed(1) + " GB";
  const disk = b?.disk;
  Object.assign(out, {
    pgDiskLine: !owner ? "" : disk ? `${disk.usedPct}% of the backup disk is used \u00b7 ${gb(disk.freeBytes)} free of ${gb(disk.totalBytes)}` : `Backup disk space: ${b ? "unknown" : sBk}`,
    pgRestoreChecks: (b?.restoreChecks ?? []).map((r) => ({ t: `${dayIn(r.checkedAt, c?.time_zone)} \u00b7 ${r.result}${r.detail ? " \u00b7 " + r.detail : ""}` })),
    pgRestoreLine: !owner ? "" : !b ? `Restore checks: ${sBk}` : !b.restoreChecks ? "Restore checks: unknown" : b.restoreChecks.length ? "" : "No restore check has been recorded yet.",
  });

  // Data sources (Owner/Admin): the City's permit and parcel stores. Counts, dates and results only; a refresh starts on a press, never on a timer.
  const ci = owner ? data.city : null, sCi = state("city");
  const cityRow = (k: "permits" | "parcels", noun: string, btn: string) => {
    const x = ci?.[k], run = x?.lastRun, busy = run?.state === "running";
    const asOf = x?.store ? `${noun} \u00b7 City data as of ${x.store.dataAsOf ?? "unknown"}${x.store.rowCount != null ? ` \u00b7 ${x.store.rowCount.toLocaleString("en-US")} rows` : ""}` : ci ? `${noun} \u00b7 No copy stored yet` : `${noun} \u00b7 City data: ${sCi}`;
    const up = k === "permits" && ci ? ` \u00b7 last export uploaded: ${ci.lastUpload ? ci.lastUpload.uploadedAt.slice(0, 10) : "none yet"}` : "";
    const res = run?.state === "done" ? x?.message ?? "" : "";
    return {
      key: k, line: asOf + up + (ci?.credit ? " \u00b7 " + ci.credit : ""), btn, busy, pct: "0", pctText: "", res, hasRes: !!res && !busy,
      down: run?.state === "failed", downLine: run?.state === "failed" ? x?.message ?? "City data unavailable." : "", dis: offline || busy, label: busy ? "Refreshing\u2026" : btn,
      go: () => { if (!offline && !busy) actions.refreshCity?.(k); },
    };
  };
  const up = ci?.lastUpload;
  const upRes = up && up.matched != null && up.unmatched != null ? `${up.matched} matched \u00b7 ${up.unmatched} not matched` : "";
  const P = cityRow("permits", "Permits", "Refresh City permits"), C = cityRow("parcels", "Parcels", "Refresh City parcels");
  Object.assign(out, owner ? {
    pgSrcRows: ci ? [P, C] : [], pgSrcP: P, pgSrcC: C,
    pgSrcU: ci ? { busy: false, pct: "0", pctText: "", res: upRes, hasRes: !!upRes, down: false, downLine: "", name: "No file chosen", dis: offline } : { busy: false },
    pgSrcErr: "", pgSrcOff: offline ? "Refreshing or uploading needs a connection. Nothing was changed." : "",
    pgSrcFile: (e?: unknown) => { if (!offline) actions.uploadCityExport?.(e); },
  } : { pgSrcRows: [], pgSrcP: { busy: false }, pgSrcC: { busy: false }, pgSrcU: { busy: false }, pgSrcErr: "", pgSrcOff: "", pgSrcFile: () => {} });

  // Getting ready: the two licence numbers on the company record. The peddler licence has no source (W56 defers it) and the counsel and CPA
  // question lists have none: all off, with no sample row.
  // "Not required" has no route that keeps it, so the board's button is wrapped by the port gate (hasLicenceNotRequired) and left off.
  const licRow = (name: string, v: string | null) => ({ name, state: v ? "No. " + v : "Not entered", warn: false, open: !v, dis: offline, cls: v ? "" : "pg-ns", add: (e?: unknown) => actions.editCompany(e), none: () => {}, undo: false, clear: () => {} });
  Object.assign(out, {
    pgLic: c ? [licRow("City contractor license", lic1), licRow("State excise license", lic2)] : [], hasPeddlerLicence: false, hasLicenceNotRequired: false,
    hasQuestionLists: false, pgQc: [], pgQa: [], pgQcN: "", pgQaN: "",
  });

  // Lists: the lead sources, from GET /api/lead-sources (owner-finish-lead-sources). The Owner adds, renames, retires and restores; a retired source
  // reads as retired and stays on the records that have it. GET /api/sources is the public-data source list, not this one, and a task list is each
  // person's own: neither is drawn. Retire reasons and the default person for new leads have no source.
  const ls = data.leadSourceList ?? null;
  const lsOff = offline || !ls;
  const leadItems = (ls ?? []).map((e) => ({
    t: e.label, retired: e.retired, live: !e.retired, renA: "Rename " + e.label, retA: "Retire " + e.label, resA: "Restore " + e.label,
    // Other is the name-it fallback: it may be renamed or retired; retiring it warns first and goes through on Acknowledge (362).
    dis: lsOff, ren: (ev?: unknown) => { if (!lsOff) actions.renameLeadSource?.(e.key, ev); }, ret: () => { if (!lsOff) actions.setLeadSourceRetired?.(e.key, !e.retired); },
  }));
  const lsRetired = leadItems.filter((x) => x.retired).length;
  Object.assign(out, {
    pgLists: !is.lists ? [] : [{ key: "sources", name: "Lead sources", n: ls ? `${leadItems.length - lsRetired} in use${lsRetired ? `, ${lsRetired} retired` : ""}` : state("leadSourceList") ?? "unknown", dis: lsOff, add: (ev?: unknown) => { if (!lsOff) actions.addLeadSource?.(ev); }, items: leadItems }],
    hasRetireReasons: false, hasRetireNote: false, hasDefaultLeadPerson: false, pgLeadOpts: [], pgLsS: { title: "", btn: "Add" }, pgListSave: () => {},
  });

  // Notifications: one column, the viewer's own choices (the choices route answers for the caller only). The kind's words come from the caller.
  const nc = data.notices, sNo = state("notices");
  const nLabel = (k: string) => data.noticeLabels?.[k] ?? k;
  Object.assign(out, {
    pgNx: (nc?.choices ?? []).map((ch) => ({ label: nLabel(ch.kind), cells: [{ off: false, sw: true, lock: false, on: ch.on ? "true" : "false", aria: nLabel(ch.kind) + " for you", dis: offline, toggle: () => { if (!offline) actions.setNotice?.(ch.kind, !ch.on); } }] })),
    pgMyNotices: (nc?.choices ?? []).filter((ch) => ch.on).map((ch) => ({ t: nLabel(ch.kind) })),
    // The pointer to the Notifications pane is drawn only while that pane is (it is off until its port gate).
    pgMyNoticesLine: nc ? (panes.some((p) => p[0] === "notices") ? "These are the notices you get. Change them in Notifications." : "These are the notices you get.") : `Your notices are ${sNo}.`,
  });

  // Storm and map data: the credit and the source checks as the server sent them. The alert distance and hail settings have no verified route: off.
  const sm = data.storm, smCredit = sm?.credit === undefined ? [] : typeof sm.credit === "string" ? [sm.credit] : [...sm.credit];
  Object.assign(out, {
    pgCredits: sm ? [...smCredit, ...sm.sources.map((x) => (x.ok ? `${x.source} \u00b7 checked ${x.checkedAt ? x.checkedAt.slice(0, 10) : "unknown"}` : `${x.source} \u00b7 unavailable`))].map((t) => ({ t })) : [],
    hasAlertSettings: false, hasStormRows: !!is.storm && A.length > 0, /* the Storm pane's own rows: A is the shared row list the board draws under the heading */ pgAlertNow: "unknown", pgAlertVal: "", pgAlertBad: "false", pgAlertErr: "", pgAlertIn: () => {}, pgAlertSave: () => {}, pgHailOpts: [], pgHailLine: "Not set up: no setting is kept for it yet.",
  });

  // Words (Owner/Admin): every word of the files, the company's changed text over it. Paperwork is read only. The server keeps no author or date
  // on the list, so none is drawn.
  const wd = owner ? data.words : null, sWd = state("words");
  const q = (ui.wq ?? "").trim().toLowerCase(), onlyCh = !!ui.wch;
  const wAll = wd ? Object.keys(wd.files.en).sort().map((k) => {
    const ch = k in wd.changes.en || k in wd.changes.es, paper = /^paper\./.test(k);
    return { key: k, where: k.split(".")[0]!, en: wd.changes.en[k] ?? wd.files.en[k]!, es: wd.changes.es[k] ?? wd.files.es[k] ?? "", changed: ch, paper };
  }) : [];
  const wl = wAll.filter((r) => (!onlyCh || r.changed) && (!q || [r.where, r.en, r.es].some((t) => t.toLowerCase().includes(q))));
  const wShow = Math.min(wl.length, ui.wn ?? 25), nCh = wAll.filter((r) => r.changed).length;
  Object.assign(out, {
    pgWq: ui.wq ?? "", pgWqIn: (e?: { target?: { value?: string } }) => onUi({ wq: e?.target?.value ?? "", wn: 25 }), pgWch: onlyCh ? "true" : "false", pgWchToggle: () => onUi({ wch: !onlyCh, wn: 25 }),
    pgWcount: wd && wl.length ? `Showing 1 to ${wShow} of ${wl.length.toLocaleString("en-US")}${onlyCh || q ? ` matching \u00b7 ${wAll.length.toLocaleString("en-US")} words in all` : " words"} \u00b7 ${nCh} changed` : "",
    pgWnone: owner && !wl.length, pgWnoneLine: !owner ? "" : !wd ? `Words are ${sWd}.` : onlyCh && !q ? "No word has been changed yet." : q ? `No word matches \u201c${ui.wq ?? ""}\u201d.` : "",
    pgWmore: wl.length > wShow, pgWmoreGo: () => onUi({ wn: (ui.wn ?? 25) + 25 }), pgWmoreLabel: `Show ${Math.min(25, wl.length - wShow)} more`,
    pgWrows: wl.slice(0, wShow).map((r) => ({
      key: r.key, where: r.where, en: r.en, es: r.es, changed: r.changed, chLine: r.changed ? "Changed" : "", paper: r.paper, edit: !r.paper, hist: !r.paper && r.changed, dis: offline,
      edA: "Edit " + r.en, histA: "History of " + r.en, backA: "Back to the built-in word for " + r.en,
      edGo: (e?: unknown) => actions.editWord?.(r.key, e), histGo: () => {}, back: () => { if (!offline) actions.wordBack?.(r.key); },
    })),
    pgWS: { btn: "Save", title: "", where: "", built: "", marks: "" }, pgWordSave: () => {}, pgWH: { title: "", rows: [], now: "" },
  });

  // Your profile: the name and role the session knows, and the language. The name and password are changed by the block the page draws under this pane (ProfileBlock.tsx, Better Auth's own routes); phone and sign-in email have no route: off.
  const meL = data.me?.language;
  Object.assign(out, {
    pgMe: [["Name", viewer.name], ["Role", viewer.roleName]].map((r) => ({ k: r![0], v: r![1] })), pgMeName: viewer.name, pgMeRole: viewer.roleName, hasProfileContact: false,
    pgLangOpts: meL ? ([["English", "en"], ["Espa\u00f1ol", "es"]] as const).map(([label, code]) => ({ label, pressed: meL === code ? "true" : "false", dis: offline, pick: () => { if (!offline && meL !== code) actions.setLanguage?.(code); } })) : [],
    pgAlertsHere: false, hasDeviceAlerts: false, hasRoleNotices: false, hasEffectiveFrom: false, hasLicenceExpiry: false, pgAcc: [], pgAdded: [], pgAddedNone: true, hasAccessRows: false, pgRevMine: "",
    pgFld: {}, pgFerr: {}, pgFbad: {}, pgLicS: { title: "" }, pgAnsS: { title: "" },
  });
  return out;
}
