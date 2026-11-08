import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, setS49 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { counts, executedAt, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 review F4 and F3: the waiting list names the same reason the apply route answers, and a settled payment whose
// printed text the document backstop would refuse is refused 409 before anything is stored. Synthetic values only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const evt = () => `evt-${key("sim")}`.replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);

describe.skipIf(!hasDatabase)("T14 review: waiting reasons and the inbound document check", () => {
  let stopped: World;
  let sim: World;
  let plain: World;

  beforeAll(async () => {
    stopped = await paymentApiWorld("t14cia", { paymentSeams: { stopAfter: "received" } });
    sim = await paymentApiWorld("t14cib", { paymentSeams: { simulatedProvider: true } });
    plain = await paymentApiWorld("t14cic");
  }, 120_000);
  afterAll(async () => {
    await Promise.all([stopped?.close(), sim?.close(), plain?.close()]);
  });

  async function fresh(w: World, schedule = true) {
    const e = await executedAt(w, "10000.00");
    if (schedule) expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
    return e;
  }
  const apply = (w: World, id: string) => w.request(w.ownerA, "POST", `/api/inbound-events/${id}/apply`, {});

  it("1. S49 legal name cleared after a receive: the list and the apply route both say required_fields and name it", async () => {
    const w = stopped;
    const e = await fresh(w);
    const got = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(got.status, JSON.stringify(got.body)).toBe(202);
    try {
      await setS49(w, w.ownerA, { legalName: null });
      const list = await ledger(w, e.projectId);
      expect(list.body.waiting).toHaveLength(1);
      const a = await apply(w, got.body.inboundId);
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ status: "waiting", reason: "required_fields" });
      expect(list.body.waiting[0].reason).toBe("required_fields");
      expect(list.body.waiting[0].detail).toMatch(/legal name/);
    } finally {
      await setS49(w);
    }
  });

  it("2. legal name 'Simulated Roofing LLC' after a receive gives required_fields in both", async () => {
    const w = stopped;
    const e = await fresh(w);
    const got = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(got.status).toBe(202);
    try {
      await setS49(w, w.ownerA, { legalName: "Simulated Roofing LLC" });
      const list = await ledger(w, e.projectId);
      const a = await apply(w, got.body.inboundId);
      expect(a.body).toMatchObject({ status: "waiting", reason: "required_fields" });
      expect(list.body.waiting[0].reason).toBe("required_fields");
      expect(list.body.waiting[0].detail).toMatch(/simulated/);
      expect((await counts(w, e.agreementId)).payments).toBe(0);
    } finally {
      await setS49(w);
    }
  });

  it("3. no schedule (simulated delivery): both say no_schedule", async () => {
    const w = sim;
    const e = await fresh(w, false);
    const r = await w.request(w.ownerA, "POST", "/api/simulated-provider/events", {
      agreementId: e.agreementId, eventId: evt(), kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    expect(r.body.waitingFor).toBe("no_schedule");
    const list = await ledger(w, e.projectId);
    const a = await apply(w, r.body.inboundId);
    expect(a.body).toMatchObject({ status: "waiting", reason: "no_schedule" });
    expect(list.body.waiting[0].reason).toBe("no_schedule");
    expect(list.body.waiting[0].detail).toBe("Enter the installment schedule first.");
  });

  it("4. a plain waiting row (recorder_not_active stays pinned in t14-inbound 8) has no detail", async () => {
    const w = stopped;
    const e = await fresh(w);
    const got = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(got.status).toBe(202);
    const list = await ledger(w, e.projectId);
    expect(list.body.waiting[0]).toMatchObject({ reason: "not_yet_applied", detail: null });
  });

  it("5. F3: a legal name that would trip the backstop refuses the settled payment 409 before storing anything", async () => {
    const w = plain;
    const e = await fresh(w);
    const day = await today(w);
    try {
      await setS49(w, w.ownerA, { legalName: "Simulated Roofing LLC" });
      const r = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("required_fields");
      expect((await counts(w, e.agreementId)).inbound).toBe(0);
    } finally {
      await setS49(w);
    }
    const ok = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  it("6. a cancelled agreement: a row received while executed lists not_yet_applied and applies", async () => {
    const w = stopped;
    const e = await fresh(w);
    const got = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(got.status).toBe(202);
    const a0 = await agreementOf(w, e.projectId);
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: a0.agreement.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const list = await ledger(w, e.projectId);
    expect(list.body.waiting[0].reason).toBe("not_yet_applied");
    const a = await apply(w, got.body.inboundId);
    expect(a.body).toMatchObject({ status: "applied" });
  });
});
