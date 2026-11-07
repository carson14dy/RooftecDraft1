import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { VERSION_COST_KEYS } from "../../../server/draft-quote";
import {
  type ContractInput,
  type ExecutionInput,
  PENDING_COUNSEL,
  RULES_PACK,
  type S49Block,
  agreementFooter,
  agreementLines,
  agreementUnprintable,
  canonicalJson,
  contractDocument,
  contractFromCanonical,
  contractToCanonical,
  customerDocument,
  documentFromCanonical,
  documentLines,
  documentToCanonical,
  dollars,
  entered,
  executionRecord,
  executionRecordFromCanonical,
  executionRecordToCanonical,
  ftcWindow,
  inferred,
  known,
  noticeDocument,
  noticeFromCanonical,
  noticeToCanonical,
  quoteFromSnapshot,
  settingsFromConstants,
  unknown,
} from "../src/server";
import { AT } from "./fixture-input";
import { MAIN, ZEROS, choices, freeze, typed } from "./quote-input";

// The agreement's documents (T13; S24, S49, C12, C13, R8, C.2, invariants 2 and 3). Every value is synthetic.

const AGREEMENT = "3f2a9c1b-0000-4000-8000-000000000013";
const QUOTE_SHA = "5be0c4a1f2d3".padEnd(64, "0");
const CONTRACT_SHA = "a".repeat(64);
const NOTICE_SHA = "b".repeat(64);

const real = settingsFromConstants();
const result = quoteFromSnapshot(
  freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Gutters")] })),
);
/** The stored quote document, as the server decodes it: never rebuilt from today's code. */
const quote = documentFromCanonical(
  documentToCanonical(
    customerDocument(result.customer, {
      companyName: entered("Synthetic Roofing Co", "company record", AT),
      propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", AT),
      preparedFor: entered("Pat Example", "primary contact", AT),
      versionNumber: 1,
      reference: "00000000-0000-4000-8000-000000000001",
      dated: "2026-11-07",
      validUntil: null,
    }),
  ),
);

const UNSET: S49Block = { legalName: null, address: null, cityLicense: null, exciseLicense: null };
const SET: S49Block = {
  legalName: entered("Synthetic Roofing LLC", "company record", AT),
  address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
  cityLicense: null,
  exciseLicense: null,
};

