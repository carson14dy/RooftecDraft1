import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, type BuiltRoof, createWorld, hasDatabase, keysOf, type RoofSpec, type World } from "./helpers";
import { COST_WARNING_CODES } from "../../server/draft-quote";
import { approve, approved, fixture, pdfText, prepared } from "./quote-helpers";

// FX06 on finalized quotes (P04 gate; exit line C.7): the warnings are frozen with each version, persist on the
// finalized quote and its export, never block finalizing, and need no acknowledgment anywhere. Approval and
// permissions still apply: a version with an unknown total cannot be approved; a typed final price can (PRC-11).
// The roof is fx06-warning-only.json's (garage area omitted, B's pitch a range across 7/12), real constants, no
// pricebook.

type Fx06Finalized = {
  versions: {
    directRate: { pricing: { mode: "direct-rate"; basis: "cash" }; expect: { totalKnown: boolean; approvable: boolean; approveStatus: number; approveError: string; addedCodes: string[] } };
    typed: { pricing: { mode: "final-entered"; total: string }; expect: { total: string; approvable: boolean; acknowledgment: boolean; addedCodes: string[] } };
  };
  expect: { draftCodes: string[]; noKeyMatching: string; customerDocumentPrintsNoWarningText: boolean };
};
const finalized = fixture<Fx06Finalized>("fx06-finalized.json");
const roof = fixture<RoofSpec>("fx06-warning-only.json");

const codes = (warnings: Array<{ code: string }>) => [...new Set(warnings.map((x) => x.code))].sort();
const expected = (added: string[]) => [...new Set([...finalized.expect.draftCodes, ...added])].sort();
// A31a E1: a role without cost.read reads the golden list without the cost and margin codes (server/draft-quote.ts COST_WARNING_CODES); the Owner reads it whole,
// and the frozen copy in the database and the export holds it whole.
const expectedWithoutCosts = (added: string[]) => expected(added).filter((c) => !COST_WARNING_CODES.has(c));

/** Fields of a CSV the export wrote (RFC 4180: quotes doubled, fields may hold commas and new lines). */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && text[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else field += ch;
  }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header!.map((h, i) => [h, r[i] ?? ""])));
}

/** No key whose camelCase words start with "ack" or "dismiss" (the fixture's pattern). */
function acknowledgmentKeys(value: unknown): string[] {
  const noKey = new RegExp(`^(${finalized.expect.noKeyMatching})`, "i");
  return [...keysOf(value)].filter((k) => k.split(/(?=[A-Z])|_/).some((word) => noKey.test(word)));
}

