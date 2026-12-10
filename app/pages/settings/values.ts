// Settings, part 1 (A49): the values the generated board's Page(v) and PageAfter(v) read, built from the server's own
// answers. A pure builder: no request, no hook, no DOM. The route fetches the data and supplies the actions; the sample
// build keeps drawing from app/ui/legacy/Settings.logic.ts, and nothing here reads that file's sample rows.
//
// A part with no server source sets its `has*` flag false (or leaves its list empty) and draws its first-use state:
// the Spanish paperwork versions, the booking contact, the support contact until A20c supplies it, the rules pack.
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
export type SourceName = "company" | "legal" | "laborWarranty" | "backups";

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
  backups: { notice: { level: "ok" | "warn" | "alert"; message: string }; runs: { status: string; finishedAt: string | null; offsite: boolean }[] } | null;
  laborWarranty: { years: number | null; display: string; suggestion: { defaultYears: number; otherYears: number } } | null;
  /** The booking contact (A22, GET /api/tools/booking-contact), read for the Owner and Admin only. Absent: not read, so no row is drawn. */
  booking?: { email: string | null; phone: string | null } | null;
}

export interface SettingsActions {
  go(pane: string): void;
  retry(): void;
  editCompany(e?: unknown): void;
  openSetting(id: string, e?: unknown): void;
  restoreRate(id: string): void;
  /** null clears it. */
  setLaborWarranty(years: number | null): void;
  exportRecords(e?: unknown): void;
}

/** Typing in the labor warranty field, kept by the route between renders. */
export interface SettingsUi {
  wyEdit: boolean;
  wyVal: string | null;
  wyErr: string;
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
}

/** A49's six panes, in the design's order: the only panes the live page draws. */
export const PANES: readonly (readonly [id: string, label: string])[] = [
  ["company", "Company"], ["roles", "Roles and visibility"], ["rates", "Rates and settings"], ["paperwork", "Paperwork rules"], ["documents", "Documents and numbering"], ["payments", "Payments"],
];
/**
 * The design's other pane ids: its own Data block, A50's panes and the design's `access`. Every `pgIs.<id>` below is false, always, so the
 * board's blocks for them are never drawn (A49, coordinator 2026-12-09): a URL naming one opens Company instead.
 */
const NEVER_DRAWN = ["data", "sources", "website", "ready", "lists", "notices", "storm", "words", "profile", "access"];
/** "Data and backups": not the design's Data block but the page's own section (SettingsPage.tsx: the backup notice, the copies and the export). */
export const BACKUP: readonly [id: string, label: string] = ["st-backup", "Data and backups"];
/** The addresses that open that section: /settings/st-backup (the Index link, with /settings#st-backup) and the old /settings/data. */
const BACKUP_IDS = ["st-backup", "data"];
/** A viewer who is not the Owner sees the company's name and contacts, as the server lets them read it. */
const OTHER_SEATS: readonly (readonly [string, string])[] = [PANES[0]!];

/** The rate groups, by id (the design's groups; Commission carries all seven COM lines). */
const GROUPS: readonly (readonly [name: string, ids: string])[] = [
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
];
const PAPERWORK_IDS = ["CLK-3", "CLK-4", "CLK-5", "CLK-8", "CLK-6", "CLK-9", "CLK-10", "CLK-11"];
const PAYMENT_IDS = ["MNY-6", "MNY-7", "MNY-4", "MNY-8"];

const PER_SQUARE = ["PRC-1", "PRC-2", "PRC-3", "LAB-1", "LAB-3"];
const key = (id: string) => id.replace(/-/g, "");
const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const notSet = (v: string | null | undefined) => (v && v.trim() ? v : null);

