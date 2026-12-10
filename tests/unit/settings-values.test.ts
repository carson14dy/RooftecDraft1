// A49 T3: the Settings values builder (app/pages/settings/values.ts) from fixture data: the six panes, Payments "Off", the
// Owner's role read only, no sample rows with a part off, the backup notice, and the one status-word mapping.
import { createHash } from "node:crypto";

import { LEAD_SOURCES } from "@rooftec/domain";
import { describe, expect, it, vi } from "vitest";

import { historyLines, settingsValues, type SettingsActions, type SettingsInput, type SettingsLine, type SettingsPageData } from "../../app/pages/settings/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
// @ts-expect-error the port tool is plain JavaScript
import { GATED_PARTS } from "../../tools/port/port.mjs";
import type { Bag } from "../../app/ui/runtime";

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
  backups: { notice: { level: "warn", message: "No backup has run on this server yet." }, runs: [] },
  laborWarranty: { years: null, display: "Not set", suggestion: { defaultYears: 5, otherYears: 10 } },
  ...over,
});
const actions = (): SettingsActions => ({ go: vi.fn(), retry: vi.fn(), editCompany: vi.fn(), openSetting: vi.fn(), restoreRate: vi.fn(), setLaborWarranty: vi.fn(), exportRecords: vi.fn() });
// The frame's own switch rows (app/shell/popups/revenue.ts shRevRows): the layout wires each toggle to its P-118 confirm.
const frameToggle = vi.fn();
const bag: Bag = { shRevRows: [{ id: "sv-rev-owner_admin", role: "Owner", who: "Test Owner", on: "true", toggle: frameToggle }, { id: "sv-rev-project_manager", role: "Project manager", who: "Not assigned", on: "false", toggle: frameToggle }] };
const build = (pane: string | null, d: SettingsPageData = data(), over: Partial<SettingsInput> = {}) =>
  settingsValues({ viewer: owner, pane, data: d, actions: actions(), bag, ...over });
const text = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "function" ? undefined : v));

