// A49 T3: the Settings values builder (app/pages/settings/values.ts) from fixture data: the six panes, Payments "Off", the
// Owner's role read only, no sample rows with a part off, the backup notice, and the one status-word mapping.
import { describe, expect, it, vi } from "vitest";

import { historyLines, settingsValues, type SettingsActions, type SettingsInput, type SettingsLine, type SettingsPageData } from "../../app/pages/settings/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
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
