// Settings, part 1 (A49): the values the generated board's Page(v) and PageAfter(v) read, built from the server's own
// answers. A pure builder: no request, no hook, no DOM. The route fetches the data and supplies the actions; the sample
// build keeps drawing from app/ui/legacy/Settings.logic.ts, and nothing here reads that file's sample rows.
//
// A part with no server source sets its `has*` flag false (or leaves its list empty) and draws its first-use state:
// the Spanish paperwork versions, the booking contact, the support contact until A20c supplies it, the rules pack.
import { settingChip, type SettingRow } from "../../kit/SettingChip";
import type { RevenueSwitch, Viewer } from "../../lib/viewer";
import type { PeopleActions } from "../../shell/people";
import { type PopupManager } from "../../shell/popups/manager";
import { NO_REVENUE, type RevenueState, revenueValues } from "../../shell/popups/revenue";
import type { Bag } from "../../ui/runtime";

/** One line of GET /api/settings (server/settings.ts lineView). */
export interface SettingsLine {
  id: string;
  name: string;
  status: string;
  /** The design's word for the line: Set, Provisional or Unset (displayWord). */
  word: string;
  setters: readonly string[];
  holdsBack?: string | null;
  typeable?: boolean;
  customizable?: boolean;
  source: "signed" | "typed" | "custom" | "unknown";
  /** Present only where the role may see it. */
  value?: unknown;
  signedValue?: unknown;
}

export interface HistoryRow {
  value_before: string | null;
  value_after: string | null;
  created_at?: string;
}

/** What the page's routes return, as plain data (null: not read yet). */
export interface SettingsPageData {
  /** True when a read failed: the rates pane says so and offers Retry (that is not the same as none). */
  failed?: boolean;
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
  revenueSwitch: { switches: RevenueSwitch[] } | null;
  backups: { notice: { level: "ok" | "warn" | "alert"; message: string }; runs: { status: string; finishedAt: string | null; offsite: boolean }[] } | null;
  laborWarranty: { years: number | null; display: string; suggestion: { defaultYears: number; otherYears: number } } | null;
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
  /** The revenue switch (A16a), through the shell's own action. */
  people: Pick<PeopleActions, "setRevenue">;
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
  /** The office layout's one popup manager (the P-118 confirm opens on it). */
  m: PopupManager;
  revenue: { state: RevenueState; onState: (patch: Partial<RevenueState>) => void };
  ui?: SettingsUi;
  onUi?: (patch: Partial<SettingsUi>) => void;
  offline?: boolean;
}

/** The design's pane list (Settings.logic.ts pgPanes): the six of A49, then A50's. */
export const PANES: readonly (readonly [id: string, label: string])[] = [
  ["company", "Company"], ["roles", "Roles and visibility"], ["rates", "Rates and settings"], ["paperwork", "Paperwork rules"], ["documents", "Documents and numbering"], ["payments", "Payments"],
  ["data", "Data and backups"], ["sources", "Data sources"], ["website", "Website"], ["ready", "Getting ready"], ["lists", "Lists"], ["notices", "Notifications"], ["storm", "Storm and map data"], ["words", "Words"], ["profile", "Your profile"],
];
const MINE: readonly (readonly [string, string])[] = [["profile", "Your profile"]];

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

