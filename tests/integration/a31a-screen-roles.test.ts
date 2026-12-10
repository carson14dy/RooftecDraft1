import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { CASH, oneSection, prepared, synthetic } from "./quote-helpers";

// A31a E1: the quote version's warnings are the office's (c-asphalt.md:51, authorize.ts estimate.read, plan 1653): the Owner, the Project manager and
// Sales read every warning, cost and margin ones included; only the General contractor loses them, and his raw answer holds no dollar figure, total or customer preview.

const COST_CODES = [
  "overhead-unset",
  "margin-unset",
  "floor-not-checked",
  "cost-scope",
  "overhead-overridden",
  "labor-overridden",
  "steep-add-on",
  "excise-unset",
  "price-missing",
  "price-unavailable",
];

const codesIn = (body: unknown): string[] => {
  const out: string[] = [];
  const walk = (v: unknown, key: string | null): void => {
    if (Array.isArray(v)) {
      if (key === "warnings") for (const w of v) if (w && typeof w === "object" && typeof (w as { code?: unknown }).code === "string") out.push((w as { code: string }).code);
      for (const x of v) walk(x, null);
    } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(body, null);
  return out;
};

describe.skipIf(!hasDatabase)("A31a E1: the cost and margin warnings go to every office role but the General contractor", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let versionId = "";
  let projectId = "";
  const read = async (m: Member) => {
    const r = await w.request(m, "GET", `/api/quote-versions/${versionId}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r;
  };

  beforeAll(async () => {
    w = await createWorld({ engineSettings: synthetic("a31a-roles") }); // overhead, margin and the hold days are unset, so cost warnings arise
    pm = await w.addMember(w.companyA, "project_manager", "pm-e1@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-e1@company-a.test");
    const built = await buildRoof(w, w.ownerA, "900 Roles Ave", oneSection("2500", "6.00"));
    projectId = built.projectId;
    versionId = (await prepared(w, w.ownerA, built.projectId, { pricing: CASH })).version.id;
  });
  afterAll(async () => w?.close());

  it("shows the Owner every warning, cost ones included", async () => {
    const codes = codesIn((await read(w.ownerA)).body);
    expect(codes).toContain("overhead-unset");
    expect(codes).toContain("margin-unset");
    expect(codes).toContain("valid-until-unset");
  });

  it("keeps every warning, the cost and margin ones too, for Sales and the Project manager", async () => {
    for (const m of [w.estimatorA, pm]) {
      const r = await read(m);
      const codes = codesIn(r.body);
      expect(codes, m.email).toContain("valid-until-unset");
      for (const c of ["margin-unset", "floor-not-checked"]) expect(codes, `${m.email} ${c}`).toContain(c);
      // the top-level list and the stored view's list agree
      const top = r.body.warnings.map((x: { code: string }) => x.code);
      expect(top, m.email).toContain("valid-until-unset");
      expect(top, m.email).toContain("floor-not-checked");
    }
  });

  it("gives the General contractor quantities and states, and no dollar figure, total, preview or cost warning", async () => {
    const r = await read(gc);
    const raw = JSON.stringify(r.body);
    expect(r.body.amountsWithheld).toBe(true);
    expect(r.body).not.toHaveProperty("customerPreview");
    expect(JSON.stringify(r.body.view)).not.toMatch(/"total"/);
    expect(raw).not.toMatch(/\$\s?\d/);
    const codes = codesIn(r.body);
    for (const c of COST_CODES) expect(codes, c).not.toContain(c);
    expect(r.body.version.state).toBe("draft");
    expect(r.body.view.draft.sections[0].area.squares).toEqual({ known: true, value: "25.00" }); // the section's quantity stays
  });

  it("leaves the cost codes out of the draft quote and the inspection takeoff for the General contractor, and keeps them for the Owner, Sales and the Project manager", async () => {
    for (const path of [`/api/projects/${projectId}/draft-quote`, `/api/projects/${projectId}/inspection`]) {
      const owner = await w.request(w.ownerA, "GET", path);
      expect(owner.status, `${path} ${JSON.stringify(owner.body)}`).toBe(200);
      const ownerCodes = codesIn(owner.body);
      expect(ownerCodes, path).toContain("recipe-unvalidated");
      for (const m of [gc, w.estimatorA, pm]) {
        const r = await w.request(m, "GET", path);
        expect(r.status, `${path} ${m.email} ${JSON.stringify(r.body)}`).toBe(200);
        const codes = codesIn(r.body);
        expect(codes, `${path} ${m.email}`).toContain("recipe-unvalidated");
        if (m === gc) for (const c of COST_CODES) expect(codes, `${path} ${m.email} ${c}`).not.toContain(c);
        else expect([...codes].sort(), `${path} ${m.email} reads what the Owner reads`).toEqual([...ownerCodes].sort());
      }
    }
    // the draft quote's Owner answer holds at least one cost code, so the filter is proven on a real difference
    const draft = codesIn((await w.request(w.ownerA, "GET", `/api/projects/${projectId}/draft-quote`)).body);
    expect(COST_CODES.some((c) => draft.includes(c))).toBe(true);
  });
});
