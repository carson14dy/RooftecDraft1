import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  type ContractInput,
  type ContractPaperInput,
  DOCUMENT_TEMPLATES,
  RULES_PACK,
  type S49Block,
  agreementLines,
  contractDocument,
  contractFromCanonical,
  contractPaper,
  contractPaperToCanonical,
  contractToCanonical,
  customerDocument,
  documentFromCanonical,
  documentToCanonical,
  dollars,
  entered,
  fingerprintMatches,
  noticesRequired,
  parseAgreementAnswer,
  answerText,
  answerOfColumn,
  columnOfAnswer,
  parseTemplate,
  quoteFromSnapshot,
  settingsFromConstants,
  templateReferences,
  extrasTotal,
  known,
  unknown,
} from "../src/server";
import { AT } from "./fixture-input";
import { MAIN, ZEROS, choices, freeze, typed } from "./quote-input";

// A33b2: the contract printed from the agreement template. Every value is synthetic.

const AGREEMENT = "3f2a9c1b-0000-4000-8000-000000000013";
const QUOTE_SHA = "5be0c4a1f2d3".padEnd(64, "0");
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const real = settingsFromConstants();

function quoteWith(more: Parameters<typeof choices>[1] = {}, property: string | null = "100 Example Ave, Sioux Falls, SD 57104") {
  const result = quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, more)));
  return documentFromCanonical(
    documentToCanonical(
      customerDocument(result.customer, {
        companyName: entered("Synthetic Roofing Co", "company record", AT),
        propertyText: property === null ? null : entered(property, "property record", AT),
        preparedFor: null,
        versionNumber: 1,
        reference: "00000000-0000-4000-8000-000000000001",
        dated: "2026-11-07",
        validUntil: null,
      }),
    ),
  );
}
const SET: S49Block = {
  legalName: entered("Synthetic Roofing LLC", "company record", AT),
  address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
  cityLicense: entered("CL-1234", "company record", AT),
  exciseLicense: null,
};
const contractIn = (quote = quoteWith(), more: Partial<ContractInput> = {}): ContractInput => ({
  quote,
  versionNumber: 1n,
  quoteSha256: QUOTE_SHA,
  agreementId: AGREEMENT,
  rulesPack: RULES_PACK,
  contractor: SET,
  signers: [
    { name: entered("Pat Example", "project contact", AT), relationship: "owner" },
    { name: entered("Sam Tenant", "project contact", AT), relationship: "tenant" },
  ],
  ownerCheck: { source: "county_record", on: "2026-11-02" },
  propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", AT),
  validUntil: null,
  ...more,
});
function paperIn(quote = quoteWith(), more: Partial<ContractPaperInput> = {}, cMore: Partial<ContractInput> = {}): ContractPaperInput {
  const ci = contractIn(quote, cMore);
  return {
    contract: contractDocument(ci),
    quote,
    rulesPack: RULES_PACK,
    ownerCheck: ci.ownerCheck,
    validUntil: ci.validUntil,
    companyDisplayName: "Synthetic Roofing",
    companyPhone: "605-555-0100",
    companyEmail: "office@example.test",
    signerName: "Pat Owner",
    signerTitle: "Member",
    jobNumber: 42,
    warrantyYears: 5,
    stormNoticeRequired: noticesRequired({ storm: null, insurance: null }).kinds.includes("storm_notice"),
    hash,
    ...more,
  };
}
const EXTRAS = [
  { description: typed("Gutter guards"), amount: typed(dollars("500.00")) },
  { description: typed("Skylight reflash"), amount: typed(dollars("1275.50")) },
];

