import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { counts, executedAt, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 review F6: one idempotency key (or simulated event id) sent at once on two agreements of one company. Both requests
// pass the replay check; the loser's insert meets the unique index and must answer key_reused / event_reused, not duplicate.
// Deterministic: a table lock parks both inserts, then both go at once. Synthetic values only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const evt = () => `evt-${key("sim")}`.replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);

describe.skipIf(!hasDatabase)("T14 review: a raced idempotency key", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14crace", { paymentSeams: { simulatedProvider: true } });
  }, 120_000);
  afterAll(async () => w?.close());

  async function two() {
    const out = [];
    for (let i = 0; i < 2; i++) {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
      out.push(e);
    }
    return out as [(typeof out)[0], (typeof out)[0]];
  }

  async function raced(fire: () => Promise<{ status: number; body: any }>[]) {
    const holder = await w.pool.connect();
    try {
      await holder.query("begin");
      await holder.query("lock table inbound_event in share row exclusive mode");
      const pending = Promise.all(fire());
      for (let i = 0; i < 400; i++) {
        const { rows } = await holder.query<{ n: string }>(
          "select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ilike '%insert into inbound_event%'",
        );
        if (Number(rows[0]!.n) >= 2) break;
        await sleep(25);
      }
      await holder.query("commit");
      return await pending;
    } catch (error) {
      await holder.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      holder.release();
    }
  }

  it("1. manual: the same key on two agreements: the loser answers 409 key_reused", async () => {
    const [a, b] = await two();
    const day = await today(w);
    const k = key("race");
    const res = await raced(() => [a, b].map((e) => pay(w, e.agreementId, settled("3000.00", "deposit", day, { idempotencyKey: k }))));
    const win = res.findIndex((r) => r.status === 201);
    expect(win, JSON.stringify(res.map((r) => [r.status, r.body]))).toBeGreaterThanOrEqual(0);
    const lose = 1 - win;
    expect(res[win]!.body.status).toBe("applied");
    expect(res[lose]!.status).toBe(409);
    expect(res[lose]!.body.error).toBe("key_reused");
    const ids = [a, b];
    expect(await counts(w, ids[lose]!.agreementId)).toMatchObject({ inbound: 0, payments: 0 });
    expect(await counts(w, ids[win]!.agreementId)).toMatchObject({ inbound: 1, payments: 1 });
  });

  it("2. simulated: the same event id on two agreements: the loser answers 409 event_reused", async () => {
    const [a, b] = await two();
    const day = await today(w);
    const eventId = evt();
    const res = await raced(() =>
      [a, b].map((e) =>
        w.request(w.ownerA, "POST", "/api/simulated-provider/events", { agreementId: e.agreementId, eventId, kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: day }),
      ),
    );
    const win = res.findIndex((r) => r.status === 201);
    expect(win, JSON.stringify(res.map((r) => [r.status, r.body]))).toBeGreaterThanOrEqual(0);
    const lose = 1 - win;
    expect(res[win]!.body.status).toBe("applied");
    expect(res[lose]!.status).toBe(409);
    expect(res[lose]!.body.error).toBe("event_reused");
    const ids = [a, b];
    expect(await counts(w, ids[lose]!.agreementId)).toMatchObject({ inbound: 0, payments: 0 });
    expect(await counts(w, ids[win]!.agreementId)).toMatchObject({ inbound: 1, payments: 1 });
  });
});
