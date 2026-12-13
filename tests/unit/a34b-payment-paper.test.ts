import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  type PaymentDocument,
  type PaymentPaperFacts,
  type PaymentPaperKind,
  type S49Block,
  buildCreditMemo,
  buildInvoice,
  buildReceipt,
  entered,
  fingerprintMatches,
  parseTemplate,
  paymentPaper,
  paymentTemplateSource,
  templateReferences,
  wordingFor,
} from "@rooftec/domain";

const AT = "2026-11-06T15:00:00Z";
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const KINDS: PaymentPaperKind[] = ["invoice", "receipt", "credit_memo"];
const LANGS = ["en", "es"] as const;

const s49: S49Block = {
  legalName: entered("Synthetic Roofing LLC", "company record", AT),
  address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
  cityLicense: null,
  exciseLicense: null,
};
const e = (v: string) => entered(v, "test", AT);

// FX09 T14-PROG-1: a $9,250.00 contract, $925.00 paid, $2,775.00 due now.
const named = JSON.parse(readFileSync("fixtures/golden/t14-named-cases.json", "utf8")) as { cases: { id: string; progress: { contract: string; collected: string }; expect: { dueNow: string; printed: string[] } }[] };
const prog = named.cases.find((c) => c.id === "T14-PROG-1")!;

const invoice = () =>
  buildInvoice({
    s49,
    customer: e("Synthetic Customer"),
    property: e("100 Example Ave, Sioux Falls, SD"),
    issuedDay: "2027-06-01",
    installment: "progress",
    dueUpon: e("material delivery"),
    contract: BigInt(prog.progress.contract),
    paidToDate: BigInt(prog.progress.collected),
    dueNow: BigInt(prog.expect.dueNow),
    lienWaiver: "progress",
  });
const receipt = () =>
  buildReceipt({
    s49,
    customer: e("Synthetic Customer"),
    property: e("100 Example Ave, Sioux Falls, SD"),
    payment: { amount: 92_500n, receivedOn: "2027-06-02", tender: e("check"), installment: "deposit" },
    paidToDate: 92_500n,
    remaining: 832_500n,
  });
const memo = () =>
  buildCreditMemo({
    s49,
    customer: e("Synthetic Customer"),
    issuedDay: "2027-06-03",
    invoiceRef: { issuedOn: "2027-06-01", installment: "progress" },
    amount: 10_000n,
    reason: e("Shingle color corrected"),
  });
const docOf = (k: PaymentPaperKind): PaymentDocument => (k === "invoice" ? invoice() : k === "receipt" ? receipt() : memo());

const FULL: PaymentPaperFacts = {
  companyName: "Synthetic Roofing",
  companyPhone: "605-555-0100",
  companyEmail: "office@example.test",
  agreementNumber: "AGR-1",
  jobNumber: 42,
  contractVersion: 2,
  originalPriceCents: 900_000n,
  acceptedChangeOrders: [{ label: "1", cents: 25_000n, date: "2027-05-20" }],
  payerName: "Synthetic Customer",
  withinCancellationWindow: false,
  rulesPackVersion: 3,
  propertyAddress: "100 Example Ave, Sioux Falls, SD",
  balanceBeforeCents: 832_500n,
  balanceAfterCents: 822_500n,
};
const paper = (kind: PaymentPaperKind, language: "en" | "es", facts?: PaymentPaperFacts) =>
  paymentPaper({ kind, language, document: docOf(kind), ...(facts ? { facts } : {}), hash });
const names = (kind: PaymentPaperKind, language: "en" | "es") =>
  [...new Set(templateReferences(parseTemplate(paymentTemplateSource(kind, language))).map((r) => `${r.kind}:${r.inList ?? ""}:${r.name}`))].sort();