describe("the data builder, by class", () => {
  const p = contractPaper(paperIn());
  it("class (a): the typed contract and quote values print", () => {
    for (const v of ["Synthetic Roofing LLC", "200 Example St, Sioux Falls, SD 57104", "CL-1234", AGREEMENT, QUOTE_SHA, "100 Example Ave", "Pat Example (owner)", "Sam Tenant (tenant (not an owner))", "county record on November 2, 2026", "A main: asphalt shingles"]) {
      expect(p.text, v).toContain(v);
    }
    expect(p.text).toContain("Made from quote version 1, approved on November 7, 2026.");
    expect(p.text).toContain("Total contract price: $9,250.00");
  });
  it("class (b): the values the server passes print: the LLC party, signer, phone, email, job number, warranty", () => {
    expect(p.text).toContain("Phone 605-555-0100 · Email office@example.test");
    expect(p.text).toContain("Job number: 42");
    expect(p.text).toContain("**For Synthetic Roofing LLC**");
    expect(p.text).toContain("Name and role: Pat Owner, Member");
    expect(p.text).toContain("Workmanship warranty: 5 years.");
    expect(contractPaper(paperIn(quoteWith(), { warrantyYears: 1 })).text).toContain("Workmanship warranty: 1 year.");
  });
  it("class (c): every unset value prints \"not set\", the storm and insurance answers \"unknown\"", () => {
    for (const line of [
      "Shingle product: not set",
      "Color: not set",
      "Items still to be chosen: not set.",
      "Estimated time on site once work starts: not set",
      "Estimated completion: not set",
      "The permit fee is not set.",
      "Contractor's excise tax: not set",
      "Material price changes: not set",
      "Removal and disposal of the old roofing: not set",
      "Manufacturer registration: not set",
      "Payment schedule: not set",
      "Hidden-condition unit prices: not set.",
      "Price valid until: not set.",
      "State excise license: not set",
      "Is this work to repair storm damage? unknown",
      "Is insurance paying for any of this work? unknown",
    ]) expect(p.text, line).toContain(line);
  });
  it("the transaction date and the cancel-by date are blanks to be filled", () => {
    expect(p.text).toContain("Date of this transaction: ____________________");
    expect(p.text).toContain("Cancel-by date printed on your door-to-door notice: ____________________");
  });
  it("a valid-until day prints as a long day", () => {
    expect(contractPaper(paperIn(quoteWith(), { validUntil: "2026-12-01" })).text).toContain("Price valid until: December 1, 2026.");
  });
  it("unset company values print \"not set\", never blank", () => {
    const q = contractPaper(paperIn(quoteWith(), { companyDisplayName: null, companyPhone: null, companyEmail: "", signerName: null, signerTitle: null, jobNumber: null, warrantyYears: null }));
    for (const line of ["Job number: not set", "Name and role: not set, not set", "Workmanship warranty: not set."]) expect(q.text, line).toContain(line);
    expect(q.text.split("\n")).toContain("Phone not set");
  });
  // A33b2 done gate: an unset company email drops the email part of the header, as the notice drops its email sentences.
  it("never prints \"Email not set\": a null or blank email leaves the header as the phone alone, inside the fingerprint", () => {
    for (const email of [null, "", "   "]) {
      const q = contractPaper(paperIn(quoteWith(), { companyEmail: email }));
      expect(q.text).not.toMatch(/email:? not set/i);
      expect(q.text).not.toContain("·  Email");
      expect(q.text.split("\n")).toContain("Phone 605-555-0100");
      expect(q.lines.map((l) => l.text)).toContain("Phone 605-555-0100");
      expect(fingerprintMatches(q.text, q.fingerprint, hash)).toBe(true);
    }
    expect(contractPaper(paperIn()).text).toContain("Phone 605-555-0100 · Email office@example.test");
  });
});

describe("guarded blocks stay out", () => {
  const p = contractPaper(paperIn());
  it("no material lines, hidden-condition prices, insurance addendum or selection sheet", () => {
    expect(p.text).not.toContain("We replace damaged roof deck at these unit prices");
    expect(p.text).not.toContain("insurance-funded job addendum");
    expect(p.text).not.toContain("selection sheet dated");
    expect(p.text).not.toContain("Limit without a change order");
    for (const flag of ["material_lines", "hidden_condition_prices_set", "insurance_funded", "selection_sheet", "payment_schedule_set"]) {
      const v = (p.data as Record<string, unknown>)[flag];
      expect(v === false || (Array.isArray(v) && v.length === 0), flag).toBe(true);
    }
  });
  it("every field the template reads is in the data (the renderer is strict, so this also runs the whole template)", () => {
    const names = new Set(templateReferences(parseTemplate(DOCUMENT_TEMPLATES.agreement)).map((r) => r.name));
    const have = new Set([...Object.keys(p.data), "document_fingerprint"]);
    const inLists = new Set(["name", "relationship", "section_name", "system", "squares", "pitch", "extra_name", "extra_amount", "item", "reason", "line_name", "line_detail", "unit_price", "unit", "installment_name", "installment_amount", "due_upon"]);
    expect([...names].filter((n) => !have.has(n) && !inLists.has(n))).toEqual([]);
  });
});

