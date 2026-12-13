import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, prepareAgreement, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// A33c1 (docs/briefs/a33c1-storm-insurance-answers.md): the storm and insurance answers given at prepare are stored on the agreement,
// decide which notices are stored, print on the contract, come back on the read, and never change after insert. Synthetic data only.

const COMBOS: Array<[string | undefined, string | undefined]> = [
  ["yes", "yes"], ["yes", "no"], ["yes", "unknown"], ["no", "yes"], ["no", "no"], ["no", "unknown"], ["unknown", "yes"], ["unknown", "no"], ["unknown", "unknown"], [undefined, undefined],
];
const norm = (a: string | undefined) => a ?? "unknown";

describe.skipIf(!hasDatabase)("A33c1: the storm and insurance answers", () => {
  let w: World;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33c1") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const forms = async (agreementId: string) => {
    const { rows } = await w.pool.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'notice'", [agreementId]);
    return (JSON.parse(rows[0]!.document_json).printed as Array<{ kind: string }>).map((f) => f.kind);
  };
  const contractText = async (agreementId: string): Promise<string> => {
    const { rows } = await w.pool.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'contract'", [agreementId]);
    return JSON.parse(rows[0]!.document_json).paper.text;
  };

  for (const [storm, insurance] of COMBOS) {
    it(`storm ${storm ?? "(left out)"}, insurance ${insurance ?? "(left out)"}: stored, read back, the notices and the contract follow`, async () => {
      const p = await approvedProject(w, false);
      const over: Record<string, unknown> = {};
      if (storm !== undefined) over.stormAnswer = storm;
      if (insurance !== undefined) over.insuranceAnswer = insurance;
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }], over);
      expect(ag).toMatchObject({ stormAnswer: norm(storm), insuranceAnswer: norm(insurance) });
      const read = await agreementOf(w, p.projectId);
      expect(read.agreement).toMatchObject({ stormAnswer: norm(storm), insuranceAnswer: norm(insurance) });
      const { rows } = await w.pool.query("select storm_answer, insurance_answer from agreement where id = $1", [ag.id]);
      expect(rows[0]).toEqual({ storm_answer: norm(storm) === "unknown" ? null : norm(storm), insurance_answer: norm(insurance) === "unknown" ? null : norm(insurance) });
      const bothNo = norm(storm) === "no" && norm(insurance) === "no";
      expect(await forms(ag.id)).toEqual(bothNo ? ["door_to_door_notice"] : ["door_to_door_notice", "storm_notice"]);
      const text = await contractText(ag.id);
      expect(text).toContain(`Is this work to repair storm damage? ${norm(storm)}\n`);
      expect(text).toContain(`Is insurance paying for any of this work? ${norm(insurance)}\n`);
      expect(text.includes("the attached notice of cancellation for storm damage")).toBe(!bothNo);
    });
  }

  it("the preview takes the answers too, and a bad value is a 400 with a reason on both routes", async () => {
    const p = await approvedProject(w, false);
    const body = { signers: [{ relationship: "owner", projectContactId: p.owner.projectContactId }], paperOfRecord: "rooftec_pdf", ownerCheck: null };
    const yes = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements/preview`, { ...body, stormAnswer: "yes", insuranceAnswer: "no" });
    expect(yes.status, JSON.stringify(yes.body)).toBe(200);
    expect(JSON.stringify(yes.body.contract.lines)).toContain("Is this work to repair storm damage? yes");
    for (const [name, value] of [["stormAnswer", "maybe"], ["insuranceAnswer", true], ["stormAnswer", "YES"]] as const) {
      const pre = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements/preview`, { ...body, [name]: value });
      expect(pre.status, JSON.stringify(pre.body)).toBe(400);
      expect(JSON.stringify(pre.body)).toContain(name);
      const post = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, { ...body, idempotencyKey: `bad-${name}-${String(value)}-key`, [name]: value });
      expect(post.status, JSON.stringify(post.body)).toBe(400);
    }
    expect((await w.pool.query("select 1 from agreement where version_id = $1", [p.versionId])).rowCount).toBe(0);
  });

  it("the same key with a different answer is key_reused; the same answer replays", async () => {
    const p = await approvedProject(w, false);
    const body = { idempotencyKey: "a33c1-replay-key", signers: [{ relationship: "owner", projectContactId: p.owner.projectContactId }], paperOfRecord: "rooftec_pdf", ownerCheck: null, stormAnswer: "yes" };
    const first = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, body);
    expect(first.status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, body)).status).toBe(200);
    const other = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, { ...body, stormAnswer: "no" });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe("key_reused");
  });

  it("the answers cannot be updated after insert, by the app's role or by the table's owner", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }], { stormAnswer: "no", insuranceAnswer: "no" });
    for (const column of ["storm_answer", "insurance_answer"]) {
      await expect(w.pool.query(`update agreement set ${column} = 'yes' where id = $1`, [ag.id])).rejects.toThrow();
    }
    const { rows } = await w.pool.query("select storm_answer, insurance_answer from agreement where id = $1", [ag.id]);
    expect(rows[0]).toEqual({ storm_answer: "no", insurance_answer: "no" });
  });
});