const contractInput = (more: Partial<ContractInput> = {}): ContractInput => ({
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

const textOf = (lines: readonly { text: string }[]) => lines.map((l) => l.text).join("\n");
const ftc = ftcWindow("2027-05-28", RULES_PACK);
if (!ftc.known) throw new Error(ftc.reason);
const executionInput = (more: Partial<ExecutionInput> = {}): ExecutionInput => ({
  contractor: SET,
  agreementId: AGREEMENT,
  versionNumber: 1n,
  quoteSha256: QUOTE_SHA,
  contractSha256: CONTRACT_SHA,
  noticeSha256: NOTICE_SHA,
  paperOfRecord: "rooftec_pdf",
  signers: [
    {
      name: entered("Pat Example", "project contact", AT),
      relationship: "owner",
      method: "pdf_returned",
      mode: "manual",
      signedAt: { day: "2027-05-27", hhmm: "18:40", zone: "CDT" },
      acknowledgedAt: { day: "2027-05-27", hhmm: "18:41", zone: "CDT" },
      returnedFileSha256: "d".repeat(64),
      eRecordsConsentAt: { day: "2027-05-26", hhmm: "09:15", zone: "CDT" },
    },
  ],
  oralNotice: { by: entered("Carson Example", "member", AT), at: { day: "2027-05-27", hhmm: "18:30", zone: "CDT" } },
  countersigner: entered("Carson Example", "member", AT),
  executedAt: { day: "2027-05-28", hhmm: "17:00", zone: "CDT" },
  clocks: { sdEndsAt: { day: "2027-05-31", hhmm: "17:00", zone: "CDT" }, ftc: known(ftc.value), holdRelease: unknown("mail grace is not set (CLK-6)") },
  rulesPack: RULES_PACK,
  ...more,
});

describe("the contract", () => {
  const doc = contractDocument(contractInput());
  const lines = agreementLines(doc);
  const text = textOf(lines);

  it("prints the S49 block, the bound quote version and hash, the rules pack, the parties and the C12 check", () => {
    expect(text).toContain("Synthetic Roofing LLC");
    expect(text).toContain("Address: 200 Example St, Sioux Falls, SD 57104");
    expect(text).toContain("City license no.: not set");
    expect(text).toContain("SD excise license no.: not set");
    expect(text).toContain(`For quote version 1; quote document SHA-256 ${QUOTE_SHA}`);
    expect(text).toContain("Rules pack v0.1 - pending counsel");
    expect(text).toContain("Signer: Sam Tenant (tenant (not an owner))");
    expect(text).toContain("Ownership check: county record on November 2, 2026");
  });

  it("takes scope, work not included and the price from the stored quote document", () => {
    expect(text).toContain("House, A main: asphalt shingles, 25.00 squares, pitch 6.00/12");
    expect(text).toContain("Contract price: $9,250.00");
    expect(text).toContain("Gutters");
  });

  it("ends every term with 'pending counsel', from the one constant", () => {
    expect(PENDING_COUNSEL).toBe("pending counsel");
    expect(doc.terms.length).toBeGreaterThanOrEqual(12);
    for (const t of doc.terms) expect(t.endsWith(` - ${PENDING_COUNSEL}`), t).toBe(true);
  });

  it("prints unset values as not set with their constant ID, never 0 or $0.00 (CLK-10, CLK-11, PRC-10, MNY-7)", () => {
    expect(doc.terms[0]).toBe("Price valid until: not yet set (CLK-10) - pending counsel");
    expect(doc.terms.join("\n")).toContain("not yet set (CLK-11)");
    expect(doc.terms.join("\n")).toContain("not yet set (PRC-10)");
    expect(doc.terms.join("\n")).toContain("not set (MNY-7)");
    expect(text).not.toMatch(/\$0\.00|\b0 (days|hours)\b/);
    expect(contractDocument(contractInput({ validUntil: "2026-12-07" })).terms[0]).toBe("Price valid until: December 7, 2026 - pending counsel");
  });

  // Review F32: the payment term restates MNY-6 (Recorded) and MNY-7 (Unset) in words. This holds the wording to the
  // constants page, so a change there fails here until the contract follows it.
  it("words the payment schedule as the constants page records MNY-6 and MNY-7", () => {
    const page = readFileSync(new URL("../../../docs/spec/constants.md", import.meta.url), "utf8");
    const row = (id: string) => (page.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "").split("|").map((c) => c.trim());
    expect([row("MNY-6")[3], row("MNY-6")[4]]).toEqual(["Three: deposit, progress, final", "Recorded"]);
    expect(row("MNY-7")[4]).toBe("Unset");
    expect(doc.terms.filter((t) => t.startsWith("Payment schedule:"))).toEqual([
      `Payment schedule: three installments (deposit, progress, final); amounts and due days not set (MNY-7) - ${PENDING_COUNSEL}`,
    ]);
  });

  it("words the cancellation rights only from the rules pack: both SD triggers and the FTC third business day", () => {
    expect(text).toContain("within 72 hours after the agreement is executed, and separately within 72 hours after an insurer denies the claim");
    expect(text).toContain("until midnight ending the 3rd business day after the transaction; Saturdays count, Sundays and federal holidays do not");
    expect(text).toContain("Refund after a cancellation: within 10 business days - pending counsel");
    expect(text).toContain("Mailbox rule: wording not yet written - pending counsel");
    expect(text).toContain("Storm-damage scope: wording not yet written - pending counsel");
    expect(text).toContain("Times are Central time (America/Chicago) - pending counsel");
  });

  it("has a signature block for each signer with the two-copy acknowledgment, a countersignature line and the footnote", () => {
    expect(lines.filter((l) => l.text.startsWith("I received two copies of the Notice of Cancellation"))).toHaveLength(2);
    expect(text).toContain("For the contractor (Synthetic Roofing LLC), countersignature:");
    expect(text).toContain("Lines marked pending counsel are not reviewed by counsel and are not final terms.");
  });

  it("carries the footer every page prints: agreement, quote version and the short quote hash", () => {
    expect(doc.footer).toBe("Agreement 3f2a9c1b - quote v1 - 5be0c4a1f2d3");
    expect(agreementFooter({ agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: QUOTE_SHA })).toBe(doc.footer);
    expect(() => agreementFooter({ agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: "XYZ" })).toThrow(RangeError);
  });

  it("prints 'not set' for every unset S49 value", () => {
    const bare = textOf(agreementLines(contractDocument(contractInput({ contractor: UNSET }))));
    expect(bare).toContain("Contractor: legal name not set");
    expect(bare).toContain("Address: not set");
    expect(bare).toContain("City license no.: not set");
    expect(textOf(agreementLines(contractDocument(contractInput({ ownerCheck: null }))))).toContain("Ownership check: not recorded");
  });

  it("refuses a quote document of another version, no signers, or a malformed hash", () => {
    expect(() => contractDocument(contractInput({ versionNumber: 2n }))).toThrow(/version 1, not 2/);
    expect(() => contractDocument(contractInput({ signers: [] }))).toThrow(/at least one signer/);
    expect(() => contractDocument(contractInput({ quoteSha256: "abc" }))).toThrow(RangeError);
  });

  it("R8: an inferred value cannot go in, by type and at run time", () => {
    const lidar = inferred("Lidar Roofing", "synthetic inference", AT);
    // @ts-expect-error An inferred value cannot reach a contract (invariant 3, R8).
    const bad: S49Block = { ...SET, legalName: lidar };
    expect(() => contractDocument(contractInput({ contractor: bad }))).toThrow(/R8/);
    const name = inferred("Guessed Owner", "synthetic inference", AT);
    // @ts-expect-error A signer's name is entered, never inferred (R8).
    expect(() => contractDocument(contractInput({ signers: [{ name, relationship: "owner" }] }))).toThrow(/R8/);
  });

  it("C.2: no internal figure, cost key or rate appears", () => {
    const canonical = contractToCanonical(doc);
    for (const key of VERSION_COST_KEYS) expect(canonical.includes(`"${key}"`), key).toBe(false);
    for (const rate of ["100.00", "120.00", "370.00", "420.00"]) expect(text).not.toContain(rate);
  });

  it("round-trips strictly through its canonical text", () => {
    const canonical = contractToCanonical(doc);
    expect(contractFromCanonical(canonical)).toEqual(doc);
    expect(() => contractFromCanonical(canonical.replace('"footer":', '"extra":1,"footer":'))).toThrow(/unexpected key/);
    expect(() => contractFromCanonical(canonical.replace(QUOTE_SHA, "0".repeat(63)))).toThrow(/SHA-256/);
    expect(() => contractFromCanonical(canonical.replace("rooftec.contract/1", "rooftec.contract/2"))).toThrow(/not one of/);
    expect(() => contractFromCanonical(` ${canonical}`)).toThrow(/canonical form/);
    expect(() => noticeFromCanonical(canonical)).toThrow();
  });

  it("prints every generated line in WinAnsi, and finds typed text the PDF cannot print", () => {
    expect(agreementUnprintable(doc)).toEqual([]);
    const odd = contractDocument(contractInput({ signers: [{ name: entered("Pat → Example", "x", AT), relationship: "owner" }] }));
    expect(agreementUnprintable(odd)).toEqual(["parties.signers[0].name"]);
  });
});

// Review F7: with extras, the quote prints the roof price before them; the contract printed only the extras and the
// total, so its amounts did not add up to the contract price. It also dropped the quote's tax term.
describe("a quote with extras: the contract's amounts add up to its price (review F7)", () => {
  const extras = [
    { description: typed("Gutter guards"), amount: typed(dollars("500.00")) },
    { description: typed("Skylight reflash"), amount: typed(dollars("275.50")) },
  ];
  const priced = quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { extras })));
  const stored = documentFromCanonical(
    documentToCanonical(
      customerDocument(priced.customer, {
        companyName: entered("Synthetic Roofing Co", "company record", AT),
        propertyText: null,
        preparedFor: null,
        versionNumber: 1,
        reference: "00000000-0000-4000-8000-000000000001",
        dated: "2026-11-07",
        validUntil: null,
      }),
    ),
  );
  const doc = contractDocument(contractInput({ quote: stored }));
  const lines = agreementLines(doc).map((l) => l.text);

  it("prints the quote's roof price before the extras, then the contract price as their total", () => {
    const quoteLines = documentLines(stored).map((l) => l.text);
    expect(quoteLines).toContain("Roof replacement: $9,250.00");
    const at = lines.indexOf("Roof replacement: $9,250.00");
    expect(at, lines.join("\n")).toBeGreaterThan(-1);
    expect(lines.slice(at, at + 4)).toEqual(["Roof replacement: $9,250.00", "Gutter guards: $500.00", "Skylight reflash: $275.50", "Contract price (total): $10,025.50"]);
  });

  it("stores the roof price in the contract, and none when the quote has no extras", () => {
    expect(doc.scope.roof).toBe("$9,250.00");
    expect(contractFromCanonical(contractToCanonical(doc))).toEqual(doc);
    const plain = contractDocument(contractInput());
    expect(plain.scope.roof).toBeNull();
    const plainLines = agreementLines(plain).map((l) => l.text);
    expect(plainLines).toContain("Contract price: $9,250.00");
    expect(plainLines.some((l) => l.startsWith("Roof replacement:"))).toBe(false);
  });

  it("prints an unknown roof price as not set, never $0.00", () => {
    const raw = JSON.parse(documentToCanonical(stored)) as { price: { roof: unknown; total: unknown } };
    raw.price.roof = null;
    raw.price.total = null;
    const unknownPrice = contractDocument(contractInput({ quote: documentFromCanonical(canonicalJson(raw)) }));
    expect(unknownPrice.scope.roof).toBe("not set");
    const t = agreementLines(unknownPrice).map((l) => l.text);
    expect(t).toContain("Roof replacement: not set");
    expect(t).toContain("Contract price (total): not set");
    expect(t.join("\n")).not.toContain("$0.00");
  });

  it("carries the quote's tax term into the contract terms, pending counsel", () => {
    const tax = stored.terms.find((t) => t.startsWith("Taxes"));
    expect(tax).toBe("Taxes and the contractor's excise: pending CPA review");
    expect(doc.terms).toContain(`${tax} - ${PENDING_COUNSEL}`);
  });
});

