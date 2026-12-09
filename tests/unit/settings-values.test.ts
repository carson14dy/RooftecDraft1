// A49 T3: the Settings values builder (app/pages/settings/values.ts) from fixture data: the six panes, Payments "Off", the
// Owner's role read only, no sample rows with a part off, the backup notice, and the one status-word mapping.
import { describe, expect, it, vi } from "vitest";

import { settingsValues, type SettingsActions, type SettingsInput, type SettingsLine, type SettingsPageData } from "../../app/pages/settings/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { NO_REVENUE } from "../../app/shell/popups/revenue";
import type { PopupManager } from "../../app/shell/popups/manager";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const sales = viewerFrom({ ...record, role: "estimator", isOwner: undefined });

const line = (id: string, over: Partial<SettingsLine> = {}): SettingsLine => ({ id, name: "Line " + id, status: "Recorded", word: "Set", setters: ["Owner"], source: "signed", value: "$100 per square", typeable: false, customizable: false, ...over });
const data = (over: Partial<SettingsPageData> = {}): SettingsPageData => ({
  company: { name: "Example Roofing", time_zone: "America/Chicago", legal_name: null, legal_address: "1 Example Way", city_license_no: null, excise_license_no: null, labor_warranty_years: null },
  legal: { values: { businessForm: "LLC", legalName: "Example Roofing LLC", signerName: "Test Owner", signerTitle: "Member" }, contacts: { companyPhone: "(555) 010-0100", companyEmail: "office@example.test" } },
  settings: { settings: [line("PRC-1", { customizable: true, source: "custom", value: "385.00" }), line("PRC-3", { word: "Unset", status: "Unset", source: "unknown", value: undefined }), line("PRC-5", { word: "Provisional", status: "Provisional", source: "unknown", value: undefined }), line("LAB-2"), ...[1, 2, 3, 4, 5, 6, 7].map((n) => line("COM-" + n)), line("CLK-3"), line("MNY-7", { typeable: true, word: "Unset", source: "unknown", value: undefined }), line("NUM-1")] },
  rates: { custom: ["PRC-1"] },
  history: { "PRC-1": [{ value_before: "350.00", value_after: "385.00", created_at: "2026-12-01T10:00:00Z" }] },
  revenueSwitch: { switches: [{ role: "owner_admin", on: true, who: "Test Owner" }, { role: "project_manager", on: false, who: "" }] },
  backups: { notice: { level: "warn", message: "No backup has run on this server yet." }, runs: [] },
  laborWarranty: { years: null, display: "Not set", suggestion: { defaultYears: 5, otherYears: 10 } },
  ...over,
});
const actions = (): SettingsActions => ({ go: vi.fn(), retry: vi.fn(), editCompany: vi.fn(), openSetting: vi.fn(), restoreRate: vi.fn(), setLaborWarranty: vi.fn(), exportRecords: vi.fn(), people: { setRevenue: vi.fn(async () => ({ ok: true as const })) } });
const m = { state: { open: null }, open: vi.fn(), close: vi.fn(), toast: { show: vi.fn() } } as unknown as PopupManager;
const build = (pane: string | null, d: SettingsPageData = data(), over: Partial<SettingsInput> = {}) =>
  settingsValues({ viewer: owner, pane, data: d, actions: actions(), m, revenue: { state: NO_REVENUE, onState: vi.fn() }, ...over });
const text = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "function" ? undefined : v));