describe.skipIf(!hasDatabase)("FX06 on finalized quotes: frozen warnings that never block finalizing", () => {
  let w: World;
  let built: BuiltRoof;
  let direct: string;
  let typed: string;
  beforeAll(async () => {
    w = await createWorld();
    built = await buildRoof(w, w.ownerA, "6 Finalized Quote Ave", roof);
  });
  afterAll(async () => w?.close());

  it("lets an Estimator prepare the direct-rate version with no acknowledgment; its warnings are frozen and its total unknown", async () => {
    const v = await prepared(w, w.estimatorA, built.projectId, { pricing: finalized.versions.directRate.pricing });
    direct = v.version.id;
    expect(v.version.total.known).toBe(finalized.versions.directRate.expect.totalKnown);
    expect(v.approvable.ok).toBe(finalized.versions.directRate.expect.approvable);
    expect(codes(v.warnings)).toEqual(expectedWithoutCosts(finalized.versions.directRate.expect.addedCodes));
    expect(acknowledgmentKeys(v)).toEqual([]);
    const owner = await w.request(w.ownerA, "GET", `/api/quote-versions/${direct}`);
    expect(codes(owner.body.warnings)).toEqual(expected(finalized.versions.directRate.expect.addedCodes));
    expect(codes(owner.body.view.warnings)).toEqual(expected(finalized.versions.directRate.expect.addedCodes));
    const { rows } = await w.pool.query("select warnings from estimate_version where id = $1", [direct]);
    expect(codes(rows[0].warnings)).toEqual(expected(finalized.versions.directRate.expect.addedCodes));
  });

  it("refuses the Estimator's approval (403) and the Owner's (409 total_unknown)", async () => {
    expect((await approve(w, w.estimatorA, direct)).status).toBe(403);
    const r = await approve(w, w.ownerA, direct);
    expect(r.status).toBe(finalized.versions.directRate.expect.approveStatus);
    expect(r.body.error).toBe(finalized.versions.directRate.expect.approveError);
  });

  it("approves the Owner's typed $12,500.00 version with nothing acknowledged; its warnings persist in the view and the export", async () => {
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: finalized.versions.typed.pricing });
    typed = v.version.id;
    expect(v.version.total).toEqual({ known: true, value: finalized.versions.typed.expect.total });
    expect(v.approvable.ok).toBe(finalized.versions.typed.expect.approvable);
    const r = await approved(w, w.ownerA, typed);
    expect(acknowledgmentKeys(r)).toEqual([]);
    const get = await w.request(w.ownerA, "GET", `/api/quote-versions/${typed}`);
    expect(codes(get.body.warnings)).toEqual(expected(finalized.versions.typed.expect.addedCodes));
    expect(codes(get.body.view.warnings)).toEqual(expected(finalized.versions.typed.expect.addedCodes));
    expect(acknowledgmentKeys(get.body)).toEqual([]);
    const est = await w.request(w.estimatorA, "GET", `/api/quote-versions/${typed}`);
    expect(codes(est.body.warnings)).toEqual(expectedWithoutCosts(finalized.versions.typed.expect.addedCodes));
    expect(codes(est.body.view.warnings)).toEqual(expectedWithoutCosts(finalized.versions.typed.expect.addedCodes));

    const zip = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(zip.status).toBe(200);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    const rows = parseCsv(strFromU8(files["csv/estimate_version.csv"]!));
    const row = rows.find((x) => x.id === typed)!;
    expect(row.state).toBe("approved");
    expect(codes(JSON.parse(row.warnings!))).toEqual(expected(finalized.versions.typed.expect.addedCodes));
    expect(codes(JSON.parse(rows.find((x) => x.id === direct)!.warnings!))).toEqual(expected(finalized.versions.directRate.expect.addedCodes));
  });

  it("keeps both versions' warnings once the garage is measured, while the live draft's warning goes", async () => {
    const before = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/draft-quote`);
    const garage = built.sections.G!;
    expect(before.body.warnings.some((x: { code: string; sectionId?: string }) => x.code === "area-missing" && x.sectionId === garage)).toBe(true);
    const m = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/measurements`, {
      sectionId: garage, kind: "roof_area", value: "528", method: "sloped_area_on_roof", source: "synthetic tape on the roof",
    });
    expect(m.status).toBe(201);
    const after = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/draft-quote`);
    expect(after.body.warnings.some((x: { code: string; sectionId?: string }) => x.code === "area-missing" && x.sectionId === garage)).toBe(false);
    for (const id of [direct, typed]) {
      const v = await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`);
      expect(v.body.warnings.some((x: { code: string; sectionId?: string }) => x.code === "area-missing" && x.sectionId === garage), id).toBe(true);
    }
  });

  it("prints no warning text, code or constant on the customer PDF", async () => {
    expect(finalized.expect.customerDocumentPrintsNoWarningText).toBe(true);
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${typed}/document.pdf`);
    expect(pdf.status).toBe(200);
    const text = pdfText(pdf.bytes).join("\n");
    expect(text).toContain("Total: $12,500.00");
    expect(text).toContain("area not measured");
    const v = await w.request(w.ownerA, "GET", `/api/quote-versions/${typed}`);
    for (const x of v.body.warnings as Array<{ code: string; message: string; constant: string | null }>) {
      expect(text, x.message).not.toContain(x.message);
      expect(text, x.code).not.toContain(x.code);
      if (x.constant) expect(text, x.constant).not.toContain(x.constant);
    }
    expect(text).not.toMatch(/warning|acknowledg|dismiss/i);
  });
});