describe("the notice of cancellation", () => {
  const doc = noticeDocument({ contractor: SET, agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: QUOTE_SHA, rulesPack: RULES_PACK });
  const lines = agreementLines(doc);

  it("prints two identical copies, the second on a new page, labelled keep and send", () => {
    const breaks = lines.flatMap((l, i) => (l.pageBreak ? [i] : []));
    expect(breaks).toHaveLength(1);
    const at = breaks[0] ?? 0;
    expect(lines[0]?.text).toBe("NOTICE OF CANCELLATION - copy 1 of 2 (keep)");
    expect(lines[at]?.text).toBe("NOTICE OF CANCELLATION - copy 2 of 2 (to cancel, sign and send)");
    expect(lines.slice(1, at).map((l) => l.text)).toEqual(lines.slice(at + 1).map((l) => l.text));
  });

  it("gives the contractor's name and address to send to, and the blanks the buyer fills in", () => {
    const text = textOf(lines);
    expect(text).toContain("Send to: Synthetic Roofing LLC, 200 Example St, Sioux Falls, SD 57104");
    expect(text).toContain("Transaction date: ____");
    expect(text).toContain("Cancel by: ____");
    expect(text).toContain("I HEREBY CANCEL THIS TRANSACTION.");
    expect(text).toContain("(Buyer's signature)");
  });

  it("ends every clause with 'pending counsel', and prints the statutory statement in bold of at least 10 pt", () => {
    for (const c of doc.clauses) expect(c.endsWith(` - ${PENDING_COUNSEL}`), c).toBe(true);
    const statutory = lines.filter((l) => l.text.startsWith("Statutory statement (SDCL 37-24-51; 16 CFR 429.1)"));
    expect(statutory).toHaveLength(2);
    for (const l of statutory) {
      expect(l.bold).toBe(true);
      expect(l.size ?? 0).toBeGreaterThanOrEqual(10);
      expect(l.text.endsWith("wording not yet written - pending counsel")).toBe(true);
    }
  });

  it("prints 'not set' when the S49 values are unset, and round-trips strictly", () => {
    const bare = noticeDocument({ contractor: UNSET, agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: QUOTE_SHA, rulesPack: RULES_PACK });
    expect(textOf(agreementLines(bare))).toContain("Send to: not set, not set");
    expect(noticeFromCanonical(noticeToCanonical(doc))).toEqual(doc);
    expect(() => noticeFromCanonical(noticeToCanonical(doc).replace('"statutory":', '"x":1,"statutory":'))).toThrow(/unexpected key/);
  });
});