describe("extras", () => {
  const q = quoteWith({ extras: EXTRAS });
  it("with none, the paper says None and prints no extras total", () => {
    const p = contractPaper(paperIn());
    expect(p.text).toContain("**Extras.**\nNone.");
    expect(p.text).toContain("- Extras: None.");
  });
  it("sums the quote version's own extra amounts in cents", () => {
    expect(extrasTotal(q.extras)).toEqual(known(177_550n));
    const p = contractPaper(paperIn(q));
    expect(p.text).toContain("- Gutter guards: $500.00");
    expect(p.text).toContain("- Extras: $1,775.50");
    expect(p.text).toContain("- Roof replacement: $9,250.00");
    expect(p.text).toContain("Total contract price: $11,025.50");
  });
  // A33b2 done gate (money): the printed lines add up, in bigint cents: the roof line plus the extras total is the total contract price line.
  it("with two extras, the Roof replacement line plus the extras total is the Total contract price line", () => {
    const two = quoteWith({
      extras: [
        { description: typed("Gutter guards"), amount: typed(dollars("400.00")) },
        { description: typed("Skylight reflash"), amount: typed(dollars("250.00")) },
      ],
    });
    const p = contractPaper(paperIn(two));
    const cents = (label: RegExp): bigint => {
      const line = p.text.split("\n").find((l) => label.test(l));
      expect(line, String(label)).toBeDefined();
      const m = /\$(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})/.exec(line!);
      expect(m, line).not.toBeNull();
      return dollars(`${m![1]!.replace(/,/g, "")}.${m![2]!}`);
    };
    const roof = cents(/^- Roof replacement: /);
    const extras = cents(/^- Extras: /);
    const total = cents(/Total contract price: /);
    expect(extras).toBe(65_000n);
    expect(roof + extras).toBe(total);
    expect(p.text).toContain("- Gutter guards: $400.00");
    expect(p.text).toContain("- Skylight reflash: $250.00");
    // Without extras the template's own roof line is the total, so the two lines still agree.
    const none = contractPaper(paperIn());
    expect(none.text).toContain("- Roof replacement: $9,250.00");
    expect(none.text).toContain("Total contract price: $9,250.00");
  });
  it("is unknown when any amount is not an amount, or there are none", () => {
    expect(extrasTotal([{ value: "$5.00" }, { value: "not set" }]).known).toBe(false);
    expect(extrasTotal([]).known).toBe(false);
    expect(extrasTotal([{ value: "$5.00" }])).toEqual(known(500n));
    expect(extrasTotal([{ value: "$0.30" }, { value: "$0.20" }])).toEqual(known(50n));
  });
  it("prints \"not set\" for the total when an amount is unknown", () => {
    const bad = { ...q, extras: [...q.extras, { ...q.extras[0]!, value: "not set" }] } as typeof q;
    const p = contractPaper(paperIn(bad, {}, {}));
    expect(p.text).toContain("- Extras: not set");
    expect(unknown("x").known).toBe(false);
  });
});

describe("the storm notice flag agrees with the notice", () => {
  it("unknown answers require the storm notice, so the paper lists it", () => {
    const p = contractPaper(paperIn());
    expect(noticesRequired({ storm: null, insurance: null }).kinds).toContain("storm_notice");
    expect(p.text).toContain("and the attached notice of cancellation for storm damage roofing contracts");
    expect(p.text).toContain("You may cancel this contract within seventy-two hours");
  });
  it("two \"no\" answers leave the storm notice and its statement out", () => {
    const flag = noticesRequired({ storm: false, insurance: false }).kinds.includes("storm_notice");
    const p = contractPaper(paperIn(quoteWith(), { stormNoticeRequired: flag }));
    expect(p.text).not.toContain("storm damage roofing contracts");
    expect(p.text).not.toContain("seventy-two hours");
  });
});

