import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEV_LEGAL_SEED } from "@rooftec/domain";

import { approvedProject, prepareAgreement, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A18b: the company's legal settings (plan 1.4j). Synthetic data only. Runs against PostgreSQL with PostGIS (TEST_DATABASE_URL).
describe.skipIf(!hasDatabase)("A18b: the company's legal settings", () => {
  let w: World;
  let pm: Member;
  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a18b@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const put = (m: Member, body: Record<string, unknown>) => w.request(m, "PUT", "/api/company/legal", body);
  const seed = async () => {
    const s = DEV_LEGAL_SEED;
    await put(w.ownerA, { businessForm: s.businessForm, legalName: s.legalName, signerName: s.signerName, signerTitle: s.signerTitle });
  };
  const printed = async (agreementId: string, kind: "contract" | "notice") =>
    (await w.pool.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = $2", [agreementId, kind])).rows[0]!.document_json;

  it("the seed values print the party and the signature; a made document keeps them after the values change; no 'doing business as'", async () => {
    await setS49(w);
    await seed();
    const p = await approvedProject(w);
    const a = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const contract = await printed(a.id, "contract");
    expect(contract).toContain("DeYoung Contracting LLC");
    expect(contract).toContain("DeYoung Contracting LLC, by Carson DeYoung, Member");
    expect(await printed(a.id, "notice")).toContain("DeYoung Contracting LLC");
    await put(w.ownerA, { legalName: "Changed Roofing LLC", signerName: "Someone Else" });
    expect(await printed(a.id, "contract")).toContain("DeYoung Contracting LLC, by Carson DeYoung, Member");
    expect(contract.toLowerCase()).not.toContain("doing business as");
  });

  it("with the legal name missing the party reads Not set and no real agreement is made (409 required_fields)", async () => {
    await seed();
    await put(w.ownerA, { legalName: null });
    const p = await approvedProject(w);
    const r = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, {
      idempotencyKey: `a18b-${Date.now()}`, signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf",
    });
    expect(r.status).toBe(409);
    expect(r.body.fields).toContain("legalName");
    const ident = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`);
    expect(JSON.stringify(ident.body)).toContain("not set");
  });

  it("only the Owner or an Admin changes a value, and every change keeps its history", async () => {
    expect((await put(pm, { signerTitle: "Manager" })).status).toBe(403);
    expect((await put(w.crewA, { signerTitle: "Manager" })).status).toBe(403);
    await expect(w.pool.query("delete from company_legal_value")).rejects.toThrow(/append-only/);
    const before = (await w.request(w.ownerA, "GET", "/api/company/legal")).body.history.length;
    await put(w.ownerA, { signerTitle: "Manager" });
    await put(w.ownerA, { signerTitle: "Member" });
    const hist = (await w.request(w.ownerA, "GET", "/api/company/legal")).body.history;
    expect(hist.length).toBe(before + 2);
    expect(hist.slice(-2).map((r: { value: string }) => r.value)).toEqual(["Manager", "Member"]);
  });

  it("the company holds no licence number unless one is typed", async () => {
    const { rows } = await w.pool.query<{ city_license_no: string | null; excise_license_no: string | null }>("select city_license_no, excise_license_no from company where id = $1", [w.companyA]);
    expect(rows[0]).toEqual({ city_license_no: null, excise_license_no: null });
  });
});
