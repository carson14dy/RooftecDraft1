import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { isAgreementDelivery } from "../../app/components/agreement/view";
import { canReadPayments, PaymentsLine } from "../../app/components/payments/PaymentsEntry";
import { ProjectTabs } from "../../app/components/ProjectTabs";
import { type Actor, can, type Role } from "../../server/authorize";

// T14 stage 4 (S4-O2): the Payments entry points. The client mirror of payment.read is pinned to the server's
// can() for every role and grant; money deliveries leave the Agreement delivery log. Synthetic values only.

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const html = (el: Parameters<typeof createElement>[0] | ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, el as never));

describe("canReadPayments parity with server can()", () => {
  const roles: Role[] = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"];
  for (const role of roles) {
    for (const internalCostGrant of [false, true]) {
      for (const historyConfirmGrant of [false, true]) {
        it(`${role} cost=${internalCostGrant} history=${historyConfirmGrant}`, () => {
          const actor: Actor = { userId: "u", companyId: "c", membershipId: "m", role, readinessGrant: false, internalCostGrant, historyConfirmGrant };
          expect(canReadPayments({ role })).toBe(can(actor, "payment.read"));
          expect(canReadPayments({ role })).toBe(role === "owner_admin");
        });
      }
    }
  }
});

describe("entry components", () => {
  // Design draft 1 (Cream), review F30: the Payments entry is the project tab bar's Payments tab (the title-row button
  // it replaces duplicated the tab). It shows for the role that may read payments, and for no one else.
  it("the project tab bar links to the ledger for the Owner/Admin only", () => {
    const out = html(createElement(ProjectTabs, { projectId: "p1", current: "quote", me: { role: "owner_admin" } }));
    expect(out).toContain('href="/projects/p1/payments"');
    expect(out).toContain('data-testid="payments-link"');
    expect(out).toContain(">Payments<");
    for (const role of ["estimator", "crew"] as const) {
      const other = html(createElement(ProjectTabs, { projectId: "p1", current: "quote", me: { role } }));
      expect(other, role).not.toContain("/payments");
      expect(other, role).not.toContain(">Payments<");
    }
  });
  it("PaymentsLine shows dollars when known", () => {
    const out = html(createElement(PaymentsLine, { payments: { collected: "925.00", outstanding: "8325.00", state: "executed" } }));
    expect(out).toContain("$925.00 collected");
    expect(out).toContain("$8,325.00 outstanding");
  });
  it("PaymentsLine words a recorded zero, so the Agreement page never prints $0.00 (T13 page rule)", () => {
    const none = html(createElement(PaymentsLine, { payments: { collected: "0.00", outstanding: "9250.00", state: "executed" } }));
    expect(none).toContain("Payments: nothing collected yet, $9,250.00 outstanding");
    const paid = html(createElement(PaymentsLine, { payments: { collected: "9250.00", outstanding: "0.00", state: "executed" } }));
    expect(paid).toContain("Payments: $9,250.00 collected, nothing outstanding");
    for (const out of [none, paid]) expect(out).not.toContain("$0.00");
  });
  it("PaymentsLine reads unknown, never $0.00, without an executed agreement", () => {
    const out = html(createElement(PaymentsLine, { payments: null }));
    expect(out).toContain("unknown");
    expect(out).toContain("no executed agreement yet");
    expect(out).not.toContain("$0.00");
  });
});

describe("isAgreementDelivery", () => {
  it("keeps money and quote deliveries out of the Agreement log", () => {
    for (const purpose of ["quote", "invoice", "receipt", "payment_reminder"] as const) expect(isAgreementDelivery({ purpose })).toBe(false);
    for (const purpose of ["agreement", "reminder", "executed_copy"] as const) expect(isAgreementDelivery({ purpose })).toBe(true);
  });
});

describe("route wiring", () => {
  it("agreement page", () => {
    const s = read("app/routes/project-agreement.tsx");
    expect(s).toContain("page.can.payment ? <PaymentsLine");
    expect(s).not.toContain('d.purpose !== "quote"');
  });
  it("the tab bar gates Payments on the mirror, and every project page passes the signed-in role to it (review F30)", () => {
    expect(read("app/components/ProjectTabs.tsx")).toContain("if (canReadPayments(me)) tabs.push({ key: \"payments\"");
    for (const page of ["project-quote", "project-measurements", "project-agreement"]) {
      expect(read(`app/routes/${page}.tsx`), page).toMatch(/<ProjectTabs projectId=\{id\} current="[a-z]+" me=\{me\} \/>/);
    }
  });
});