const PINNED: Record<PaymentPaperKind, string[]> = {
  invoice: [
    "flag::credits_to_date",
    "flag::excise_line_set",
    "flag::lien_waiver_offered",
    "flag::within_cancellation_window",
    "list::change_orders",
    "value::agreement_number",
    "value::amount_due_now",
    "value::balance_after_this",
    "value::city_licence_number",
    "value::company_display_name",
    "value::company_email",
    "value::company_phone",
    "value::contract_price_now",
    "value::contract_version_number",
    "value::credits_to_date",
    "value::customer_mailing_address",
    "value::customer_names",
    "value::document_fingerprint",
    "value::due_upon",
    "value::excise_line",
    "value::excise_treatment",
    "value::installment_name",
    "value::invoice_kind_heading",
    "value::invoice_number",
    "value::issued_on",
    "value::job_number",
    "value::original_contract_price",
    "value::page",
    "value::pages",
    "value::paid_to_date",
    "value::pending_counsel",
    "value::property_address",
    "value::rules_pack_version",
    "value::seller_address",
    "value::seller_name",
    "value::state_excise_licence_number",
    "value:change_orders:amount_signed",
    "value:change_orders:date",
    "value:change_orders:number",
  ],
  receipt: [
    "flag::credits_to_date",
    "flag::lien_waiver_number",
    "flag::overpaid_amount",
    "flag::paid_in_full",
    "flag::tender",
    "value::agreement_number",
    "value::amount_received",
    "value::applied_to",
    "value::balance_remaining",
    "value::city_licence_number",
    "value::company_display_name",
    "value::company_email",
    "value::company_phone",
    "value::contract_price_now",
    "value::credits_to_date",
    "value::customer_names",
    "value::document_fingerprint",
    "value::invoice_number",
    "value::job_number",
    "value::lien_waiver_number",
    "value::overpaid_amount",
    "value::page",
    "value::pages",
    "value::paid_to_date",
    "value::payer_name",
    "value::pending_counsel",
    "value::property_address",
    "value::receipt_number",
    "value::received_on",
    "value::rules_pack_version",
    "value::seller_address",
    "value::seller_name",
    "value::state_excise_licence_number",
    "value::tender",
  ],
  credit_memo: [
    "flag::corrected_invoice_number_set",
    "flag::refund_follows",
    "value::agreement_number",
    "value::balance_after",
    "value::balance_before",
    "value::city_licence_number",
    "value::company_display_name",
    "value::company_email",
    "value::company_phone",
    "value::corrected_installment",
    "value::corrected_invoice_date",
    "value::corrected_invoice_number",
    "value::credit_amount",
    "value::credit_reason",
    "value::customer_mailing_address",
    "value::customer_names",
    "value::document_fingerprint",
    "value::issued_on",
    "value::job_number",
    "value::memo_number",
    "value::page",
    "value::pages",
    "value::pending_counsel",
    "value::property_address",
    "value::rules_pack_version",
    "value::seller_address",
    "value::seller_name",
    "value::state_excise_licence_number",
  ],
};

describe("A34b payment paper: the templates", () => {
  for (const kind of KINDS) {
    it(`${kind}: the Spanish template reads the same fields as the English one`, () => {
      expect(names(kind, "es")).toEqual(names(kind, "en"));
    });
    it(`${kind}: the fields it reads are pinned`, () => {
      expect(names(kind, "en")).toEqual(PINNED[kind]);
    });
  }
  it("the credit memo template is Part A only", () => {
    expect(paymentTemplateSource("credit_memo", "en")).not.toContain("refund_number");
    expect(paymentTemplateSource("credit_memo", "es")).not.toContain("refund_number");
  });
});