/** The one mapping of a setting to its status word: the kit's (settingWord, through settingChip). */
export function lineView(l: SettingsLine, d: { custom: boolean; history: HistoryRow[]; open: (e?: unknown) => void; restore: () => void }) {
  const isSet = l.source !== "unknown" && l.value !== undefined && l.value !== null && l.word !== "Unset";
  const row: SettingRow = { id: l.id, name: l.name, who: l.setters.join(" and ").toLowerCase(), status: l.word, holds: l.holdsBack ?? undefined };
  const chip = settingChip(row, isSet, d.open);
  const custom = d.custom || l.source === "custom";
  const value = custom ? customShown(l.id, l.value) : isSet ? shown(l.id, l.value) : "";
  const hist = d.history.map((h) => ({ t: `${h.value_before ?? "signed default"} to ${h.value_after ?? "signed default (restored)"}${h.created_at ? ` · ${h.created_at.slice(0, 10)}` : ""}` }));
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
  const panes = owner ? PANES : MINE;
  const pane = panes.some((p) => p[0] === i.pane) ? (i.pane as string) : panes[0]![0];
  const is: Record<string, boolean> = {};
  for (const p of PANES) is[p[0]] = p[0] === pane;
  const out: Record<string, unknown> = {
    pgSub: owner ? "Company facts, access and every setting with its code, value and who sets it." : "What you can see and do, and your own profile.",
    pgNav: panes.map((p) => ({ label: p[1], cur: p[0] === pane ? "page" : null, go: () => actions.go(p[0]) })),
    pgPaneName: panes.find((p) => p[0] === pane)![1], pgIs: is, pgAsOf: false, pgOffline: offline, pgCounter: false, pgOwner: owner,
    pgOffLine: "", pgOffLineRev: offline ? "Changing who sees totals needs a connection. Nothing was saved." : "", pgOffLineSave: offline ? "Saving needs a connection. Nothing was saved." : "",
  };

  // Company: every row from the company record, the legal store and the contacts; "Not set" until entered.
  const c = data.company, lv = data.legal?.values, ct = data.legal?.contacts;
  const lic1 = notSet(c?.city_license_no), lic2 = notSet(c?.excise_license_no);
  const support = [notSet(ct?.supportEmail), notSet(ct?.supportPhone)].filter(Boolean).join(" · ") || null;
  const coRows: [string, string | null, string][] = [
    ["Display name", c?.name ?? null, "Shown on screens and document headers."],
    ["Legal name", notSet(lv?.legalName) ?? notSet(c?.legal_name), "Shown where a legal name belongs."],
    ["Legal address", notSet(c?.legal_address), ""],
    ["Business form", notSet(lv?.businessForm), ""],
    ["Signer", notSet(lv?.signerName), ""],
    ["Signer's title", notSet(lv?.signerTitle), ""],
    ["City contractor license number", lic1, ""],
    ["State excise license number", lic2, ""],
    ["Time zone", notSet(c?.time_zone), ""],
    ["Phone", notSet(ct?.companyPhone), ""],
    ["Email", notSet(ct?.companyEmail), ""],
    ...(support ? ([["Support contact", support, ""]] as [string, string | null, string][]) : []),
  ];
  Object.assign(out, {
    pgCo: coRows.map((r) => ({ k: r[0], v: r[1] ?? "Not set", cls: r[1] ? "" : "pg-ns", sub: r[2], hasSub: !!r[2] })),
    pgCoPractice: lic1 && lic2 ? "" : "Real agreements stay practice copies until both numbers are entered.",
    pgCoEdit: (e?: unknown) => actions.editCompany(e),
    hasSupport: !!support, hasBooking: false,
  });

  // Labor warranty: Not set until the first entry, then the years with Change.
  const lw = data.laborWarranty, years = lw?.years ?? null, unset = years === null;
  const sug = lw?.suggestion ?? { defaultYears: 5, otherYears: 10 };
  const ui = i.ui ?? NO_SETTINGS_UI, onUi = i.onUi ?? (() => {});
  const editing = unset || ui.wyEdit;
  const word = (n: number) => `${n} ${n === 1 ? "year" : "years"}`;
  const save = () => {
    if (offline) return;
    const t = String(ui.wyVal ?? "").trim().replace(/\s*years?$/i, "");
    if (!/^\d{1,2}$/.test(t) || Number(t) < 1) { onUi({ wyErr: "Enter 1 to 99 years." }); return; }
    onUi({ wyErr: "", wyEdit: false, wyVal: null });
    actions.setLaborWarranty(Number(t));
  };
  Object.assign(out, {
    pgWyUnset: unset, pgWyShow: !unset, pgWyNow: unset ? "" : word(years!), pgWyEditing: editing,
    pgWyHelp: unset ? `Suggested: ${word(sug.defaultYears)}. Accept it or type another.` : `${word(sug.otherYears)} is the standard other choice.`,
    pgWyUnsetLine: "Labor warranty years is not set.", pgWyVal: ui.wyVal ?? (unset ? "" : String(years)), pgWyBad: ui.wyErr ? "true" : "false", pgWyErr: ui.wyErr,
    pgWyIn: (e?: { target?: { value?: string } }) => onUi({ wyVal: e?.target?.value ?? "", wyErr: "" }),
    pgWyChange: () => onUi({ wyEdit: true, wyVal: null, wyErr: "" }), pgWyCancel: () => onUi({ wyEdit: false, wyVal: null, wyErr: "" }),
    pgWyAccept: () => { if (!offline) actions.setLaborWarranty(sug.defaultYears); }, pgWyAcceptLabel: `Accept ${word(sug.defaultYears)}`,
    pgWyClear: () => { if (!offline) { onUi({ wyEdit: false, wyVal: null, wyErr: "" }); actions.setLaborWarranty(null); } },
    pgWyCanClear: !unset && editing, pgWyChangeBtn: !unset && !editing, pgWySave: save,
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
  const sw: RevenueSwitch[] = data.revenueSwitch?.switches ?? viewer.revenueSwitches ?? [];
  const rev = revenueValues(i.m, { viewer: { ...viewer, revenueSwitches: sw }, state: i.revenue.state ?? NO_REVENUE, onState: i.revenue.onState, act: i.actions.people as PeopleActions });
  Object.assign(out, {
    pgMxCols: [{ name: "Owner", who: viewer.name + " · fixed" }],
    pgMx: ROWS.map(([thing, v, why]) => ({ thing, why, hasWhy: !!why, cells: [{ v, lock: true, ctl: false, sw: false, sub: "", hasSub: false, sr: ", fixed. Read only." }] })),
    pgRp: { title: "", now: "", lvl: false, opts: [], swLine: "", btn: "Apply" }, pgRpApply: () => {},
    pgRevRows: (rev.shRevRows as Bag[]).map((r) => ({ ...r, id: "pg-rev-" + String(r.id).replace(/^sv-rev-/, ""), pop: r.on === "true" ? null : "dialog", dis: offline })),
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

  // Data and backups: the notice and the export, as the old screen showed them.
  const b = data.backups;
  const last = b?.runs?.[0];
  Object.assign(out, {
    pgExport: (e?: unknown) => actions.exportRecords(e),
    hasBackupNote: !!b, pgBackupNote: b ? { level: b.notice.level, message: b.notice.message } : null,
    pgBackupLine: "Every record, and every photo synced by the moment you ask; a large export comes in parts.",
    pgCopies: [["Offsite copy", last ? (last.offsite ? "set up" : "not set up") : "not set up"], ["Second offsite copy", "not set up"]].map(([name, state]) => ({ name, state, last: "Last result: " + (last && name === "Offsite copy" ? last.status : "none yet") })),
  });

  // A50's panes: first-use state, every part off.
  Object.assign(out, {
    pgSrcRows: [], pgSrcP: { busy: false }, pgSrcC: { busy: false }, pgSrcU: { busy: false }, pgSrcErr: "", pgSrcOff: "", pgSrcFile: () => {},
    pgLic: [], pgQc: [], pgQa: [], pgQcN: "0", pgQaN: "0", pgLists: [], pgMyNotices: [], pgMyNoticesLine: "", pgWrows: [], pgWnone: true, pgCredits: [],
    pgMe: [["Name", viewer.name], ["Role", viewer.roleName]].map((r) => ({ k: r![0], v: r![1] })), pgMeName: viewer.name, pgMeRole: viewer.roleName,
    pgLangOpts: [], pgAcc: [], pgAdded: [], pgAddedNone: true, pgAlertsHere: false, pgRevMine: "",
    pgFld: {}, pgFerr: {}, pgFbad: {}, pgLicS: { title: "" }, pgAnsS: { title: "" }, pgLsS: { title: "" },
  });
  return out;
}