describe("the six panes", () => {
  it("navigates the design's panes and marks the open one", () => {
    const v = build("rates");
    expect(v.pgNav.slice(0, 6).map((n: { label: string }) => n.label)).toEqual(["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments"]);
    expect(v.pgPaneName).toBe("Rates and settings");
    expect(v.pgIs.rates).toBe(true);
    expect(v.pgIs.company).toBe(false);
    expect(build("nonsense").pgPaneName).toBe("Company");
  });
  it("Company: names, legal values, contacts, Not set licences and the practice-copy line", () => {
    const v = build("company");
    const k = Object.fromEntries(v.pgCo.map((r: { k: string; v: string }) => [r.k, r.v]));
    expect(k).toMatchObject({ "Display name": "Example Roofing", "Legal name": "Example Roofing LLC", "Legal address": "1 Example Way", "Business form": "LLC", Signer: "Test Owner", "Signer's title": "Member", "City contractor license number": "Not set", "State excise license number": "Not set", Phone: "(555) 010-0100", Email: "office@example.test" });
    expect(v.pgCoPractice).toBe("Real agreements stay practice copies until both numbers are entered.");
    expect(v.hasSupport).toBe(false);
    expect(v.pgCo.some((r: { k: string }) => r.k === "Support contact" || r.k === "Booking contact")).toBe(false);
    const both = build("company", data({ company: { ...data().company!, city_license_no: "L-1", excise_license_no: "E-2" } }));
    expect(both.pgCoPractice).toBe("");
  });
  it("Company: the support contact shows when A20c's fields are there; the labor warranty has its two states", () => {
    const d = data(); d.legal!.contacts.supportEmail = "help@example.test";
    expect(build("company", d).pgCo.find((r: { k: string }) => r.k === "Support contact").v).toBe("help@example.test");
    const un = build("company");
    expect(un).toMatchObject({ pgWyUnset: true, pgWyShow: false, pgWyEditing: true, pgWyAcceptLabel: "Accept 5 years", pgWyChangeBtn: false });
    const set = build("documents", data({ laborWarranty: { years: 5, display: "5 years", suggestion: { defaultYears: 5, otherYears: 10 } } }));
    expect(set).toMatchObject({ pgWyUnset: false, pgWyShow: true, pgWyNow: "5 years", pgWyChangeBtn: true, pgWyEditing: false });
  });
  it("Company: the labor warranty saves a typed whole number and refuses the rest", () => {
    const a = actions(), onUi = vi.fn();
    const v = settingsValues({ viewer: owner, pane: "documents", data: data(), actions: a, m, revenue: { state: NO_REVENUE, onState: vi.fn() }, ui: { wyEdit: true, wyVal: "7", wyErr: "" }, onUi });
    v.pgWySave();
    expect(a.setLaborWarranty).toHaveBeenCalledWith(7);
    const bad = settingsValues({ viewer: owner, pane: "documents", data: data(), actions: a, m, revenue: { state: NO_REVENUE, onState: vi.fn() }, ui: { wyEdit: true, wyVal: "x", wyErr: "" }, onUi });
    bad.pgWySave();
    expect(onUi).toHaveBeenCalledWith({ wyErr: "Enter 1 to 99 years." });
    expect(a.setLaborWarranty).toHaveBeenCalledTimes(1);
  });
  it("Roles: the Owner's own role, read only, with the revenue rows and Sales commission", () => {
    const v = build("roles");
    expect(v.pgMxCols).toHaveLength(1);
    const cells = v.pgMx.flatMap((r: { cells: Record<string, unknown>[] }) => r.cells);
    expect(cells.every((c: Record<string, unknown>) => c.lock === true && c.ctl === false && c.sw === false && c.open === undefined && c.toggle === undefined)).toBe(true);
    expect(v.pgMx.map((r: { thing: string }) => r.thing)).toContain("Sales commission");
    expect(v.pgRevRows.map((r: { role: string; on: string }) => [r.role, r.on])).toEqual([["Owner", "true"], ["Project manager", "false"]]);
  });
  it("Roles: turning a switch on asks the P-118 confirm; turning it off does not", () => {
    const a = actions(), onState = vi.fn(), mm = { state: { open: null }, open: vi.fn(), toast: { show: vi.fn() } } as unknown as PopupManager;
    const v = settingsValues({ viewer: owner, pane: "roles", data: data(), actions: a, m: mm, revenue: { state: NO_REVENUE, onState } });
    v.pgRevRows[1].toggle({ currentTarget: null });
    expect(mm.open).toHaveBeenCalledWith("P-118", null);
    expect(onState).toHaveBeenCalledWith({ role: "project_manager" });
    expect(a.people.setRevenue).not.toHaveBeenCalled();
    v.pgRevRows[0].toggle({ currentTarget: null });
    expect(a.people.setRevenue).toHaveBeenCalledWith("owner_admin", false);
  });
  it("Rates: groups, the seven commission lines, a custom value with history and restore", () => {
    const a = actions();
    const v = settingsValues({ viewer: owner, pane: "rates", data: data(), actions: a, m, revenue: { state: NO_REVENUE, onState: vi.fn() } });
    const g = Object.fromEntries(v.pgGroups.map((x: { name: string; n: number }) => [x.name, x.n]));
    expect(g.Commission).toBe(7);
    const prc1 = v.pgGroups.find((x: { name: string }) => x.name === "Quotes").rows.find((r: { code: string }) => r.code === "PRC-1");
    expect(prc1).toMatchObject({ value: "$385.00 per square", status: "Custom", canRestore: true, hasHist: true });
    expect(prc1.hist[0].t).toContain("350.00 to 385.00");
    prc1.restore();
    expect(a.restoreRate).toHaveBeenCalledWith("PRC-1");
    expect(v).toMatchObject({ pgRReady: true, pgRLoading: false, pgRUnavailable: false, pgCounter: true });
  });
  it("Rates: loading and unavailable are not the same as none", () => {
    expect(build("rates", data({ settings: null }))).toMatchObject({ pgRReady: false, pgRLoading: true, pgRUnavailable: false });
    expect(build("rates", data({ settings: null, failed: true }))).toMatchObject({ pgRReady: false, pgRLoading: false, pgRUnavailable: true });
  });
  it("Paperwork rules and Documents and numbering carry the live clock and numbering lines; the Spanish versions stay off", () => {
    expect(build("paperwork").pgRowsA.map((r: { code: string }) => r.code)).toEqual(["CLK-3"]);
    const d = build("documents");
    expect(d.pgRowsA.map((r: { code: string }) => r.code)).toEqual(["NUM-1"]);
    expect(d.pgWv).toEqual([]);
    expect(d.hasSpanishVersions).toBe(false);
    expect(build("paperwork").pgRules).toEqual([]);
  });
  it("Payments reads Off and names no service", () => {
    const v = build("payments");
    expect(v).toMatchObject({ pgCapLine: "Off", pgCapOn: "false", pgCapDis: true, paymentsState: "Off" });
    expect(text(v)).not.toMatch(/stripe|paypal|authorize\.net|card processor/i);
  });
});