describe("A34b payment paper: what prints", () => {
  // The sentence's own words, and the button text client-bundle.test.ts looks for (capitalised, so "Monto a pagar ahora" is not one).
  const PAY_LINK = /pay link|bank or card|enlace de pago|\bpay now\b(?! due)/i;
  const PAY_BUTTON = /\bPay [Nn]ow\b|\bPay (?:by|with) [Cc]ard\b|\bPagar [Aa]hora\b|\bPagar con [Tt]arjeta\b/;
  for (const kind of KINDS) {
    for (const language of LANGS) {
      it(`${kind} ${language}: no pay-link sentence, fingerprint is the hash of the printed text, wording is the stored version`, () => {
        for (const facts of [FULL, undefined]) {
          const p = paper(kind, language, facts);
          const all = `${p.printedText}\n${p.lines.map((l) => l.text).join("\n")}`;
          expect(all).not.toMatch(PAY_LINK);
          expect(all).not.toMatch(PAY_BUTTON);
          expect(p.fingerprint).toMatch(/^[0-9a-f]{64}$/);
          expect(fingerprintMatches(p.printedText, p.fingerprint, hash)).toBe(true);
          expect(p.printedText).not.toMatch(/Page n of N|Página n de N|\{\{/);
          const ref = wordingFor(kind, language);
          expect(p.wording).toEqual({ kind, docId: expect.stringMatching(/^D\d\d$/), language, version: ref.version, fingerprint: ref.fingerprint });
          expect(p.lines.length).toBeGreaterThan(5);
        }
      });
    }
  }

  it("the fingerprint equals documentFingerprint of the printed text (blank it and hash)", () => {
    const p = paper("receipt", "en", FULL);
    expect(hash(p.printedText.split(p.fingerprint).join(""))).toBe(p.fingerprint);
  });

  it("all facts absent: every kind prints in both languages without throwing, with not-set wording", () => {
    for (const kind of KINDS) {
      expect(() => paper(kind, "en")).not.toThrow();
      expect(() => paper(kind, "es")).not.toThrow();
      expect(paper(kind, "en").printedText).toContain("not set");
      expect(paper(kind, "es").printedText).toContain("no definido");
    }
  });

  it("the unset excise prints not set, in both languages", () => {
    expect(paper("invoice", "en", FULL).printedText).toContain("Contractor's excise tax: not set.");
    expect(paper("invoice", "es", FULL).printedText).toContain("Impuesto especial (excise) del contratista: no definido.");
  });

  it("T14-PROG-1: $9,250.00, $925.00 and $2,775.00 are on the invoice", () => {
    for (const language of LANGS) {
      const p = paper("invoice", language, FULL);
      const lines = p.lines.map((l) => l.text).join("\n");
      for (const s of prog.expect.printed) {
        expect(p.printedText, `${language} text ${s}`).toContain(s);
        expect(lines, `${language} lines ${s}`).toContain(s);
      }
    }
  });

  it("original price plus change orders that equal the contract print the breakdown", () => {
    const p = paper("invoice", "en", FULL);
    expect(p.printedText).toContain("Original contract price | $9,000.00");
    expect(p.printedText).toContain("Change order 1, June 1, 2027".replace("June 1, 2027", "May 20, 2027"));
    expect(p.printedText).toContain("+$250.00");
  });

  it("change orders that do not add up to the contract print unknown, never a guess", () => {
    for (const language of LANGS) {
      const word = language === "en" ? "unknown" : "desconocido";
      for (const facts of [{ ...FULL, originalPriceCents: 800_000n }, { ...FULL, originalPriceCents: null }]) {
        const p = paper("invoice", language, facts);
        expect(p.printedText).toContain(`| ${word} |`);
        expect(p.printedText).not.toContain("$9,000.00");
        expect(p.printedText).not.toContain("+$250.00");
        expect(p.printedText).not.toContain("$8,000.00");
      }
    }
  });

  it("the credit memo reads its balances from the figures passed in, else unknown", () => {
    expect(paper("credit_memo", "en", FULL).printedText).toContain("$8,325.00");
    const bare = paper("credit_memo", "en").printedText;
    expect(bare).toContain("Balance before this credit | unknown");
    expect(bare).toContain("Balance after this credit | unknown");
  });

  it("a Spanish paper prints Spanish words and dates, and the Spanish pending mark", () => {
    const p = paper("invoice", "es", FULL);
    expect(p.printedText).toContain("1 de junio de 2027");
    expect(p.printedText).toContain("(pendiente de abogado)");
    expect(p.printedText).not.toContain("June");
  });

  it("an unknown cancellation clock still prints the right-to-cancel sentence; a known false drops it", () => {
    expect(paper("invoice", "en", { ...FULL, withinCancellationWindow: null }).printedText).toContain("does not end your right to cancel");
    expect(paper("invoice", "en", { ...FULL, withinCancellationWindow: true }).printedText).toContain("does not end your right to cancel");
    expect(paper("invoice", "en", FULL).printedText).not.toContain("does not end your right to cancel");
  });

  it("a document of another kind is refused", () => {
    expect(() => paymentPaper({ kind: "receipt", language: "en", document: invoice(), hash })).toThrow(TypeError);
  });

  it("table rows and bullets lay out as lines, with no table markup", () => {
    const text = paper("invoice", "en", FULL).lines.map((l) => l.text);
    expect(text).toContain("Amount due now: $2,775.00");
    expect(text.some((t) => t.startsWith("- Invoice number: not assigned"))).toBe(true);
    expect(text.some((t) => t.includes("|"))).toBe(false);
    expect(paper("invoice", "en", FULL).lines.find((l) => l.text === "Amount due now: $2,775.00")?.bold).toBe(true);
  });
});

describe("A34b payment paper: the free-text last resort prints nothing internal", () => {
  const TAINT = "Simulated MNY-7 text";
  // Mirrors withoutFreeText in server/payment-documents.ts (not exported): every free-text field becomes the not-set wording.
  function blank<T extends PaymentDocument | PaymentPaperFacts>(value: T, notSet: string): T {
    const out: Record<string, unknown> = { ...value };
    for (const k of ["customer", "property", "dueUpon", "reason"]) if (typeof out[k] === "string") out[k] = notSet;
    if (typeof out.tender === "string") out.tender = notSet;
    if (out.contractor !== undefined && out.contractor !== null) {
      out.contractor = Object.fromEntries(Object.entries(out.contractor).map(([k, v]) => [k, typeof v === "string" ? notSet : v]));
    }
    for (const k of ["companyName", "companyPhone", "companyEmail", "payerName", "propertyAddress"]) if (k in out) out[k] = null;
    return out as T;
  }
  const dirty = (): Record<PaymentPaperKind, PaymentDocument> => {
    const t = e(TAINT);
    const s = { legalName: t, address: t, cityLicense: t, exciseLicense: t };
    return {
      invoice: buildInvoice({ s49: s, customer: t, property: t, issuedDay: "2027-06-01", installment: "progress", dueUpon: t, contract: 925_000n, paidToDate: 92_500n, dueNow: 277_500n, lienWaiver: "progress" }),
      receipt: buildReceipt({ s49: s, customer: t, property: t, payment: { amount: 92_500n, receivedOn: "2027-06-02", tender: t, installment: "deposit" }, paidToDate: 92_500n, remaining: 832_500n }),
      credit_memo: buildCreditMemo({ s49: s, customer: t, issuedDay: "2027-06-03", invoiceRef: { issuedOn: "2027-06-01", installment: "progress" }, amount: 10_000n, reason: t }),
    };
  };
  const dirtyFacts: PaymentPaperFacts = { ...FULL, companyName: TAINT, companyPhone: TAINT, companyEmail: TAINT, payerName: TAINT, propertyAddress: TAINT };
  for (const kind of KINDS) {
    for (const language of LANGS) {
      it(`${kind} ${language}: with every free-text field not set, nothing says "simulated" or names a constant ID`, () => {
        const notSet = language === "es" ? "no definido" : "not set";
        const doc = dirty()[kind];
        const raw = paymentPaper({ kind, language, document: doc, facts: dirtyFacts, hash });
        expect(raw.printedText).toMatch(/simulated/i); // the blanking below is what removes it
        const p = paymentPaper({ kind, language, document: blank(doc, notSet), facts: blank(dirtyFacts, notSet), hash });
        expect(p.printedText).not.toMatch(/simulated/i);
        expect(p.printedText).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/);
        expect(p.printedText).toContain(notSet);
        expect(fingerprintMatches(p.printedText, p.fingerprint, hash)).toBe(true);
      });
    }
  }
});
