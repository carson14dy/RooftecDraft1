import { describe, expect, it } from "vitest";

import { MEMBER_ROLES } from "@rooftec/domain";

import { documentTitle, heldBack, type ListedKind, shortFingerprint } from "../../server/document-rows";
import { inspectionReportLines, NONE_RECORDED, NOT_SET, renderInspectionReportPdf } from "../../server/inspection-report";
import { pdfLines } from "../../server/pdf";
import { refusesCustomerPaper, type Actor } from "../../server/authorize";

// A32: the pure parts of the document list and the inspection report print. Synthetic values only.

const KINDS: ListedKind[] = ["quote", "change_order", "agreement", "cancellation_notice", "execution_record", "invoice", "receipt", "credit_memo", "certificate", "warranty", "work_order", "pick_list", "inspection_report", "job_file"];

describe("A32: titles and fingerprints", () => {
  it("every listed kind has a title, and a job file names its own kind", () => {
    for (const k of KINDS) expect(documentTitle(k, "other").length, k).toBeGreaterThan(3);
    expect(documentTitle("quote")).toBe("Roof Replacement Quote");
    expect(documentTitle("job_file", "inspection_document")).toBe("File: inspection document");
    expect(documentTitle("receipt")).toBe("Payment Receipt");
  });
  it("a fingerprint is the first and last four of the stored hash; none stays null", () => {
    expect(shortFingerprint("0123456789abcdef".repeat(4))).toBe("0123…cdef");
    expect(shortFingerprint(null)).toBeNull();
  });
});

describe("A32: the open item and the General contractor's paper rule", () => {
  it("the certificate, warranty and notice are held back for Sales, the Project manager and Crew, and for no one else", () => {
    for (const role of MEMBER_ROLES) {
      for (const k of ["certificate", "warranty", "cancellation_notice"] as const) expect(heldBack(role, k), `${role} ${k}`).toBe(["estimator", "project_manager", "crew"].includes(role));
      for (const k of KINDS.filter((x) => !["certificate", "warranty", "cancellation_notice"].includes(x))) expect(heldBack(role, k), `${role} ${k}`).toBe(false);
    }
  });
  it("only the General contractor is refused customer paper by the shared guard, and his stored grants lift it by group", () => {
    for (const role of MEMBER_ROLES) for (const group of ["amounts", "payment"] as const) expect(refusesCustomerPaper({ role } as Actor, group), `${role} ${group}`).toBe(role === "general_contractor");
    const gc = (added: Record<string, "read">) => ({ role: "general_contractor", stored: { added } }) as unknown as Actor;
    expect([refusesCustomerPaper(gc({ amounts: "read" }), "amounts"), refusesCustomerPaper(gc({ amounts: "read" }), "payment")]).toEqual([false, true]);
    expect([refusesCustomerPaper(gc({ payments: "read" }), "amounts"), refusesCustomerPaper(gc({ payments: "read" }), "payment")]).toEqual([true, false]);
    expect([refusesCustomerPaper(gc({ amounts: "read", payments: "read" }), "amounts"), refusesCustomerPaper(gc({ amounts: "read", payments: "read" }), "payment")]).toEqual([false, false]);
  });
});

describe("A32: the inspection report print", () => {
  const text = (i: Parameters<typeof renderInspectionReportPdf>[0]) => pdfLines(renderInspectionReportPdf(i)).map((l) => l.text).join("\n");
  it("prints entered values under fixed labels", () => {
    const t = text({
      jobNumber: "P-1045",
      permitNumber: "BP-77",
      authority: "Synthetic City",
      inspections: [{ name: "Final", on: "2026-11-02", result: "passed", note: "No findings" }],
    });
    expect(t).toContain("Inspection Report");
    expect(t).toContain("Job: P-1045");
    expect(t).toContain("Permit number: BP-77");
    expect(t).toContain("1. Final");
    expect(t).toContain("Date: 2026-11-02");
    expect(t).toContain("Result: passed");
    expect(t).toContain("Note: No findings");
    expect(t).not.toMatch(/\$\s?\d/);
  });
  it("says Not set and None recorded for what is empty, never a blank or a zero", () => {
    const t = inspectionReportLines({ jobNumber: "P-1", permitNumber: null, authority: null, inspections: [] }).map((l) => l.text).join("\n");
    expect(t).toContain(`Permit number: ${NOT_SET}`);
    expect(t).toContain(`Authority: ${NOT_SET}`);
    expect(t).toContain(NONE_RECORDED);
    const one = inspectionReportLines({ jobNumber: "P-1", permitNumber: null, authority: null, inspections: [{ name: "Rough", on: null, result: "scheduled", note: null }] }).map((l) => l.text).join("\n");
    expect(one).toContain(`Date: ${NOT_SET}`);
    expect(one).toContain(`Note: ${NONE_RECORDED}`);
  });
});