describe("no sample rows", () => {
  it("with every part off, nothing from the design's sample data is drawn", () => {
    const empty = data({ company: null, legal: null, settings: null, rates: null, history: undefined, revenueSwitch: null, backups: null, laborWarranty: null });
    const all = ["company", "roles", "rates", "paperwork", "documents", "payments", "data", "sources", "website", "ready", "lists", "notices", "storm", "words", "profile"].map((p) => text(build(p, empty)));
    const joined = all.join("\n");
    for (const sample of ["DeYoung", "Carson", "Allen", "Gabe", "Eli", "Jaran", "212 ", "712", "gmail", "25-0417-R", "1601 S Discovery", "3:17 am", "Nov 14", "$385"]) expect(joined).not.toContain(sample);
    const v = build("company", empty);
    expect(v.pgCo.find((r: { k: string }) => r.k === "Display name").v).toBe("Not set");
    expect(build("data", empty)).toMatchObject({ hasBackupNote: false, pgBackupNote: null });
    expect([build("lists", empty).pgLists, build("notices", empty).pgMyNotices, build("sources", empty).pgSrcRows, build("ready", empty).pgQc]).toEqual([[], [], [], []]);
  });
});

describe("Data and backups", () => {
  it("shows the backup notice and the export, as the old screen does", () => {
    const a = actions();
    const v = settingsValues({ viewer: owner, pane: "data", data: data(), actions: a, m, revenue: { state: NO_REVENUE, onState: vi.fn() } });
    expect(v.pgIs.data).toBe(true);
    expect(v).toMatchObject({ hasBackupNote: true, pgBackupNote: { level: "warn", message: "No backup has run on this server yet." } });
    v.pgExport("e");
    expect(a.exportRecords).toHaveBeenCalledWith("e");
  });
});

describe("status words", () => {
  it("come through the kit's one mapping: set, provisional, unknown", () => {
    const rows = build("rates").pgGroups.flatMap((g: { rows: { code: string; word: string; status: string; known: boolean; unknown: boolean; chip: { label: string; cls: string } }[] }) => g.rows);
    const by = (id: string) => rows.find((r: { code: string }) => r.code === id);
    expect(by("LAB-2")).toMatchObject({ word: "set", status: "Set", known: true });
    expect(by("PRC-3")).toMatchObject({ word: "unknown", status: "Unknown", unknown: true });
    expect(by("PRC-3").chip.label).toBe("unknown · Line PRC-3 · PRC-3 · owner");
    expect(by("PRC-5")).toMatchObject({ word: "provisional", status: "Provisional" });
    expect(by("PRC-5").chip.cls).toContain("is-prov");
    expect(by("LAB-2").chip.cls).toContain("is-set");
  });
});

describe("other seats", () => {
  it("a viewer who is not the Owner gets only their own profile pane", () => {
    const v = build("company", data(), { viewer: sales });
    expect(v.pgNav.map((n: { label: string }) => n.label)).toEqual(["Your profile"]);
    expect(v.pgIs.profile).toBe(true);
    expect(v.pgIs.company).toBe(false);
  });
});
