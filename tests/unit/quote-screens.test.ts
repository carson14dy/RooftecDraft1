import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { VersionActions } from "../../app/components/quote/VersionActions";
import { VersionDetail } from "../../app/components/quote/VersionDetail";
import { StatePills, VersionList } from "../../app/components/quote/VersionList";
import type { VersionDetailData, VersionHeader } from "../../app/components/quote/view";

// The Quote screen's components rendered to static markup (T12 review): a superseded draft reads Superseded and
// offers no Approve or Return (F9); a returned or voided version never reads "set at approval" (F9); the return
// reason shows in the phone list and to every role on the version itself (F11); an internal figure left unknown by
// the customer pitch add-on names PRC-3 (F28); an accepted version shows its banner (F40). Synthetic versions only.

const head = (over: Partial<VersionHeader> = {}): VersionHeader => ({
  id: "v1",
  optionId: "o1",
  optionPosition: 1,
  optionName: "Option 1",
  number: 1,
  supersedesId: null,
  state: "draft",
  stateReason: null,
  superseded: false,
  expired: { known: false, reason: "set when Owner/Admin approves" },
  pricing: { mode: "direct-rate", basis: "cash" },
  total: { known: true, value: "9250.00" },
  validUntil: { known: false, reason: "set when Owner/Admin approves" },
  documentSha256: null,
  snapshotSha256: "a".repeat(64),
  constantsVersion: "0.5",
  pricedAt: "2026-11-07T15:00:00.000Z",
  prepared: { userId: "u1", name: "Synthetic Estimator", at: "2026-11-07T15:00:00.000Z" },
  approved: null,
  issued: null,
  closed: null,
  accepted: null,
  revision: 1,
  ...over,
});

const REASON = "Synthetic: customer asked for the ridge vent option; re-measure the rear slope";
const returned = (over: Partial<VersionHeader> = {}) =>
  head({ state: "returned", stateReason: REASON, closed: { userId: "u0", name: "Synthetic Owner", at: "2026-11-07T16:00:00.000Z" }, revision: 2, ...over });

const detailOf = (version: VersionHeader): VersionDetailData =>
  ({
    version,
    view: {
      showsCosts: false,
      pricing: { mode: "direct-rate", basis: "cash" },
      note: "",
      base: version.total,
      extras: [],
      extrasTotal: "0.00",
      total: version.total,
      workNotIncluded: { excluded: [], typed: [] },
      approvable: { ok: true, reasons: [] },
      warnings: [],
      draft: { sections: [], warnings: [] },
    },
    warnings: [],
    approvable: { ok: true, reasons: [] },
    customerPreview: { fromStoredDocument: false, lines: [{ text: "Synthetic Roofing" }], unprintable: [], advice: [] },
    pins: { measurementIds: ["m1"], sectionRevisions: { s1: 1 } },
    hashes: { snapshotSha256: version.snapshotSha256, snapshotVerified: true, documentSha256: version.documentSha256, documentVerified: null },
  }) as unknown as VersionDetailData;

/** The visible text of some markup, one space between elements. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
/** The markup of the element carrying data-testid="id" (its opening tag through the end of the markup). */
const fromTestId = (html: string, id: string) => {
  const at = html.indexOf(`data-testid="${id}"`);
  return at < 0 ? "" : html.slice(html.lastIndexOf("<", at));
};
const list = (versions: VersionHeader[]) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(VersionList, { versions, selectedId: null, hrefFor: (id: string) => `?version=${id}` })));
const detail = (v: VersionHeader, canApprove: boolean) =>
  renderToStaticMarkup(createElement(VersionDetail, { detail: detailOf(v), canApprove, canAccept: canApprove, onDone: () => {}, onConflict: () => {} }));