describe("the six panes", () => {
  it("navigates the design's panes and marks the open one", () => {
    const v = build("rates");
    expect(v.pgNav.map((n: { label: string }) => n.label)).toEqual(["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments", "Data and backups"]);
    expect(v.pgNav.map((n: { cur: string | null }) => n.cur)).toEqual([null, null, "page", null, null, null, null]);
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
    const v = settingsValues({ viewer: owner, pane: "documents", data: data(), actions: a, bag, ui: { wyEdit: true, wyVal: "7", wyErr: "" }, onUi });
    v.pgWySave();
    expect(a.setLaborWarranty).toHaveBeenCalledWith(7);
    const bad = settingsValues({ viewer: owner, pane: "documents", data: data(), actions: a, bag, ui: { wyEdit: true, wyVal: "x", wyErr: "" }, onUi });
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
  it("Roles: the Show revenue totals rows are the frame's own shRevRows, so a toggle opens the layout's P-118", () => {
    frameToggle.mockClear();
    const v = build("roles");
    expect(v.pgRevRows).toHaveLength(2);
    expect(v.pgRevRows.map((r: { id: string; pop: unknown; dis: boolean }) => [r.id, r.pop, r.dis])).toEqual([["pg-rev-owner_admin", null, false], ["pg-rev-project_manager", "dialog", false]]);
    // The same function the frame drew: calling it is the frame's own toggle, which opens P-118 on the layout's manager.
    expect(v.pgRevRows[1].toggle).toBe((bag.shRevRows as Bag[])[1]!.toggle);
    v.pgRevRows[1].toggle({ currentTarget: null });
    expect(frameToggle).toHaveBeenCalledTimes(1);
    expect(build("roles", data(), { offline: true }).pgRevRows.every((r: { dis: boolean }) => r.dis)).toBe(true);
    expect(settingsValues({ viewer: owner, pane: "roles", data: data(), actions: actions(), bag: {} }).pgRevRows).toEqual([]);
  });
  it("Rates: groups, the seven commission lines, a custom value with history and restore", () => {
    const a = actions();
    const v = settingsValues({ viewer: owner, pane: "rates", data: data(), actions: a, bag });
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
    const empty = data({ company: null, legal: null, settings: null, rates: null, history: undefined, backups: null, laborWarranty: null });
    const all = ["company", "roles", "rates", "paperwork", "documents", "payments", "st-backup", "data", "sources", "website", "ready", "lists", "notices", "storm", "words", "profile"].map((p) => text(build(p, empty)));
    const joined = all.join("\n");
    for (const sample of ["DeYoung", "Carson", "Allen", "Gabe", "Eli", "Jaran", "212 ", "712", "gmail", "25-0417-R", "1601 S Discovery", "3:17 am", "Nov 14", "$385"]) expect(joined).not.toContain(sample);
    const v = build("company", empty);
    expect(v.pgCo.find((r: { k: string }) => r.k === "Display name").v).toBe("unknown");
    expect(build("st-backup", empty)).toMatchObject({ hasBackupNote: false, pgBackupNote: null });
    expect([build("lists", empty).pgLists, build("notices", empty).pgMyNotices, build("sources", empty).pgSrcRows, build("ready", empty).pgQc]).toEqual([[], [], [], []]);
  });
});

describe("Data and backups", () => {
  it("is the page's own section: the notice, the copies and the export, never the design's Data block", () => {
    const a = actions();
    for (const address of ["st-backup", "data"]) {
      const v = settingsValues({ viewer: owner, pane: address, data: data(), actions: a, bag });
      expect(v.pgBackup).toBe(true);
      expect(v.pgIs.data).toBe(false);
      expect(Object.values(v.pgIs).some(Boolean)).toBe(false);
      expect(v.pgPaneName).toBe("Data and backups");
      expect(v.pgNav.map((n: { cur: string | null }) => n.cur)).toEqual([null, null, null, null, null, null, "page"]);
      expect(v).toMatchObject({ hasBackupNote: true, pgBackupNote: { level: "warn", message: "No backup has run on this server yet." } });
    }
    settingsValues({ viewer: owner, pane: "st-backup", data: data(), actions: a, bag }).pgExport("e");
    expect(a.exportRecords).toHaveBeenCalledWith("e");
    // The nav entry goes to the address the Index link names.
    const b = actions();
    settingsValues({ viewer: owner, pane: "rates", data: data(), actions: b, bag }).pgNav.at(-1).go();
    expect(b.go).toHaveBeenCalledWith("st-backup");
    expect(build("rates").pgBackup).toBe(false);
  });
});

describe("A50's panes are never drawn (A49)", () => {
  const A50 = ["data", "sources", "website", "ready", "lists", "notices", "storm", "words", "profile", "access"];
  it("every A50 pgIs is false, always: on any pane, on the backup section and when the address names one", () => {
    for (const pane of [null, "company", "rates", "st-backup", ...A50]) {
      const v = build(pane);
      for (const id of A50) expect(v.pgIs[id], `${pane}: ${id}`).toBe(false);
    }
  });
  it("an A50 address falls back to Company", () => {
    for (const pane of A50.filter((p) => p !== "data")) {
      const v = build(pane);
      expect(v.pgIs.company, pane).toBe(true);
      expect(v.pgPaneName).toBe("Company");
      expect(v.pgBackup).toBe(false);
    }
  });
  it("the nav is the six panes and Data and backups, nothing of A50's", () => {
    const labels = build(null).pgNav.map((n: { label: string }) => n.label);
    expect(labels).toEqual(["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments", "Data and backups"]);
    expect(labels.join("|")).not.toMatch(/sources|website|getting ready|lists|notifications|storm|words|profile/i);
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

  it("never carries what a line holds back: that stays on the server (A18, the client bundle)", () => {
    const withHolds = { ...line("PRC-3", { word: "Unset", status: "Unset", source: "unknown", value: undefined }), holdsBack: "Cost-derived pricing reads unknown" };
    const v = build("rates", data({ settings: { settings: [withHolds] } as SettingsPageData["settings"] }));
    expect(JSON.stringify(v.pgGroups)).not.toContain("Cost-derived");
  });
});

describe("other seats", () => {
  it("a viewer who is not the Owner gets Company only: no profile pane, no backup section", () => {
    for (const pane of ["company", "profile", "st-backup", "rates"]) {
      const v = build(pane, data(), { viewer: sales });
      expect(v.pgNav.map((n: { label: string }) => n.label), pane).toEqual(["Company"]);
      expect(v.pgIs.profile).toBe(false);
      expect(v.pgIs.company).toBe(true);
      expect(v.pgBackup).toBe(false);
    }
  });
});

describe("unknown is not Not set (invariant 6)", () => {
  const rowsOf = (v: Bag) => Object.fromEntries((v.pgCo as { k: string; v: string }[]).map((r) => [r.k, r.v]));
  it("Company: a company or legal read that has not arrived draws unknown, one that failed draws unavailable, never Not set", () => {
    const loading = rowsOf(build("company", data({ company: null, legal: null })));
    expect(Object.values(loading)).toEqual(Array(11).fill("unknown"));
    const failed = rowsOf(build("company", data({ company: null, legal: null, unavailable: { company: true, legal: true } })));
    expect(Object.values(failed)).toEqual(Array(11).fill("unavailable"));
    expect(JSON.stringify([loading, failed])).not.toContain("Not set");
    expect(build("company", data({ company: null })).pgCoPractice).toBe("");
  });
  it("Company: each source speaks for its own rows", () => {
    const k = rowsOf(build("company", data({ legal: null, unavailable: { legal: true } })));
    expect(k).toMatchObject({ "Display name": "Example Roofing", "Legal address": "1 Example Way", "City contractor license number": "Not set", "Legal name": "unavailable", "Business form": "unavailable", Signer: "unavailable", Phone: "unavailable", Email: "unavailable" });
    const k2 = rowsOf(build("company", data({ company: null })));
    expect(k2).toMatchObject({ "Display name": "unknown", "Time zone": "unknown", "City contractor license number": "unknown", "Business form": "LLC", Phone: "(555) 010-0100" });
  });
  it("Labor warranty: no Not set, no offer and no Accept while the read is loading or failed", () => {
    for (const [d, word] of [[data({ laborWarranty: null }), "unknown"], [data({ laborWarranty: null, unavailable: { laborWarranty: true } }), "unavailable"]] as const) {
      const a = actions(), v = settingsValues({ viewer: owner, pane: "documents", data: d, actions: a, bag });
      expect(v).toMatchObject({ pgWyUnset: false, pgWyShow: false, pgWyEditing: false, pgWyChangeBtn: false, pgWyCanClear: false, pgWyAcceptLabel: "", pgWyHelp: `Labor warranty years is ${word}.` });
      v.pgWyAccept(); v.pgWyClear(); v.pgWySave();
      expect(a.setLaborWarranty).not.toHaveBeenCalled();
    }
  });
  it("Labor warranty: Not set and the offer come only from a successful read that says not set", () => {
    const a = actions(), v = settingsValues({ viewer: owner, pane: "documents", data: data(), actions: a, bag });
    expect(v).toMatchObject({ pgWyUnset: true, pgWyAcceptLabel: "Accept 5 years", pgWyHelp: "Suggested: 5 years. Accept it or type another." });
    v.pgWyAccept();
    expect(a.setLaborWarranty).toHaveBeenCalledWith(5);
  });
  it("Backups: unknown when the read has not arrived, unavailable when it failed, never not set up or none yet", () => {
    for (const [d, word] of [[data({ backups: null }), "unknown"], [data({ backups: null, unavailable: { backups: true } }), "unavailable"]] as const) {
      const v = build("st-backup", d);
      expect(v).toMatchObject({ hasBackupNote: false, pgBackupNote: null });
      expect(v.pgCopies).toEqual([{ name: "Offsite copy", state: word, last: "Last result: " + word }, { name: "Second offsite copy", state: word, last: "Last result: " + word }]);
      expect(text(v.pgCopies)).not.toMatch(/not set up|none yet/);
    }
    expect(build("st-backup").pgCopies[0]).toMatchObject({ state: "not set up", last: "Last result: none yet" });
  });
});

describe("history, in both of the server's shapes", () => {
  it("a custom line gives value_before and value_after; a typed line gives the one value, read against the row before", () => {
    expect(historyLines([{ value_before: "350.00", value_after: "385.00", created_at: "2026-12-01T10:00:00Z" }, { value_before: "385.00", value_after: null }]).map((h) => h.t)).toEqual([
      "350.00 to 385.00 · 2026-12-01",
      "385.00 to signed default (restored)",
    ]);
    expect(historyLines([{ value: "25.00", created_at: "2026-12-02T09:00:00Z" }, { value: "30.00" }, { value: null }]).map((h) => h.t)).toEqual([
      "not set to 25.00 · 2026-12-02",
      "25.00 to 30.00",
      "30.00 to not set (cleared)",
    ]);
  });
  it("a price set by a price-list import (A43, custom_rate_visible) names its file", () => {
    expect(historyLines([{ value_before: null, value_after: "41.50", import_file: "price-list-2026-12.csv", created_at: "2026-12-09T15:00:00Z" }, { value_before: "41.50", value_after: "43.00", import_file: null }]).map((h) => h.t)).toEqual([
      "signed default to 41.50 · from price-list-2026-12.csv · 2026-12-09",
      "41.50 to 43.00",
    ]);
  });
  it("the rows of a typed line reach the list without the word undefined", () => {
    const d = data({ history: { "MNY-7": [{ value: "10" }, { value: null }] } });
    const row = build("payments", d).pgRowsA.concat(build("payments", d).pgRowsB).find((r: { code: string }) => r.code === "MNY-7");
    expect(row.hist.map((h: { t: string }) => h.t)).toEqual(["not set to 10", "10 to not set (cleared)"]);
    expect(JSON.stringify(row.hist)).not.toMatch(/undefined|null/);
  });
});

// A50 T2: the five single-user choices are data the caller passes, and their defaults are today's live output.
const salesBuild = (pane: string | null, over: Partial<SettingsInput> = {}) => settingsValues({ viewer: sales, pane, data: data(), actions: actions(), bag, ...over });
describe("the five single-user choices (A50 T2)", () => {
  it("1. Roles matrix rows: the default is the Owner's own role, a supplied matrix replaces it", () => {
    const d = build("roles");
    expect(d.pgMxCols).toEqual([{ name: "Owner", who: "Test Owner · fixed" }]);
    expect(d.pgMx).toHaveLength(8);
    expect(d.pgMx[0]).toMatchObject({ thing: "Company totals (paid, outstanding, revenue)", why: "Set with Show revenue totals, below.", hasWhy: true });
    expect(d.pgMx[5].cells).toEqual([{ v: "Amounts", lock: true, ctl: false, sw: false, sub: "", hasSub: false, sr: ", fixed. Read only." }]);
    const s = build("roles", data(), { layout: { roles: { cols: [{ name: "Owner", who: "A" }, { name: "Admin", who: "B" }], rows: [{ thing: "Thing", why: "", cells: [{ v: "Full" }, { v: "Read" }] }] } } });
    expect(s.pgMxCols.map((c: { name: string }) => c.name)).toEqual(["Owner", "Admin"]);
    expect(s.pgMx).toHaveLength(1);
    expect(s.pgMx[0]).toMatchObject({ thing: "Thing", hasWhy: false });
    expect(s.pgMx[0].cells.map((c: { v: string }) => c.v)).toEqual(["Full", "Read"]);
    expect(s.pgMx[0].cells.every((c: { sw: boolean; ctl: boolean }) => !c.sw && !c.ctl)).toBe(true);
  });
  it("2. Payments state: the default is Off with no service, a supplied state replaces it", () => {
    expect(build("payments")).toMatchObject({ pgCapLine: "Off", pgCapOn: "false", pgCapDis: true, paymentsState: "Off" });
    const s = build("payments", data(), { layout: { payments: { state: "Waiting on counsel", on: false } } });
    expect(s).toMatchObject({ pgCapLine: "Waiting on counsel", paymentsState: "Waiting on counsel", pgCapOn: "false", pgCapDis: true });
    expect(build("payments", data(), { layout: { payments: { state: "On", on: true } } })).toMatchObject({ pgCapOn: "true" });
  });
  it("3. Group ids: the default grouping is today's, a supplied one matches by the id without its dash", () => {
    expect(build("rates").pgGroups.map((g: { name: string }) => g.name)).toEqual(["Quotes", "Labor", "Material orders", "Deposits and payments", "Commission", "Documents"]);
    const g = build("rates", data(), { layout: { groups: [["Mine", "PRC1 LAB-2"], ["Empty", "NOPE9"]] } }).pgGroups;
    expect(g.map((x: { name: string }) => x.name)).toEqual(["Mine"]);
    expect(g[0].rows.map((r: { code: string }) => r.code)).toEqual(["PRC-1", "LAB-2"]);
  });
  it("4. Time zone row: drawn by default, left out when the input asks", () => {
    expect(build("company").pgCo.map((r: { k: string }) => r.k)).toContain("Time zone");
    expect(build("company", data(), { layout: { timeZoneRow: false } }).pgCo.map((r: { k: string }) => r.k)).not.toContain("Time zone");
  });
  it("5. The other seats' pane list: Company by default, a supplied list adds access and profile", () => {
    expect(salesBuild("access").pgNav.map((n: { label: string }) => n.label)).toEqual(["Company"]);
    expect(salesBuild("access").pgIs.access).toBe(false);
    const v = salesBuild("access", { layout: { mine: ["company", "access", "profile"] } });
    expect(v.pgNav.map((n: { label: string }) => n.label)).toEqual(["Company", "Your access", "Your profile"]);
    expect(v.pgIs).toMatchObject({ access: true, company: false, profile: false });
    expect(v.pgPaneName).toBe("Your access");
    expect(salesBuild("profile", { layout: { mine: ["company", "access", "profile"] } }).pgIs.profile).toBe(true);
    expect(salesBuild("website", { layout: { mine: ["website"] } }).pgIs.website).toBe(false);
  });
});

describe("which panes are drawn (A50 T2)", () => {
  const A50ON = ["company", "roles", "rates", "paperwork", "documents", "payments", "sources", "ready", "lists", "notices", "storm", "words", "profile"];
  it("an input that enables the A50 panes draws them in the design's order, the app's Data section last; website never", () => {
    const v = build("sources", data(), { layout: { panes: [...A50ON, "website"] } });
    expect(v.pgNav.map((n: { label: string }) => n.label)).toEqual(["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments", "Data sources", "Getting ready", "Lists", "Notifications", "Storm and map data", "Words", "Your profile", "Data and backups"]);
    expect(v.pgIs.sources).toBe(true);
    expect(v.pgIs.website).toBe(false);
    expect(build("website", data(), { layout: { panes: [...A50ON, "website"] } }).pgIs.company).toBe(true);
    expect(build("words", data(), { layout: { panes: A50ON } }).pgPaneName).toBe("Words");
  });
  it("the design's Data block stays false unless the input enables it, and then owns /settings/data", () => {
    expect(build("data", data(), { layout: { panes: A50ON } }).pgIs.data).toBe(false);
    expect(build("data", data(), { layout: { panes: A50ON } }).pgBackup).toBe(true);
    const v = build("data", data(), { layout: { panes: [...A50ON, "data"], backupSection: false } });
    expect(v.pgIs.data).toBe(true);
    expect(v.pgBackup).toBe(false);
    expect(v.pgNav.map((n: { label: string }) => n.label)).toContain("Data and backups");
    expect(build("st-backup", data(), { layout: { panes: [...A50ON, "data"], backupSection: false } }).pgIs.company).toBe(true);
  });
});

describe("Data and backups: disk and restore checks (A50 T2)", () => {
  const withBackups = (extra: Record<string, unknown>) => data({ backups: { notice: { level: "ok", message: "Backed up." }, runs: [], ...extra } as SettingsPageData["backups"] });
  it("the disk line comes only from the server's disk; null, absent or unread is unknown, never a sample or 0", () => {
    expect(build("st-backup", withBackups({ disk: { freeBytes: 2e9, totalBytes: 10e9, usedPct: 80 } })).pgDiskLine).toBe("80% of the backup disk is used · 2.0 GB free of 10.0 GB");
    for (const d of [withBackups({ disk: null }), withBackups({}), data({ backups: null })]) {
      const v = build("st-backup", d);
      expect(v.pgDiskLine).toBe("Backup disk space: unknown");
      expect(text(v)).not.toMatch(/2\.1 GB|8 GB|\b0%/);
    }
    expect(build("st-backup", data({ backups: null, unavailable: { backups: true } })).pgDiskLine).toBe("Backup disk space: unavailable");
  });
  it("restore checks: a late-evening UTC time reads as the company's own day", () => {
    // 2026-12-09 02:30 UTC is 8:30 pm on 12-08 in Central (UTC-6 in winter); in Auckland it is already the 9th, at 3:30 pm.
    const rows = [{ checkedAt: "2026-12-09T02:30:00Z", result: "passed" as const, detail: null }];
    expect(build("st-backup", withBackups({ restoreChecks: rows })).pgRestoreChecks.map((r: { t: string }) => r.t)).toEqual(["2026-12-08 · passed"]);
    const zoned = (time_zone: string | null) => data({ company: { ...data().company!, time_zone }, backups: withBackups({ restoreChecks: rows }).backups });
    expect(build("st-backup", zoned("Pacific/Auckland")).pgRestoreChecks.map((r: { t: string }) => r.t)).toEqual(["2026-12-09 · passed"]);
    // No zone recorded, or one the runtime does not know, reads in Central rather than failing.
    for (const z of [null, "Not/AZone"]) expect(build("st-backup", zoned(z)).pgRestoreChecks.map((r: { t: string }) => r.t), String(z)).toEqual(["2026-12-08 · passed"]);
  });
  it("restore checks: newest first as sent; none yet only when the server sent an empty list", () => {
    const v = build("st-backup", withBackups({ restoreChecks: [{ checkedAt: "2026-12-08T03:00:00Z", result: "passed", detail: null }, { checkedAt: "2026-12-01T03:00:00Z", result: "failed", detail: "No space left" }] }));
    expect(v.pgRestoreChecks.map((r: { t: string }) => r.t)).toEqual(["2026-12-07 · passed", "2026-11-30 · failed · No space left"]); // 03:00 UTC is the evening before in Central
    expect(v.pgRestoreLine).toBe("");
    expect(build("st-backup", withBackups({ restoreChecks: [] })).pgRestoreLine).toBe("No restore check has been recorded yet.");
    expect(build("st-backup", withBackups({})).pgRestoreLine).toBe("Restore checks: unknown");
    expect(build("st-backup", withBackups({})).pgRestoreChecks).toEqual([]);
  });
});

describe("Data sources (A50 T2)", () => {
  const layer = (over: Record<string, unknown> = {}) => ({ store: { dataAsOf: "2026-12-01", lastReadAt: "2026-12-02T10:00:00Z", rowCount: 120, storedRows: 120 }, lastRun: { state: "done", rowsNew: 5, rowsChanged: 1 }, message: "Updated: 5 new, 1 changed", ...over });
  const city = (over: Record<string, unknown> = {}) => ({ permits: layer(), parcels: layer({ store: null, lastRun: null, message: null }), lastUpload: { uploadedAt: "2026-12-03T09:00:00Z", rowsInFile: 10, matched: 8, unmatched: 2 }, schedule: null, credit: "Source: example credit", ...over });
  it("reads the city status: as-of date, refresh result, upload result; a layer with no store says so", () => {
    const v = build("sources", data({ city: city() } as Partial<SettingsPageData>));
    expect(v.pgSrcRows).toHaveLength(2);
    expect(v.pgSrcP).toMatchObject({ key: "permits", btn: "Refresh City permits", busy: false, res: "Updated: 5 new, 1 changed", hasRes: true, down: false });
    expect(v.pgSrcP.line).toContain("City data as of 2026-12-01");
    expect(v.pgSrcC.line).toContain("No copy stored yet");
    expect(v.pgSrcU).toMatchObject({ res: "8 matched · 2 not matched", hasRes: true });
  });
  it("a failed run keeps the stored copy; a running one is busy; unread is unknown", () => {
    const f = build("sources", data({ city: city({ permits: layer({ lastRun: { state: "failed" }, message: "City data unavailable. The stored copy from 2026-12-01 stays in use." }) }) } as Partial<SettingsPageData>));
    expect(f.pgSrcP).toMatchObject({ down: true, downLine: "City data unavailable. The stored copy from 2026-12-01 stays in use." });
    const r = build("sources", data({ city: city({ permits: layer({ lastRun: { state: "running" }, message: null }) }) } as Partial<SettingsPageData>));
    expect(r.pgSrcP).toMatchObject({ busy: true, dis: true, label: "Refreshing…" });
    const u = build("sources", data());
    expect(u.pgSrcP.line).toContain("unknown");
    expect(u.pgSrcRows).toEqual([]);
  });
  it("a press starts a refresh through the action, and offline starts nothing; nothing starts on its own", () => {
    const a = { ...actions(), refreshCity: vi.fn() };
    const v = settingsValues({ viewer: owner, pane: "sources", data: data({ city: city() } as Partial<SettingsPageData>), actions: a, bag });
    expect(a.refreshCity).not.toHaveBeenCalled();
    v.pgSrcP.go();
    expect(a.refreshCity).toHaveBeenCalledWith("permits");
    const off = settingsValues({ viewer: owner, pane: "sources", data: data({ city: city() } as Partial<SettingsPageData>), actions: a, bag, offline: true });
    off.pgSrcC.go();
    expect(a.refreshCity).toHaveBeenCalledTimes(1);
    expect(off.pgSrcOff).toBe("Refreshing or uploading needs a connection. Nothing was changed.");
  });
});

describe("Getting ready, Lists, Notifications, Storm and map data, Words, Your profile (A50 T2)", () => {
  it("Getting ready: the two licences from the company record; the peddler licence and both question lists have no source and stay off", () => {
    const v = build("ready", data({ company: { ...data().company!, city_license_no: "L-1", excise_license_no: null } }));
    expect(v.pgLic.map((l: { name: string; state: string }) => [l.name, l.state])).toEqual([["City contractor license", "No. L-1"], ["State excise license", "Not entered"]]);
    expect(v.hasPeddlerLicence).toBe(false);
    expect(v.hasLicenceNotRequired).toBe(false);
    expect(text(v.pgLic)).not.toMatch(/peddler/i);
    expect([v.pgQc, v.pgQa, v.pgQcN, v.pgQaN]).toEqual([[], [], "", ""]);
    expect(build("ready", data({ company: null })).pgLic).toEqual([]);
  });
  it("Lists: the fixed lead sources from the domain list, read only and none retired; task lists, retire reasons and the default person are off", () => {
    const withLists = { layout: { panes: ["company", "lists"] } };
    const v = build("lists", data(), withLists);
    expect(v.pgLists.map((l: { name: string; n: string }) => [l.name, l.n])).toEqual([["Lead sources", `${Object.keys(LEAD_SOURCES).length} in use`]]);
    expect(v.pgLists[0].items.map((i: { t: string; retired: boolean }) => [i.t, i.retired])).toEqual(Object.values(LEAD_SOURCES).map((t) => [t, false]));
    expect(v.pgLists[0].items.every((i: { live: boolean; dis: boolean }) => i.live && i.dis)).toBe(true);
    expect(v.pgLists[0].dis).toBe(true);
    // None of it is read from the public-data source list (/api/sources) or a person's own task lists.
    expect(text(v.pgLists)).not.toMatch(/task list/i);
    expect(v).toMatchObject({ hasRetireReasons: false, hasRetireNote: false, hasDefaultLeadPerson: false, pgLeadOpts: [] });
    expect(build("lists", data({ leadSources: [{ id: "s1", name: "City permits feed", enabled: false }], toolLists: { lists: [] } } as unknown as Partial<SettingsPageData>), withLists).pgLists.map((l: { items: { t: string }[] }) => l.items.map((i) => i.t))).toEqual(v.pgLists.map((l: { items: { t: string }[] }) => l.items.map((i) => i.t)));
    expect(build("company", data()).pgLists).toEqual([]);
  });
  it("Notifications: one column, the viewer's own choices, with the labels the caller gives; a toggle writes the opposite", () => {
    const a = { ...actions(), setNotice: vi.fn() };
    const d = data({ notices: { choices: [{ kind: "quote_waiting_approval", on: true }, { kind: "disk_space", on: false }] }, noticeLabels: { quote_waiting_approval: "Quote versions waiting for approval" } } as Partial<SettingsPageData>);
    const v = settingsValues({ viewer: owner, pane: "notices", data: d, actions: a, bag });
    expect(v.pgNx.map((r: { label: string }) => r.label)).toEqual(["Quote versions waiting for approval", "disk_space"]);
    expect(v.pgNx[0].cells[0]).toMatchObject({ sw: true, on: "true" });
    expect(v.pgNx[1].cells[0]).toMatchObject({ sw: true, on: "false" });
    v.pgNx[1].cells[0].toggle();
    expect(a.setNotice).toHaveBeenCalledWith("disk_space", true);
    expect(v.pgMyNotices).toEqual([{ t: "Quote versions waiting for approval" }]);
    expect(build("notices", data()).pgNx).toEqual([]);
    // Parts of the board with no source (A50 T3): the port gate wraps each in its flag.
    expect(v).toMatchObject({ hasDeviceAlerts: false, hasRoleNotices: false, hasEffectiveFrom: false, hasLicenceExpiry: false });
  });
  it("Storm and map data: credits from the server's own credit and source checks; the alert settings have no source and stay off", () => {
    const v = build("storm", data({ storm: { sources: [{ source: "reports", checkedAt: "2026-12-08T01:00:00Z", ok: true }, { source: "radar", checkedAt: null, ok: false }], credit: ["Credit one"] } } as Partial<SettingsPageData>));
    expect(v.pgCredits.map((c: { t: string }) => c.t)).toEqual(["Credit one", "reports · checked 2026-12-08", "radar · unavailable"]);
    expect(v).toMatchObject({ pgAlertNow: "unknown", pgAlertVal: "", pgHailOpts: [], hasAlertSettings: false, hasStormRows: false });
    expect(build("storm", data()).pgCredits).toEqual([]);
  });
  it("Words: the word files and the company's changes; a changed word is marked, paperwork is read only; no author or date is invented", () => {
    const words = { files: { en: { "registry.owner": "Owner", "paper.x": "Paper", "kit.save": "Save" }, es: { "registry.owner": "Propietario", "paper.x": "Papel", "kit.save": "Guardar" } }, changes: { en: { "kit.save": "Keep" }, es: {} } };
    const v = build("words", data({ words } as Partial<SettingsPageData>));
    expect(v.pgWrows.map((r: { key: string; en: string; changed: boolean; paper: boolean; edit: boolean; chLine: string }) => [r.key, r.en, r.changed, r.paper, r.edit, r.chLine])).toEqual([
      ["kit.save", "Keep", true, false, true, "Changed"], ["paper.x", "Paper", false, true, false, ""], ["registry.owner", "Owner", false, false, true, ""]]);
    expect(v.pgWcount).toBe("Showing 1 to 3 of 3 words · 1 changed");
    expect(v.pgWnone).toBe(false);
    const q = build("words", data({ words } as Partial<SettingsPageData>), { ui: { wyEdit: false, wyVal: null, wyErr: "", wq: "guard" } });
    expect(q.pgWrows.map((r: { key: string }) => r.key)).toEqual(["kit.save"]);
    expect(build("words", data()).pgWrows).toEqual([]);
  });
  it("Your profile: the name and role, the language from the server; no phone, email or password row; a pick writes the language", () => {
    const a = { ...actions(), setLanguage: vi.fn() };
    const v = settingsValues({ viewer: owner, pane: "profile", data: data({ me: { language: "es" } } as Partial<SettingsPageData>), actions: a, bag, layout: { panes: ["company", "profile"] } });
    expect(v.pgMe.map((r: { k: string }) => r.k)).toEqual(["Name", "Role"]);
    expect(v.pgLangOpts.map((o: { label: string; pressed: string }) => [o.label, o.pressed])).toEqual([["English", "false"], ["Español", "true"]]);
    v.pgLangOpts[0].pick();
    expect(a.setLanguage).toHaveBeenCalledWith("en");
    expect(v.hasProfileContact).toBe(false);
    expect(build("profile", data()).pgLangOpts).toEqual([]);
  });
});

describe("review findings on T2", () => {
  const pm = viewerFrom({ ...record, role: "project_manager", isOwner: undefined });
  const ALL3 = ["company", "data", "sources", "words"];
  const words = { files: { en: { "kit.save": "Save" }, es: { "kit.save": "Guardar" } }, changes: { en: {}, es: {} } };
  const city = { permits: { store: { dataAsOf: "2026-12-01", rowCount: 5 }, lastRun: null, message: null }, parcels: { store: null, lastRun: null, message: null }, lastUpload: null, credit: "Source: example credit" };
  const rich = () => data({ city, words } as Partial<SettingsPageData>);

  it("1. a viewer who is not Owner or Admin never gets data, sources or words, whatever layout.mine lists", () => {
    for (const viewer of [sales, pm]) {
      for (const pane of ["data", "sources", "words", "st-backup"]) {
        const v = settingsValues({ viewer, pane, data: rich(), actions: actions(), bag, layout: { mine: ALL3 } });
        expect(v.pgNav.map((n: { label: string }) => n.label), pane).toEqual(["Company"]);
        expect(v.pgIs, pane).toMatchObject({ data: false, sources: false, words: false, company: true });
        expect(v.pgBackup).toBe(false);
      }
    }
    const some = settingsValues({ viewer: pm, pane: "words", data: rich(), actions: actions(), bag, layout: { mine: ["company", "words", "profile", "sources"] } });
    expect(some.pgNav.map((n: { label: string }) => n.label)).toEqual(["Company", "Your profile"]);
    for (const pane of ["sources", "words"]) expect(settingsValues({ viewer: owner, pane, data: rich(), actions: actions(), bag, layout: { panes: ["company", "sources", "words"] } }).pgIs[pane]).toBe(true);
  });
  it("2. the backup, city and words rows are built only for an Owner or Admin, though the data was passed", () => {
    const d = rich();
    const v = settingsValues({ viewer: sales, pane: "company", data: d, actions: actions(), bag, layout: { mine: ALL3 }, ui: { wyEdit: false, wyVal: null, wyErr: "", wq: "zzz" } });
    expect(v).toMatchObject({ hasBackupNote: false, pgBackupNote: null, pgCopies: [], pgDiskLine: "", pgRestoreChecks: [], pgRestoreLine: "", pgBackupLine: "" });
    expect(v).toMatchObject({ pgSrcRows: [], pgSrcP: { busy: false }, pgSrcC: { busy: false }, pgSrcU: { busy: false }, pgWrows: [], pgWcount: "", pgWnone: false, pgWnoneLine: "" });
    expect(text(v)).not.toMatch(/example credit|City data|No backup has run|kit\.save|Guardar/);
    const o = settingsValues({ viewer: owner, pane: "company", data: d, actions: actions(), bag });
    expect(o.hasBackupNote).toBe(true);
    expect(o.pgSrcRows).toHaveLength(2);
    expect(o.pgWrows).toHaveLength(1);
  });
  it("3. the matrix cells and the Payments input carry the design's fields; the defaults are unchanged", () => {
    const m = build("roles", data(), { layout: { roles: { cols: [{ name: "A", who: "a" }], rows: [{ thing: "T", why: "", cells: [{ v: "x", lock: false, ctl: true, sw: true, sub: "Sub", sr: "Say" }, { v: "y" }] }] } } }).pgMx[0].cells;
    expect(m[0]).toEqual({ v: "x", lock: false, ctl: true, sw: true, sub: "Sub", hasSub: true, sr: "Say" });
    expect(m[1]).toEqual({ v: "y", lock: true, ctl: false, sw: false, sub: "", hasSub: false, sr: ", fixed. Read only." });
    expect(build("roles", data(), { layout: { roles: { cols: [], rows: [{ thing: "T", why: "", cells: [{ v: "z", lock: false }] }] } } }).pgMx[0].cells[0].sr).toBe("");
    expect(build("payments", data(), { layout: { payments: { state: "On", on: true, dis: false, line: "Cards on" } } })).toMatchObject({ pgCapDis: false, pgCapOn: "true", pgCapLine: "Cards on", paymentsState: "On" });
    expect(build("payments", data(), { layout: { payments: { state: "Soon" } } })).toMatchObject({ pgCapDis: true, pgCapOn: "false", pgCapLine: "Soon", paymentsState: "Soon" });
    expect(build("payments")).toMatchObject({ pgCapDis: true, pgCapOn: "false", pgCapLine: "Off", paymentsState: "Off" });
  });
  it("4. the question lists have no source: hasQuestionLists is off", () => {
    expect(build("ready").hasQuestionLists).toBe(false);
  });
  it("5. an empty search on a loaded word file draws no No word matches line; a search with no hit still does", () => {
    const ui = (wq: string) => ({ wyEdit: false, wyVal: null, wyErr: "", wq });
    const w = data({ words } as Partial<SettingsPageData>);
    expect(build("words", w, { ui: ui("") }).pgWnoneLine).toBe("");
    expect(build("words", w, { ui: ui("   ") }).pgWnoneLine).toBe("");
    expect(build("words", w, { ui: ui("zzz") }).pgWnoneLine).toBe("No word matches \u201czzz\u201d.");
    expect(build("words", w, { ui: { ...ui(""), wch: true } }).pgWnoneLine).toBe("No word has been changed yet.");
    expect(build("words", data()).pgWnoneLine).toBe("Words are unknown.");
  });
  it("6. with no layout an Owner's A49 keys are A49's, value for value (A49 = add6a80, the parent of 9f4510e)", () => {
    // The keys A50 added or changed. Each is read only by the block of a pane that is not drawn without a layout (pgIs is
    // one of the hashed keys), so none of them shows on the A49 page. Everything else, 102 keys, must be what A49 built.
    // Recorded by running A49's builder (git show add6a80:app/pages/settings/values.ts) on this same input and hashing the
    // function-free JSON of those keys, sorted.
    const NEW_OR_CHANGED = ["hasAccessRows", "hasAlertSettings", "hasDefaultLeadPerson", "hasDeviceAlerts", "hasEffectiveFrom", "hasLicenceExpiry", "hasLicenceNotRequired", "hasPeddlerLicence", "hasProfileContact", "hasQuestionLists", "hasRetireNote", "hasRetireReasons", "hasRoleNotices", "hasStormRows", "pgAlertBad", "pgAlertErr", "pgAlertIn", "pgAlertNow", "pgAlertSave", "pgAlertVal", "pgDiskLine", "pgHailLine", "pgHailOpts", "pgLeadOpts", "pgLic", "pgListSave", "pgLsS", "pgMyNoticesLine", "pgNx", "pgQaN", "pgQcN", "pgRestoreChecks", "pgRestoreLine", "pgSrcC", "pgSrcP", "pgWH", "pgWS", "pgWch", "pgWchToggle", "pgWcount", "pgWmore", "pgWmoreGo", "pgWmoreLabel", "pgWnoneLine", "pgWordSave", "pgWq", "pgWqIn"];
    const A49: Record<string, string> = { company: "5a5522b7682e8e3e", roles: "cf2a3345c3db79c4", rates: "ba2f6324cf1cfee5", paperwork: "5a8a630c56650fc1", documents: "2936ea49e6498b27", payments: "bf68af8365394744", "st-backup": "349331a4c6ede370" };
    for (const [pane, hash] of Object.entries(A49)) {
      const v = build(pane);
      const sub = Object.keys(v).filter((k) => !NEW_OR_CHANGED.includes(k)).sort().map((k) => [k, v[k]]);
      expect(sub, pane).toHaveLength(102);
      expect(createHash("sha256").update(text(sub)).digest("hex").slice(0, 16), pane).toBe(hash);
      for (const id of ["sources", "ready", "lists", "notices", "storm", "words", "profile", "data", "access", "website"]) expect(v.pgIs[id], pane + " " + id).toBe(false);
    }
  });
});

describe("the port gate fails closed on the live page (A50a done gate)", () => {
  // tools/port/port.mjs draws a GATED_PARTS part whenever its flag is not strictly false, so the legacy sample still draws it.
  // On the live page every flag must therefore be present and false; a gate added there without a values.ts line fails here.
  it("every GATED_PARTS flag is strictly false for the Owner and for Sales on every pane, with no storm rows", () => {
    const flags = [...new Set(Object.values(GATED_PARTS as Record<string, { flag: string }[]>).flat().map((p) => p.flag))];
    expect(flags.length).toBeGreaterThan(0);
    const live = ["company", "roles", "rates", "paperwork", "documents", "payments", "sources", "ready", "lists", "notices", "storm", "words", "profile"];
    for (const pane of live) {
      const owner = build(pane, data(), { layout: { panes: live } });
      const s = salesBuild(pane, { layout: { panes: live, mine: ["company", "profile"] } });
      for (const f of flags) {
        expect(owner[f], `owner ${pane} ${f}`).toBe(false);
        expect(s[f], `sales ${pane} ${f}`).toBe(false);
      }
    }
  });
});

describe("B3a: the live page behind the design (A50b)", () => {
  const rowsOf = (d: SettingsPageData): Record<string, any>[] => build("rates", d).pgGroups.flatMap((g: { rows: Record<string, any>[] }) => g.rows);
  const prov = (id: string, over: Partial<SettingsLine> = {}) => line(id, { status: "Provisional", word: "Provisional", source: "signed", value: "72 elapsed hours from executed_at", ...over });

  it("2. a Provisional line with its recorded value is known, shows the value and says Provisional, not Set", () => {
    const r = rowsOf(data({ settings: { settings: [prov("CLK-3"), prov("NUM-1")] } as SettingsPageData["settings"] })).find((x) => x.code === "CLK-3")!;
    expect(r).toMatchObject({ known: true, unknown: false, value: "72 elapsed hours from executed_at", status: "Provisional" });
  });
  it("2. a Provisional line with no value in hand (a role that may not see it) stays unknown with the provisional chip", () => {
    const r = rowsOf(data({ settings: { settings: [prov("CLK-3", { value: undefined })] } as SettingsPageData["settings"] })).find((x) => x.code === "CLK-3")!;
    expect(r).toMatchObject({ known: false, unknown: true, word: "provisional", status: "Provisional", value: "" });
  });
  it("2. a Confirmed line still says Set, and the switch line MNY-8 keeps the server's Off", () => {
    const rows = rowsOf(data({ settings: { settings: [line("CLK-3"), line("MNY-8", { word: "Off", status: "Confirmed", value: "Off until Carson opens the account" })] } as SettingsPageData["settings"] }));
    expect(rows.find((x) => x.code === "CLK-3")!.status).toBe("Set");
    expect(rows.find((x) => x.code === "MNY-8")!.status).toBe("Off");
  });
  it("2. a custom price still says Custom", () => {
    expect(rowsOf(data()).find((x) => x.code === "PRC-1")!.status).toBe("Custom");
  });

  const booking = { email: null, phone: "(555) 010-0199" };
  it("4. the Booking contact: Owner/Admin read-only row from the stored contact; Not set after a read that says none; unavailable on a failed read", () => {
    const find = (v: Bag) => v.pgCo.find((r: { k: string }) => r.k === "Booking contact");
    expect(find(build("company", data({ bookingContact: booking } as Partial<SettingsPageData>)))).toMatchObject({ v: "(555) 010-0199", cls: "" });
    expect(find(build("company", data({ bookingContact: { email: null, phone: null } } as Partial<SettingsPageData>)))).toMatchObject({ v: "Not set", cls: "pg-ns" });
    expect(find(build("company", data({ bookingContact: null, unavailable: { bookingContact: true } } as Partial<SettingsPageData>)))).toMatchObject({ v: "unavailable" });
    expect(find(build("company"))).toBeUndefined();
  });
  it("4. another seat never gets the Booking contact row, though the data was passed", () => {
    const v = settingsValues({ viewer: sales, pane: "company", data: data({ bookingContact: booking } as Partial<SettingsPageData>), actions: actions(), bag });
    expect(text(v)).not.toContain("0199");
    expect(v.pgCo.some((r: { k: string }) => r.k === "Booking contact")).toBe(false);
  });
});
