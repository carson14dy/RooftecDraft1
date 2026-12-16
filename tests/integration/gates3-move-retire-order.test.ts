import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";

// Gates 3, PR A1: a move that would retire a job with an executed agreement answers that refusal (409 agreement_executed) BEFORE it asks for any
// acknowledgement, so the Owner is never asked to acknowledge something that then fails. Synthetic data only.
describe.skipIf(!hasDatabase)("Gates 3 A1: the retire refusal is answered before an acknowledgement is asked for", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("g3move");
  }, 240_000);
  afterAll(async () => w?.close());

  const token = async (id: string): Promise<number> =>
    Number((await w.pool.query(
      "select p.revision + coalesce((select sum(s.revision) from project_stage_status s where s.project_id = p.id), 0) as r from project p where p.id = $1", [id])).rows[0].r);

  for (const [step, extra] of [["lost-dead", {}], ["lost-dead", { reason: "duplicate" }], ["follow-up", {}]] as const) {
    it(`a move to ${step}${Object.keys(extra).length ? " with a reason" : ""} on an executed agreement: 409 agreement_executed, no warning, nothing written`, async () => {
      const job = await executedAt(w, "7000.00");
      const r = await w.request(w.ownerA, "POST", `/api/pipeline/${job.projectId}/move`, { step, revision: await token(job.projectId), ...extra });
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "agreement_executed"]);
      expect(r.body.warnings).toBeUndefined();
      expect((await w.pool.query("select status::text from project where id = $1", [job.projectId])).rows[0].status).toBe("open");
      expect((await w.pool.query("select 1 from warning_ack where project_id = $1", [job.projectId])).rowCount).toBe(0);
    });
  }
});