describe("a superseded draft (review F9)", () => {
  const v1 = head({ superseded: true });

  it("reads Superseded, not Awaiting approval", () => {
    const pills = text(renderToStaticMarkup(createElement(StatePills, { v: v1 })));
    expect(pills).toBe("Superseded");
    expect(text(renderToStaticMarkup(createElement(StatePills, { v: head() })))).toBe("Awaiting approval");
    // An approved version that a newer one superseded was still approved: both pills.
    expect(text(renderToStaticMarkup(createElement(StatePills, { v: head({ state: "approved", superseded: true }) })))).toBe("Approved Superseded");
  });

  it("offers Owner/Admin no Approve and no Return, says why, and keeps Void", () => {
    const html = renderToStaticMarkup(createElement(VersionActions, { detail: detailOf(v1), canApprove: true, canAccept: true, onDone: () => {}, onConflict: () => {} }));
    const t = text(html);
    expect(t).not.toContain("Approve version 1");
    expect(t).not.toContain("Return to the estimator");
    expect(t).toContain("Void version 1");
    expect(t).toContain("Version 1 has a newer version, so it is never approved; approve the latest one.");
    // The current draft still offers both.
    const current = text(renderToStaticMarkup(createElement(VersionActions, { detail: detailOf(head()), canApprove: true, canAccept: true, onDone: () => {}, onConflict: () => {} })));
    expect(current).toContain("Approve version 1");
    expect(current).toContain("Return to the estimator");
  });

  it("is never 'set at approval': its price-valid-until day and PDF say it was not approved", () => {
    const t = text(list([v1, head({ id: "v2", number: 2 })]));
    expect(t).toContain("Version 1 Superseded Direct-rate, cash $9,250.00 none: not approved");
    expect(t).toContain("Version 2 Awaiting approval Direct-rate, cash $9,250.00 set at approval");
  });
});

describe("a returned or voided version (review F9, F11)", () => {
  const v = returned();

  it("never reads 'set at approval' or 'none until Owner/Admin approves'", () => {
    const t = text(list([v]));
    expect(t).not.toContain("set at approval");
    expect(t).toContain("Price valid until: none: not approved");
    const d = text(detail(v, true));
    expect(d).not.toContain("set at approval");
    expect(d).not.toContain("none until Owner/Admin approves");
    expect(d).toContain("Customer PDF none: not approved");
    const voided = text(detail(returned({ state: "voided" }), true));
    expect(voided).not.toContain("set at approval");
    expect(voided).not.toContain("none until Owner/Admin approves");
    // A voided version that was approved keeps the day its price was valid until.
    const wasApproved = text(list([returned({ state: "voided", validUntil: { known: true, value: "2026-12-07" }, documentSha256: "b".repeat(64) })]));
    expect(wasApproved).toContain("Price valid until: December 7, 2026");
  });

  it("shows its reason in the phone list, as the table does", () => {
    const phone = text(fromTestId(list([v, head({ id: "v2", number: 2 })]), "versions-phone"));
    expect(phone).toContain(REASON);
  });

  it("shows its reason on the version itself to every role, the Estimator included", () => {
    for (const canApprove of [false, true]) {
      const html = detail(v, canApprove);
      expect(text(fromTestId(html, "closed-note")), `canApprove ${canApprove}`).toContain(REASON);
      expect(html.split('data-testid="closed-note"').length - 1, `canApprove ${canApprove}: shown once`).toBe(1);
    }
  });
});

