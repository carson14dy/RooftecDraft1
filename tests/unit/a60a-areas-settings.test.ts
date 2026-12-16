// A60a T3: the Areas pane is the live page's own, for the Owner/Admin only (service areas, docs/briefs/a60a-areas-foundation.md).
// The design has no such pane: it is in values.ts's REGISTRY (so a layout can draw it) but not in PANES, which the sample build uses.
import { describe, expect, it, vi } from "vitest";

import { offersDelete } from "../../app/pages/settings/AreasPane";
import { PANES, settingsValues, type SettingsActions, type SettingsPageData } from "../../app/pages/settings/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const sales = viewerFrom({ ...record, role: "estimator", isOwner: undefined });
const pm = viewerFrom({ ...record, role: "project_manager", isOwner: undefined });
const data = { company: { name: "Example Roofing", time_zone: "America/Chicago", legal_name: null, legal_address: null, city_license_no: null, excise_license_no: null, labor_warranty_years: null }, legal: null, settings: { settings: [] }, rates: { custom: [] }, backups: null, laborWarranty: null } as unknown as SettingsPageData;
const actions = (): SettingsActions => ({ go: vi.fn(), retry: vi.fn(), editCompany: vi.fn(), openSetting: vi.fn(), restoreRate: vi.fn(), setLaborWarranty: vi.fn(), exportRecords: vi.fn() });
const labels = (v: Readonly<Record<string, any>>): string[] => v.pgNav.map((n: { label: string }) => n.label);
const live = ["company", "roles", "rates", "paperwork", "documents", "payments", "sources", "ready", "lists", "notices", "storm", "areas", "words", "profile"];

describe("the Areas pane", () => {
  it("is drawn for the Owner when the layout lists it, after Storm and map data", () => {
    const v = settingsValues({ viewer: owner, pane: "areas", data, actions: actions(), bag: {}, layout: { panes: live, mine: ["company", "profile"] } });
    expect(v.pgIs.areas).toBe(true);
    expect(v.pgIs.company).toBe(false);
    expect(v.pgPaneName).toBe("Areas");
    expect(labels(v)).toContain("Areas");
    expect(labels(v).indexOf("Areas")).toBe(labels(v).indexOf("Storm and map data") + 1);
  });
  it("is never drawn for a viewer who is not the Owner, whatever the layout lists, and its address opens the first pane", () => {
    for (const viewer of [sales, pm]) {
      const v = settingsValues({ viewer, pane: "areas", data, actions: actions(), bag: {}, layout: { panes: live, mine: ["company", "areas", "profile"] } });
      expect(labels(v)).not.toContain("Areas");
      expect(v.pgIs.areas).toBeFalsy();
      expect(v.pgIs.company).toBe(true);
    }
  });
  it("is not in the design's panes: a layout built from PANES (the sample build's) draws no Areas entry and no Areas pane", () => {
    expect(PANES.map((p) => p[0])).not.toContain("areas");
    const v = settingsValues({ viewer: owner, pane: "areas", data, actions: actions(), bag: {}, layout: { panes: PANES.map((p) => p[0]) } });
    expect(labels(v)).not.toContain("Areas");
    // No `areas` key at all: the bag of a layout without the pane is key for key what it was (settings-values.test.ts hashes it).
    expect("areas" in v.pgIs).toBe(false);
    expect(v.pgIs.company).toBe(true);
  });
});

describe("the Areas pane's Delete", () => {
  it("is offered on every area while there is another one, so the default and an area with records can warn and go (2026-12-16)", () => {
    expect([0, 1].map(offersDelete)).toEqual([false, false]);
    expect([2, 5].map(offersDelete)).toEqual([true, true]);
  });
});
