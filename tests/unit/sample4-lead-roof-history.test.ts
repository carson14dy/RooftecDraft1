import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { leadBag, NO_ACTIONS, NO_UI, type LeadData, type LeadHead, type LeadInput } from "../../app/pages/project/lead/bag";
import type { Entry } from "../../app/pages/property/values";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Lead";

// Sample 4: the Lead page's "Roof history" card shows the property's own entries (GET /api/properties/:id). Synthetic data only.
const JOB = "22222222-2222-2222-2222-222222222222";
const PROP = "33333333-3333-3333-3333-333333333333";
const MAY = { manage: true, consent: true, language: true, historyConfirm: true, movePin: true, dnc: true, logCall: true, bookVisit: true };
const head = (over: Partial<LeadHead> = {}): LeadHead => ({
  id: JOB, jobNumber: "P-1001", status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls",
  property_id: PROP, may: MAY, ...over,
});
const entry = (o: Partial<Entry> = {}): Entry => ({
  id: "e1", year: "2011", work: "Full replacement", detail: null, selected_source_id: null, selection_reason: null, revision: 1,
  sources: [{ id: "s1", kind: "Customer said", givenBy: "Terry Olsen", claim: "New in 2011", evidence: null }], ...o,
});
const bag = (history: LeadData["history"], over: Partial<LeadInput> = {}, h: Partial<LeadHead> = {}) =>
  leadBag({
    jobId: JOB, role: "owner_admin", data: { head: head(h), step: { id: "leads", label: "Leads" }, levels: null, assignedToMe: null, history }, now: new Date("2026-12-10T16:00:00Z"),
    offline: false, ui: NO_UI, act: NO_ACTIONS, ...over,
  });
const drawn = (b: Record<string, unknown>) => renderToStaticMarkup(createElement(Fragment, null, Page(b), PageAfter(b)));

describe("the Lead page's roof history", () => {
  it("lists the property's entries, contractor-entered and permit-derived, with their sources", () => {
    const permit = entry({ id: "e2", year: "2016", work: "Re-roof", detail: "Tear off", sources: [{ id: "s2", kind: "Permit record", givenBy: "Missoula permit lookup", claim: null, evidence: "BP-1" }] });
    const b = bag([permit, entry()]);
    const rows = b.pgHist as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.line)).toEqual(["2016 · Re-roof · Tear off", "2011 · Full replacement"]);
    expect(rows[0]!.src).toBe("Permit record · Source given by Missoula permit lookup");
    expect(rows[1]!.src).toBe("Customer said · Source given by Terry Olsen · “New in 2011”");
    expect(b.pgHistNone).toBe(false);
    expect(b.pgHistDis).toBe(false);
    const html = drawn(b);
    expect(html).toContain("2016 · Re-roof · Tear off");
    expect(html).not.toContain("No roof history entered");
  });
  it("says there is none only when the read succeeded with no entries", () => {
    const b = bag([]);
    expect(b.pgHistNone).toBe(true);
    expect(drawn(b)).toContain("No roof history entered");
  });
  it("marks sources that disagree, and leads Choose and Add to the property page", () => {
    const go = vi.fn();
    const two = entry({ sources: [entry().sources[0]!, { id: "s2", kind: "Permit record", givenBy: "City", claim: "2012", evidence: null }] });
    const b = bag([two], { act: { ...NO_ACTIONS, go } });
    const row = (b.pgHist as Array<Record<string, unknown>>)[0]!;
    expect(row.dis).toBe(true);
    expect(row.canChoose).toBe(true);
    expect(b.pgHistDis).toBe(true);
    (row.choose as () => void)();
    (b.pgHistAddGo as () => void)();
    expect(go).toHaveBeenNthCalledWith(1, `/properties/${PROP}`);
    expect(go).toHaveBeenNthCalledWith(2, `/properties/${PROP}`);
    expect(b.pgHistAdd).toBe(true);
    // A role the server does not let confirm sees the note instead of the button.
    const ro = bag([two], {}, { may: { ...MAY, historyConfirm: false } });
    expect((ro.pgHist as Array<Record<string, unknown>>)[0]!.canChoose).toBe(false);
    expect(ro.pgHistNoChoose).toBe(true);
  });
  it("shows a chosen source and no longer calls it a disagreement", () => {
    const two = entry({ selected_source_id: "s2", selection_reason: "Permit is dated", sources: [entry().sources[0]!, { id: "s2", kind: "Permit record", givenBy: "City", claim: null, evidence: null }] });
    const row = (bag([two]).pgHist as Array<Record<string, unknown>>)[0]!;
    expect(row).toMatchObject({ dis: false, chosenOn: true, chosenT: "Chosen source: Permit record. Permit is dated" });
  });
  it("never claims 'no roof history' while loading, refused or failed", () => {
    for (const h of [undefined, "loading", "denied"] as const) {
      const b = bag(h);
      expect(b.pgHistNone).toBe(false);
      expect(b.pgHist).toEqual([]);
      expect(drawn(b)).not.toContain("No roof history entered");
    }
    const failed = bag("unavailable");
    expect(failed.pgHistNone).toBe(false);
    expect(drawn(failed)).toContain("Roof history could not be read right now.");
    expect(drawn(failed)).not.toContain("No roof history entered");
  });
  it("draws no history for a job without a property id", () => {
    const b = bag([entry()], {}, { property_id: undefined });
    expect(b.pgHistAdd).toBe(false);
    expect((b.pgHist as unknown[]).length).toBe(1);
  });
});