describe("internal figures left unknown by the customer pitch add-on name its constant (review F28)", () => {
  it("cites PRC-3 beside the back-solved margin, the margin net of excise and the floor", () => {
    const why = "the price is unknown: customer pitch add-on unknown";
    const v = head({ total: { known: false, reason: "customer pitch add-on unknown (PRC-3)" } });
    const d = detailOf(v);
    const unknownOf = (reason: string) => ({ known: false, reason });
    (d.view as { internal?: unknown }).internal = {
      labor: { known: true, value: "2500.00" },
      materials: { known: true, value: "7500.00" },
      directCost: { known: true, value: "10000.00" },
      overheadPct: unknownOf("overhead unset (PRC-5)"),
      overheadOverride: null,
      marginPct: unknownOf("margin unset (PRC-6)"),
      costDerivedTotal: unknownOf("overhead unset (PRC-5)"),
      impliedMargin: unknownOf(why),
      excise: unknownOf("excise rate unset (MNY-4)"),
      impliedMarginNetOfExcise: unknownOf(why),
      floorCheck: unknownOf(why),
      laborOverrides: [],
      steepAddOns: [],
    };
    (d as { warnings: unknown[] }).warnings = [{ code: "addon-unset", message: "customer pitch add-on amount unset (PRC-3)", constant: "PRC-3", sectionId: "s1" }];
    const t = text(fromTestId(renderToStaticMarkup(createElement(VersionDetail, { detail: d, canApprove: true, canAccept: true, onDone: () => {}, onConflict: () => {} })), "version-internal"));
    expect(t).toContain("Back-solved margin");
    expect(t.match(/customer pitch add-on unknown \(PRC-3\)/g)).toHaveLength(3);
    expect(t).not.toMatch(/customer pitch add-on unknown(?! \(PRC-3\))/);
  });
});

describe("an accepted version (review F40)", () => {
  it("shows the accepted banner, bound to its PDF, and offers no form", () => {
    const v = head({
      state: "accepted",
      documentSha256: "c".repeat(64),
      validUntil: { known: true, value: "2026-12-07" },
      approved: { userId: "u0", name: "Synthetic Owner", at: "2026-11-07T16:00:00.000Z" },
      accepted: { userId: "u0", name: "Synthetic Owner", at: "2026-11-08T16:00:00.000Z" },
      revision: 3,
    });
    const t = text(renderToStaticMarkup(createElement(VersionActions, { detail: detailOf(v), canApprove: true, canAccept: true, onDone: () => {}, onConflict: () => {} })));
    expect(t).toContain("Accepted versions never change; changes come as change orders.");
    expect(t).toContain(`bound to PDF ${"c".repeat(12)}`);
    for (const control of ["Approve version", "Record acceptance", "Return to the estimator", "Void version"]) expect(t).not.toContain(control);
  });
});

describe("issued and declined versions (T13)", () => {
  const owner = { userId: "u0", name: "Synthetic Owner", at: "2026-11-07T16:00:00.000Z" };
  const issued = head({ state: "issued", documentSha256: "c".repeat(64), approved: owner, issued: owner, revision: 3 });

  it("read Issued and Declined, each as a pill with its word", () => {
    expect(text(renderToStaticMarkup(createElement(StatePills, { v: issued })))).toBe("Issued");
    expect(text(renderToStaticMarkup(createElement(StatePills, { v: head({ state: "declined", superseded: true }) })))).toBe("Declined");
  });

  it("an issued version offers acceptance (sending is never acceptance), the decline and void; its record names who issued it", () => {
    const t = text(renderToStaticMarkup(createElement(VersionActions, { detail: detailOf(issued), canApprove: true, canAccept: true, onDone: () => {}, onConflict: () => {} })));
    expect(t).toContain("Sending is never acceptance.");
    expect(t).toContain("Record acceptance");
    expect(t).toContain("Record that the customer declined");
    expect(t).toContain("Void version 1");
    expect(t).not.toContain("Approve version 1");
    expect(text(detail(issued, true))).toContain("Issued Synthetic Owner, Nov 7, 2026");
  });

  it("a declined version is final: its reason shows and nothing is offered", () => {
    const v = head({ state: "declined", stateReason: "Synthetic: chose to wait", documentSha256: "c".repeat(64), approved: owner, closed: owner, revision: 4 });
    const d = text(detail(v, true));
    expect(d).toContain("Declined by the customer Synthetic: chose to wait");
    for (const control of ["Approve version", "Record acceptance", "Record that the customer declined", "Void version"]) expect(d).not.toContain(control);
    expect(text(list([v]))).toContain("Declined: Synthetic Owner");
  });
});