/** A value as the list shows it: the page's own words, a number as typed, LAB-4's band as its rise. */
function shown(id: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    const o = v as { rise?: string; inclusive?: boolean };
    return o.rise ? `${o.rise}/12${o.inclusive ? " and under" : ""}` : JSON.stringify(v);
  }
  return String(v);
}
function customShown(id: string, v: unknown): string {
  const t = shown(id, v);
  if (PER_SQUARE.includes(id)) return `$${t} per square`;
  if (id === "LAB-2") return `${t}/12`;
  if (/^\d+(\.\d+)?$/.test(t)) return `$${t}`;
  return t;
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
  const value = custom ? customShown(l.id, l.value) : isSet ? shown(l.id, l.value) : "";
  const hist = historyLines(d.history);
  return {
    key: key(l.id), rid: "pg-row-" + key(l.id), cls: "", name: l.name, code: l.id, codeShort: l.id, known: isSet, unknown: !isSet, value,
    status: custom ? "Custom" : chip.word === "set" ? "Set" : chip.word === "provisional" ? "Provisional" : "Unknown",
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
  const panes = owner ? PANES : OTHER_SEATS;
  const backup = owner && !!i.pane && BACKUP_IDS.includes(i.pane);
  // An A50 pane's address (/settings/sources, /settings/words and the rest), or any unknown one, opens the first pane (Company).
  const pane = panes.some((p) => p[0] === i.pane) ? (i.pane as string) : panes[0]![0];
  const is: Record<string, boolean> = {};
  for (const p of PANES) is[p[0]] = !backup && p[0] === pane;
  for (const id of NEVER_DRAWN) is[id] = false;
  const out: Record<string, unknown> = {
    pgSub: owner ? "Company facts, access and every setting with its code, value and who sets it." : "What you can see about the company.",
    pgNav: [...panes.map((p) => ({ label: p[1], cur: !backup && p[0] === pane ? "page" : null, go: () => actions.go(p[0]) })),
      ...(owner ? [{ label: BACKUP[1], cur: backup ? "page" : null, go: () => actions.go(BACKUP[0]) }] : [])],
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
    ["Time zone", notSet(c?.time_zone), sCo, ""],
    ["Phone", notSet(ct?.companyPhone), sLe, ""],
    ["Email", notSet(ct?.companyEmail), sLe, ""],
    ...(support ? ([["Support contact", support, null, ""]] as [string, string | null, string | null, string][]) : []),
    // Once read (Owner and Admin), the booking contact always has a row: its text, or "Not set" (the Copy booking contact button says so too).
    ...(bk ? ([["Booking contact", booking, null, "Copied from Tools for booking requests."]] as [string, string | null, string | null, string][]) : []),
  ];
  // A value in hand is shown even when it came from the column while the legal store is unread; only an empty value takes the state's word.
  Object.assign(out, {
    pgCo: coRows.map(([k, v, st, sub]) => ({ k, v: v ?? st ?? "Not set", cls: v ? "" : "pg-ns", sub, hasSub: !!sub })),
    pgCoPractice: sCo || (lic1 && lic2) ? "" : "Real agreements stay practice copies until both numbers are entered.",
    pgCoEdit: (e?: unknown) => actions.editCompany(e),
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
    pgMxCols: [{ name: "Owner", who: viewer.name + " · fixed" }],
    pgMx: ROWS.map(([thing, v, why]) => ({ thing, why, hasWhy: !!why, cells: [{ v, lock: true, ctl: false, sw: false, sub: "", hasSub: false, sr: ", fixed. Read only." }] })),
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
  const rowsOf = (ids: string[]) => ids.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
  const groups = GROUPS.map(([name, ids]) => { const rows = rowsOf(ids.split(" ")); return { name, n: rows.length, rows }; }).filter((g) => g.n > 0);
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
  Object.assign(out, { pgCapDis: true, pgCapOn: "false", pgCapLine: "Off", pgCapToggle: () => {}, paymentsState: "Off" });

  // Data and backups: the notice, the copies and the export, drawn by SettingsPage (pgBackup), not by the design's Data block.
  const b = data.backups, sBk = state("backups");
  const last = b?.runs?.[0];
  // Until the read arrives (or when it failed) nothing is claimed about the copies: unknown, never "not set up" or "none yet".
  const copies = b
    ? [["Offsite copy", last ? (last.offsite ? "set up" : "not set up") : "not set up"], ["Second offsite copy", "not set up"]].map(([name, st]) => ({ name, state: st, last: "Last result: " + (last && name === "Offsite copy" ? last.status : "none yet") }))
    : ["Offsite copy", "Second offsite copy"].map((name) => ({ name, state: sBk!, last: "Last result: " + sBk }));
  Object.assign(out, {
    pgExport: (e?: unknown) => actions.exportRecords(e),
    hasBackupNote: !!b, pgBackupNote: b ? { level: b.notice.level, message: b.notice.message } : null,
    pgBackupLine: "Every record, and every photo synced by the moment you ask; a large export comes in parts.",
    pgCopies: copies,
  });

  // A50's panes are never drawn (every pgIs of theirs is false); these parts stay first-use so no sample row can reach the page.
  Object.assign(out, {
    pgSrcRows: [], pgSrcP: { busy: false }, pgSrcC: { busy: false }, pgSrcU: { busy: false }, pgSrcErr: "", pgSrcOff: "", pgSrcFile: () => {},
    pgLic: [], pgQc: [], pgQa: [], pgQcN: "0", pgQaN: "0", pgLists: [], pgMyNotices: [], pgMyNoticesLine: "", pgWrows: [], pgWnone: true, pgCredits: [],
    pgMe: [["Name", viewer.name], ["Role", viewer.roleName]].map((r) => ({ k: r![0], v: r![1] })), pgMeName: viewer.name, pgMeRole: viewer.roleName,
    pgLangOpts: [], pgAcc: [], pgAdded: [], pgAddedNone: true, pgAlertsHere: false, pgRevMine: "",
    pgFld: {}, pgFerr: {}, pgFbad: {}, pgLicS: { title: "" }, pgAnsS: { title: "" }, pgLsS: { title: "" },
  });
  return out;
}