// Review F33: every line of the three documents either ends in " - pending counsel" or is on this list of lines that
// hold no legal wording (identity, references, headings, blanks, scope and recorded facts). A label removed from a
// legal line, or a new legal line without one, fails here.
describe("pending counsel on every legal line of the three documents (review F33)", () => {
  const FOOTNOTE = "Lines marked pending counsel are not reviewed by counsel and are not final terms.";
  const NOT_LEGAL: readonly RegExp[] = [
    // The S49 block and the references.
    /^Synthetic Roofing LLC$/,
    /^Address: 200 Example St, Sioux Falls, SD 57104$/,
    /^City license no\.: not set$/,
    /^SD excise license no\.: not set$/,
    /^City license no\.: not set; SD excise license no\.: not set$/,
    /^Send to: Synthetic Roofing LLC, 200 Example St, Sioux Falls, SD 57104$/,
    /^Agreement 3f2a9c1b-0000-4000-8000-000000000013(, for quote version 1)?$/,
    /^For quote version 1; quote document SHA-256 [0-9a-f]{64}$/,
    /^(Quote document|Contract|Notice|Returned file) SHA-256: [0-9a-f]{64}$/,
    /^Paper of record: Rooftec's PDF$/,
    // Titles and headings.
    /^(Roof replacement agreement|Execution record)$/,
    /^NOTICE OF CANCELLATION - copy (1 of 2 \(keep\)|2 of 2 \(to cancel, sign and send\))$/,
    /^(Parties|Scope of work|Work not included|Terms|Signatures|Signers|Notice and execution|Cancellation windows and order hold)$/,
    // Parties and scope, from entered values and the stored quote document.
    /^Property: 100 Example Ave, Sioux Falls, SD 57104$/,
    /^(Signer: )?(Pat Example \(owner\)|Sam Tenant \(tenant \(not an owner\)\))$/,
    /^Ownership check: county record on November 2, 2026$/,
    /^House, A main: asphalt shingles, 25\.00 squares, pitch 6\.00\/12$/,
    /^Gutters$/,
    /^Contract price: \$9,250\.00$/,
    // Blanks the buyer and the contractor fill in.
    /^Signature: _+ {3}date and time: _+$/,
    /^For the contractor \(Synthetic Roofing LLC\), countersignature: _+ {3}date and time: _+$/,
    /^(Transaction date|Cancel by): _+$/,
    /^\(date\) _+ {3}\(Buyer's signature\) _+$/,
    // Recorded facts on the execution record.
    /^Signed: [^;]+; signed PDF returned \(manual\)$/,
    /^(Notice acknowledged|E-records consent|Executed): [A-Z][a-z]+day, [A-Z][a-z]+ \d+, \d{4}, \d+:\d{2} [ap]\.m\. C[DS]T$/,
    /^Oral notice of the right to cancel: given by Carson Example on [^-]+$/,
    /^Countersigned and executed by: Carson Example$/,
    // The explanation of the label itself.
    new RegExp(`^${FOOTNOTE.replace(/\./g, "\\.")}$`),
  ];
  const documents = {
    contract: agreementLines(contractDocument(contractInput())),
    notice: agreementLines(noticeDocument({ contractor: SET, agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: QUOTE_SHA, rulesPack: RULES_PACK })),
    record: agreementLines(executionRecord(executionInput())),
  };

  for (const [name, lines] of Object.entries(documents)) {
    it(`${name}: each line is labelled pending counsel or holds no legal wording`, () => {
      const unlabelled = lines.map((l) => l.text).filter((t) => !t.endsWith(` - ${PENDING_COUNSEL}`) && !NOT_LEGAL.some((r) => r.test(t)));
      expect(unlabelled).toEqual([]);
    });
  }

  it("labels the notice's cancellation sentence and the contract's two-copy acknowledgment", () => {
    const cancel = documents.notice.filter((l) => l.text.startsWith("I HEREBY CANCEL THIS TRANSACTION."));
    expect(cancel.map((l) => l.text)).toEqual(Array(2).fill(`I HEREBY CANCEL THIS TRANSACTION. - ${PENDING_COUNSEL}`));
    const ack = documents.contract.filter((l) => l.text.startsWith("I received two copies of the Notice of Cancellation"));
    expect(ack).toHaveLength(2);
    for (const l of ack) expect(l.text.endsWith(` - ${PENDING_COUNSEL}`), l.text).toBe(true);
  });

  it("explains the label on each notice copy, as the contract and the execution record do", () => {
    expect(documents.notice.filter((l) => l.text === FOOTNOTE)).toHaveLength(2);
    expect(documents.contract.filter((l) => l.text === FOOTNOTE)).toHaveLength(1);
    expect(documents.record.filter((l) => l.text === FOOTNOTE)).toHaveLength(1);
  });
});

describe("the execution record", () => {
  const doc = executionRecord(executionInput());
  const text = textOf(agreementLines(doc));

  it("binds the three hashes and records each signer, the oral notice, the countersigner and executed_at in Central time", () => {
    for (const sha of [QUOTE_SHA, CONTRACT_SHA, NOTICE_SHA]) expect(text).toContain(sha);
    expect(text).toContain("Paper of record: Rooftec's PDF");
    expect(text).toContain("Signed: Thursday, May 27, 2027, 6:40 p.m. CDT; signed PDF returned (manual)");
    expect(text).toContain("Notice acknowledged: Thursday, May 27, 2027, 6:41 p.m. CDT");
    expect(text).toContain("E-records consent: Wednesday, May 26, 2027, 9:15 a.m. CDT");
    expect(text).toContain("Oral notice of the right to cancel: given by Carson Example on Thursday, May 27, 2027, 6:30 p.m. CDT");
    expect(text).toContain("Executed: Friday, May 28, 2027, 5:00 p.m. CDT");
  });

  it("prints the S31-V1 clocks, each pending counsel, and the hold as unknown while CLK-6 is unset", () => {
    expect(text).toContain("South Dakota window from execution ends Monday, May 31, 2027, 5:00 p.m. CDT - pending counsel");
    expect(text).toContain("Sat May 29 day 1; Sun May 30 skipped (Sunday); Mon May 31 skipped (federal holiday); Tue Jun 1 day 2; Wed Jun 2 day 3 - pending counsel");
    expect(text).toContain("Federal window ends at midnight ending Wednesday, June 2, 2027 - pending counsel");
    expect(text).toContain("Order hold release: unknown - mail grace is not set (CLK-6) - pending counsel");
    for (const c of doc.clocks) expect(c.endsWith(` - ${PENDING_COUNSEL}`), c).toBe(true);
  });

  it("never prints GMT, UTC or Z times", () => {
    expect(text).not.toMatch(/\bGMT\b|\bUTC\b|\d{2}:\d{2}(:\d{2})?Z\b/);
  });

  it("prints an unknown FTC window with its reason, and a paper signer without e-records consent", () => {
    const gap = executionRecord(
      executionInput({
        clocks: { sdEndsAt: { day: "2029-01-01", hhmm: "17:00", zone: "CST" }, ftc: unknown("2029-01-01 is outside the holiday table (CLK-5)"), holdRelease: unknown("a cancellation window is unknown (CLK-5 holiday table)") },
        signers: [{ ...executionInput().signers[0]!, method: "paper_in_person", returnedFileSha256: null, eRecordsConsentAt: null, acknowledgedAt: null }],
        oralNotice: null,
      }),
    );
    const t = textOf(agreementLines(gap));
    expect(t).toContain("Federal window: unknown - 2029-01-01 is outside the holiday table (CLK-5) - pending counsel");
    expect(t).toContain("E-records consent: none (paper)");
    expect(t).toContain("Notice acknowledged: not recorded");
    expect(t).toContain("Oral notice of the right to cancel: not recorded");
  });

  it("refuses a simulated signature (invariant 10)", () => {
    expect(() => executionRecord(executionInput({ signers: [{ ...executionInput().signers[0]!, mode: "simulated" }] }))).toThrow(/invariant 10/);
  });

  it("round-trips strictly, and keeps the mode manual or live in its decoder", () => {
    const canonical = executionRecordToCanonical(doc);
    expect(executionRecordFromCanonical(canonical)).toEqual(doc);
    expect(() => executionRecordFromCanonical(canonical.replace('"mode":"manual"', '"mode":"simulated"'))).toThrow(/not one of/);
    for (const key of VERSION_COST_KEYS) expect(canonical.includes(`"${key}"`), key).toBe(false);
  });
});
