import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DocumentsCard } from "../../app/components/payments/DocumentsCard";
import { AGREEMENT_ID, documents, knownSchedule, OWNER_CONTACT_ID, unsetSchedule } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O5): invoices, receipts and credit memos. A34d2 ticket 2: only the one GAP stays (the old row printed Due now, Paid to date and the number note; the new page's row does not). The rest moved to a34d2-repointed.test.ts (docs/tasks/A34d2.md). Synthetic values only.

const payers = [
  { projectContactId: OWNER_CONTACT_ID, name: "Pat Example", role: "owner" },
  { projectContactId: "22222222-2222-4222-8222-222222222223", name: "Sam Payer", role: "payer" },
];
const render = (o: { canManage?: boolean; schedule?: ReturnType<typeof knownSchedule>; docs?: ReturnType<typeof documents> } = {}) =>
  renderToStaticMarkup(
    createElement(DocumentsCard, {
      agreementId: AGREEMENT_ID,
      agreementState: "executed",
      schedule: o.schedule ?? knownSchedule(),
      documents: o.docs ?? documents(),
      payers,
      canManage: o.canManage ?? true,
      onDone: () => {},
      onConflict: () => {},
    }),
  );
const rows = (html: string) => html.split('data-testid="document"').slice(1);

describe("DocumentsCard", () => {
  it("(a) shows each document with its figures, PDF link and number note", () => {
    const html = render({ canManage: false });
    const r = rows(html);
    expect(r).toHaveLength(2);
    const receipt = r.find((x) => x.includes('data-kind="receipt"')) as string;
    const invoice = r.find((x) => x.includes('data-kind="invoice"')) as string;
    expect(invoice).toContain("Due now $2,775.00");
    expect(invoice).toContain("Paid to date $925.00");
    expect(invoice).not.toContain("Credited");
    expect(receipt).toContain("Amount $925.00");
    for (const d of documents()) expect(html).toContain(`href="${d.pdfUrl}"`);
    expect(html.match(/Open PDF/g)).toHaveLength(2);
    expect(html).toContain("Number: not yet assigned");
    expect(html).toContain("NUM-1 format unset");
    expect(html).toContain("Invoices, receipts and credit memos");
  });
});