describe("the fingerprint and the stored text", () => {
  const p = contractPaper(paperIn());
  it("is the hash of exactly the printed text, and holds on what is stored", () => {
    expect(fingerprintMatches(p.text, p.fingerprint, hash)).toBe(true);
    expect(fingerprintMatches(`${p.text} x`, p.fingerprint, hash)).toBe(false);
    expect(p.text).toContain(`Fingerprint ${p.fingerprint}`);
  });
  it("has no page numbers in the body (the PDF footer carries them)", () => {
    expect(p.text).not.toMatch(/Page \S+ of \S+/);
    expect(p.text.split("\n").at(-2)).toContain("Rules pack v");
  });
  it("prints no constant ID", () => {
    expect(p.text).not.toMatch(/\b(PRC|CLK|MNY|LAB|CST|MAT|CTR)-\d+\b/);
    expect(p.text).not.toMatch(/\b[A-Z]{3}-\d{1,2}\b/);
  });
  it("records the English agreement wording version", () => {
    expect(p.wording).toHaveLength(1);
    expect(p.wording[0]).toMatchObject({ kind: "agreement", language: "en" });
  });
  it("the lines are the text, line for line", () => {
    expect(p.lines.map((l) => l.text).join("\n")).toContain("Roofing Agreement");
    expect(p.lines[0]).toMatchObject({ bold: true });
  });
  it("the /2 canonical text decodes to the typed contract, so readers read .contractor either way", () => {
    const typed = paperIn().contract;
    const json = contractPaperToCanonical(typed, p);
    expect(json).toContain('"schema":"rooftec.contract/2"');
    expect(contractFromCanonical(json)).toEqual(typed);
    expect(contractFromCanonical(contractToCanonical(typed)).contractor).toEqual(typed.contractor);
    expect(() => contractFromCanonical(json.replace('"rooftec.contract/2"', '"rooftec.contract/9"'))).toThrow();
    expect(() => contractFromCanonical(`${json} `)).toThrow();
  });
});

