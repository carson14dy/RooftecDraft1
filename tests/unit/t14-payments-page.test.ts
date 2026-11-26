import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import type { AgreementPageData, DeliveryView } from "../../app/components/agreement/view";
import type { PaymentsData } from "../../app/components/payments/payments-view";
import { PaymentsBody } from "../../app/routes/project-payments";
import * as fixtures from "./t14-payments-fixtures";

// T14 stage 4 (S4-O8): the Payments page. Synthetic values only.

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

const agreementPage = {
  project: { id: "p1", addressLine: "100 Example St", unit: null, city: "Sioux Falls" },
  can: { manage: true, send: true, payment: true },
  rulesPack: { version: "v", counsel: "pending counsel", line: "l", sha256: "0" },
  company: { legalName: "Example Roofing", legalAddress: "x", cityLicenseNo: "x", exciseLicenseNo: "x", notSet: [], timeZone: "America/Chicago", timeZoneMatches: true },
  eligibleVersions: [],
  contacts: fixtures.contacts,
  members: [],
  today: "2026-11-08",
  agreement: null,
  history: [],
  orderGate: { allowed: false, releaseAt: "", reasons: [] },
  payments: null,
} as unknown as AgreementPageData;

const delivery = (purpose: DeliveryView["purpose"], id: string): DeliveryView => ({
  id, purpose, channel: "in_person", channelText: "In person", mode: "manual", simulated: false, projectContactId: fixtures.OWNER_CONTACT_ID,
  contactName: "Pat Example", recipient: "in person", versionId: "v1", agreementId: fixtures.AGREEMENT_ID, paymentDocumentId: null, files: [],
  status: "draft", suppressedReason: null, failedReason: null, message: null, link: null, created: null, approved: null, handed: null, sentAt: null,
  outcome: null, revision: 1,
});

function render(data: PaymentsData, extra: { refused?: string | null; deliveries?: DeliveryView[] } = {}): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(PaymentsBody, { data, agreementPage, deliveries: extra.deliveries ?? [], refused: extra.refused ?? null, error: null, onDone: () => {}, onConflict: () => {} })),
  );
}

describe("payments page", () => {
  it("(a) route is registered", () => {
    expect(read("app/routes.ts")).toContain('route("projects/:id/payments", "routes/project-payments.tsx")');
  });
  it("(b) layout", () => {
    const html = render(fixtures.paymentsData());
    expect(html).toContain("payments-grid");
    const main = html.slice(html.indexOf("payments-main"), html.indexOf("payments-rail"));
    for (const t of ["schedule", "events", "money-deliveries"]) expect(main).toContain(`data-testid="${t}"`);
    const rail = html.slice(html.indexOf("payments-rail"));
    for (const t of ["money-states", "documents", "waiting-panel", "lien-panel"]) expect(rail).toContain(`data-testid="${t}"`);
    expect(html).not.toContain('data-testid="refund-panel"');
    expect(html).toContain("Payments, agreement executed");
    const base = fixtures.paymentsData() as Extract<PaymentsData, { agreement: { id: string } }>;
    const cancelled = render({ ...base, agreement: { ...base.agreement, state: "cancelled" } });
    expect(cancelled).toContain('data-testid="refund-panel"');
    expect(cancelled).toContain("Payments, agreement cancelled");
  });
  it("(c) no agreement", () => {
    const html = render(fixtures.noAgreement());
    expect(html).toContain('data-testid="no-agreement"');
    expect(html).toContain("no executed agreement on this project");
    expect(html).not.toContain("payments-grid");
  });
  it("(d) refused banner", () => {
    const html = render(fixtures.paymentsData(), { refused: "x" });
    expect(html).toMatch(/data-testid="refused"[^>]*tabindex="-1"|tabindex="-1"[^>]*data-testid="refused"/);
  });
  it("(e) money deliveries only", () => {
    const html = render(fixtures.paymentsData(), { deliveries: [delivery("receipt", "r1"), delivery("agreement", "a1")] });
    const md = html.slice(html.indexOf('data-testid="money-deliveries"'), html.indexOf("payments-rail"));
    expect(md).toContain('data-purpose="receipt"');
    expect(md).not.toContain('data-purpose="agreement"');
  });
  it("(f) route source gates before any request", () => {
    const s = read("app/routes/project-payments.tsx");
    expect(s.indexOf("canReadPayments(me) ?")).toBeGreaterThan(-1);
    expect(s.indexOf("canReadPayments(me) ?")).toBeLessThan(s.indexOf("api<"));
    expect(s).toContain("createLatest");
  });
  it("(g) css", () => {
    // The payments rules live in their own file since the stylesheet was split by area (design draft 1, stage 0).
    const css = read("app/styles/old/payments.css");
    for (const c of [".payments-grid", ".money-grid", ".ledger-table", ".event-list", ".row-actions", ".chip"]) expect(css).toContain(c);
    const m = css.match(/@media \(max-width: 860px\) \{[^}]*\.payments-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    expect(m).not.toBeNull();
  });
});
