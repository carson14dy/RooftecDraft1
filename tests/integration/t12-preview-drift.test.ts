import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildRoof, createWorld, hasDatabase, type World } from "./helpers";
import { CASH, approved, flat, oneSection, pdfText, prepared, syntheticFull } from "./quote-helpers";

// T12 review F23: an approved version's preview is its stored PDF, read back from the bytes its SHA-256 binds. A
// later release that changes documentLines() (here, "Dated:" printed as "Date:") must not change what the screen
// says an approved version printed. The change is simulated by wrapping the domain's documentLines() for this file.

const later = vi.hoisted(() => ({ release: false }));

vi.mock("@rooftec/domain", async (original) => {
  const domain = await original<typeof import("@rooftec/domain")>();
  return {
    ...domain,
    documentLines: (doc: Parameters<typeof domain.documentLines>[0]) =>
      domain.documentLines(doc).map((l) => (later.release ? { ...l, text: l.text.replace(/^Dated:/, "Date:") } : l)),
  };
});

describe.skipIf(!hasDatabase)("T12 review: an approved preview is the stored PDF (F23)", () => {
  let w: World;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("drift", { priceHoldDays: 30n }) });
  });
  afterAll(async () => w?.close());

  it("keeps showing the lines the stored PDF printed after the layout code changes", async () => {
    const built = await buildRoof(w, w.ownerA, "640 Drift Quote Ave", oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await approved(w, w.ownerA, v.version.id);
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${v.version.id}/document.pdf`);
    expect(pdf.status).toBe(200);
    const printed = pdfText(pdf.bytes);
    expect(printed.some((t) => t.startsWith("Dated: "))).toBe(true);

    later.release = true;
    try {
      const after = await w.request(w.ownerA, "GET", `/api/quote-versions/${v.version.id}`);
      expect(after.status).toBe(200);
      expect(after.body.customerPreview.fromStoredDocument).toBe(true);
      const shown = after.body.customerPreview.lines.map((l: { text: string }) => l.text);
      expect(shown).toEqual(printed);
      expect(shown.some((t: string) => t.startsWith("Date: "))).toBe(false);
      // A draft's preview does follow the current code: it is what approval would print now.
      const draft = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      expect(flat(draft.customerPreview.lines.map((l: { text: string }) => l.text))).toContain("Date: set when the quote is approved");
    } finally {
      later.release = false;
    }
  });
});