// The parity test: today's contract (the line renderer) against the new paper. Every value today prints appears on the new paper, or is
// listed here as replaced by template wording, or by a "not set" line for an unset constant.
describe("parity with today's contract", () => {
  const q = quoteWith({ extras: EXTRAS, workNotIncluded: [typed("Gutters")] });
  const input = paperIn(q, { validUntil: "2026-12-01" }, { validUntil: "2026-12-01" });
  const today = contractDocument(contractIn(q, { validUntil: "2026-12-01" }));
  const text = contractPaper(input).text;
  const lines = agreementLines(today).map((l) => l.text);
  /** A line of today's paper, by its first words, and what the new paper has instead. */
  const REPLACED: [RegExp, string][] = [
    [/^Contractor: legal name/, "the identity block (the legal name prints)"],
    [/^Address: /, "the identity block (the address prints)"],
    [/^City license no\.: /, "City contractor license: ..."],
    [/^SD excise license no\.: /, "State excise license: ..."],
    [/^Roof replacement agreement$/, "Roofing Agreement"],
    [/^Agreement \S+$/, "Agreement number: ..."],
    [/^For quote version /, "Made from quote version ..."],
    [/^Rules pack v/, "footer: Rules pack v..."],
    [/^Parties$|^Scope of work$|^Work not included$|^Terms$|^Signatures$/, "numbered section headings"],
    [/^Property: /, "- Property: ..."],
    [/^Signer: /, "- Customer signer: ..."],
    [/^Ownership check: /, "- Ownership checked: <source> on <date>"],
    [/^Contract price \(total\): /, "Total contract price: ..."],
    [/^Price valid until: /, "Price valid until: <day or not set>"],
    [/^Material price changes: /, "Material price changes: not set (CLK-11 unset)"],
    [/^Hidden conditions /, "Hidden-condition unit prices: not set (PRC-10 unset)"],
    [/^Taxes and the contractor's excise: /, "Contractor's excise tax: not set (the taxes term unset)"],
    [/^Payment schedule: /, "Payment schedule: not set (MNY-7 unset)"],
    [/^Storm-damage scope: /, "section 15 template wording"],
    [/^South Dakota right to cancel: /, "section 16 template wording; the hours print on the notice"],
    [/^Federal right to cancel: /, "section 16 template wording; the days print on the notice"],
    [/^Mailbox rule: /, "section 16 template wording"],
    [/^Emergency-repair charge: /, "section 6 template wording (emergency work is a separate authorization)"],
    [/^Times are Central time /, "All dates and times in this agreement are Central time."],
    [/^I received two copies of the Notice of Cancellation/, "the signer's acknowledgment sentence"],
    [/^Signature: /, "Signature: ... Date and time: ..."],
    [/^Pat Example \(owner\)$|^Sam Tenant \(tenant/, "Customer: <name> (<relationship>)"],
    [/^For the contractor /, "**For <seller>** with Name and role"],
    [/^Lines marked pending counsel are not reviewed/, "Lines marked pending counsel have not been reviewed by a lawyer yet."],
  ];
  it("every line of today's contract is on the new paper or is listed as replaced", () => {
    const missing = lines.filter((l) => !text.includes(l) && !REPLACED.some(([re]) => re.test(l)));
    expect(missing).toEqual([]);
  });
  it("every value today prints appears on the new paper", () => {
    for (const v of [
      today.contractor.legalName,
      today.contractor.address,
      today.contractor.cityLicense,
      today.heading.agreementId,
      today.heading.versionNumber,
      today.heading.quoteSha256,
      today.parties.property,
      ...today.parties.signers.flatMap((s) => [s.name, s.relationship]),
      ...today.scope.sections,
      ...today.scope.extras,
      today.scope.roof!,
      today.scope.price,
      ...today.scope.workNotIncluded,
    ]) expect(text, v).toContain(v);
    expect(text).toContain("county record");
    expect(text).toContain("November 2, 2026");
    expect(text).toContain("Price valid until: December 1, 2026.");
  });
  it("each replaced line has its new wording on the paper", () => {
    for (const w of ["Material price changes: not set", "Hidden-condition unit prices: not set", "Contractor's excise tax: not set", "Payment schedule: not set", "right to cancel this agreement as explained in the attached notice", "All dates and times in this agreement are Central time."]) {
      expect(text, w).toContain(w);
    }
  });
  it("the contractor's countersignature prints the company's name", () => {
    expect(text).toContain("**For Synthetic Roofing LLC**");
  });
});

describe("round 1: carried-over terms and the work-not-included and ownership lines", () => {
  const today = contractDocument(contractIn());
  const refund = today.terms.find((t) => t.startsWith("Refund after a cancellation: "))!;
  const restock = today.terms.find((t) => t.startsWith("Restocking charge: "))!;
  it("the refund and restocking terms print word for word under Terms, before the signatures, inside the fingerprint", () => {
    const p = contractPaper(paperIn());
    expect(refund).toBe(`Refund after a cancellation: within ${RULES_PACK.refundBusinessDays} business days - pending counsel`);
    for (const t of [refund, restock]) {
      expect(p.text, t).toContain(t);
      expect(p.lines.map((l) => l.text), t).toContain(t);
    }
    expect(p.text.indexOf("## Terms")).toBeGreaterThan(0);
    expect(p.text.indexOf("## Terms")).toBeLessThan(p.text.indexOf(refund));
    expect(p.text.indexOf(restock)).toBeLessThan(p.text.indexOf("## 19. Signatures"));
    expect(fingerprintMatches(p.text, p.fingerprint, hash)).toBe(true);
    expect(fingerprintMatches(p.text.replace(restock, ""), p.fingerprint, hash)).toBe(false);
  });
  it("an item with no reason prints the item only, with a reason as item: reason", () => {
    const p = contractPaper(paperIn(quoteWith({ workNotIncluded: [typed("Gutters"), typed("Fascia: rot is not covered")] })));
    expect(p.text).toContain("\n- Gutters\n");
    expect(p.text).not.toMatch(/- Gutters:/);
    expect(p.text).toContain("- Fascia: rot is not covered");
    expect(p.data.work_not_included).toEqual([
      { item: "Gutters", reason: "" },
      { item: "Fascia", reason: "rot is not covered" },
    ]);
  });
  it("an empty list prints None listed. under the lead-in", () => {
    const p = contractPaper(paperIn());
    expect(p.text).toContain("The following is not part of this agreement:\nNone listed.\n");
    expect(contractPaper(paperIn(quoteWith({ workNotIncluded: [typed("Gutters")] }))).text).not.toContain("None listed.");
  });
  it("no ownership check on record prints \"not recorded\" once", () => {
    const p = contractPaper(paperIn(quoteWith(), { ownerCheck: null }, { ownerCheck: null }));
    expect(p.text).toContain("- Ownership checked: not recorded\n");
    expect(p.text).not.toContain("not recorded on");
  });
});

// A33c1: the storm and insurance answers the prepared agreement stores print on the contract; no answer prints "unknown", as before.
describe("A33c1: the storm and insurance answers", () => {
  const ANSWERS: Array<[boolean | null, boolean | null]> = [
    [true, true], [true, false], [true, null], [false, true], [false, false], [false, null], [null, true], [null, false], [null, null],
  ];
  const word = (a: boolean | null) => (a === true ? "yes" : a === false ? "no" : "unknown");
  it("the parser reads yes, no, unknown and absent, and refuses the rest", () => {
    expect(parseAgreementAnswer("yes")).toEqual({ ok: true, value: true });
    expect(parseAgreementAnswer("no")).toEqual({ ok: true, value: false });
    expect(parseAgreementAnswer("unknown")).toEqual({ ok: true, value: null });
    expect(parseAgreementAnswer(undefined)).toEqual({ ok: true, value: null });
    for (const bad of ["Yes", "true", "", true, 1, {}]) expect(parseAgreementAnswer(bad), String(bad)).toEqual({ ok: false });
    expect([true, false, null].map(answerText)).toEqual(["yes", "no", "unknown"]);
    expect([true, false, null].map(columnOfAnswer)).toEqual(["yes", "no", null]);
    expect(["yes", "no", null].map(answerOfColumn)).toEqual([true, false, null]);
  });
  it("the storm notice is needed unless both answers are no", () => {
    for (const [storm, insurance] of ANSWERS) {
      expect(noticesRequired({ storm, insurance }).kinds.includes("storm_notice"), `${storm} ${insurance}`).toBe(!(storm === false && insurance === false));
    }
  });
  it("each combination prints on the contract, in both languages", () => {
    for (const [storm, insurance] of ANSWERS) {
      const en = contractPaper(paperIn(quoteWith(), { stormAnswer: storm, insuranceAnswer: insurance, stormNoticeRequired: noticesRequired({ storm, insurance }).kinds.includes("storm_notice") })).text;
      expect(en).toContain(`Is this work to repair storm damage? ${word(storm)}\n`);
      expect(en).toContain(`Is insurance paying for any of this work? ${word(insurance)}\n`);
    }
    const es = (a: boolean | null) => (a === true ? "sí" : a === false ? "no" : "desconocido");
    const text = contractPaper(paperIn(quoteWith(), { language: "es", stormAnswer: true, insuranceAnswer: false })).text;
    expect(text).toContain(`¿Este trabajo es para reparar daños por tormenta? ${es(true)}`);
    expect(text).toContain(`¿El seguro paga alguna parte de este trabajo? ${es(false)}`);
  });
  it("no answer is the same paper as unknown, and insurance_funded stays false", () => {
    const none = contractPaper(paperIn());
    expect(contractPaper(paperIn(quoteWith(), { stormAnswer: null, insuranceAnswer: null })).text).toBe(none.text);
    expect(contractPaper(paperIn(quoteWith(), { stormAnswer: true, insuranceAnswer: true })).data).toMatchObject({ insurance_funded: false });
  });
});
