import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { manualPaymentFromData } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, runtimeOn, TEST_AUTH_SECRET, TEST_LOGIN_SECRET, type World } from "./helpers";
import { counts, executedAt, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { recordManualInbound } from "../../server/payment-inbound";
import { resumePayments } from "../../server/payments";

// T14 stage 3 (O7): restart and resume, plan section 10 t14-restart and section 7. An event is never lost and never applied
// twice: a row that was received but not applied is applied by the resumer, whether the stop was clean, an injected failure,
// a killed database backend or a killed server. Contract $10,000.00 split 3000.00 / 3000.00 / 4000.00. Synthetic values only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const PAY_LOCK = "select pg_advisory_xact_lock(hashtextextended('pay:' || $1::uuid::text, 0))";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, limitMs: number, check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + limitMs;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

describe.skipIf(!hasDatabase)("T14 restart and resume", () => {
  let stopped: World;
  let failing: World;
  let plain: World;
  const children: ChildProcess[] = [];
  const logDir = mkdtempSync(join(tmpdir(), "t14-restart-"));

  beforeAll(async () => {
    stopped = await paymentApiWorld("t14rsa", { paymentSeams: { stopAfter: "received" } });
    failing = await paymentApiWorld("t14rsb", { paymentSeams: { failAfterPaymentInsert: true } });
    plain = await paymentApiWorld("t14rsc");
  }, 120_000);
  afterAll(async () => {
    for (const c of children) if (c.exitCode === null) c.kill("SIGKILL");
    await Promise.all([stopped?.close(), failing?.close(), plain?.close()]);
    rmSync(logDir, { recursive: true, force: true });
  });

  async function fresh(w: World) {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }

  /** Receives a settled deposit on the stop-after-received world: the inbound row exists, nothing is applied. */
  async function received(w: World) {
    const e = await fresh(w);
    const got = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(got.status, JSON.stringify(got.body)).toBe(202);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 0, receipts: 0, moneyDeliveries: 0 });
    return { e, inboundId: got.body.inboundId as string };
  }

  /** Waits until a request-pool backend of this world's database waits on an advisory lock; its pid. */
  async function blockedPids(w: World): Promise<number[]> {
    const { rows } = await w.pool.query<{ pid: number }>(
      `select distinct l.pid from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and not l.granted and a.usename = 'rooftec_web' and a.datname = $1`,
      [w.dbName],
    );
    return rows.map((r) => r.pid);
  }

  async function holdPayLock(w: World, agreementId: string) {
    const client = await w.pool.connect();
    await client.query("begin");
    await client.query(PAY_LOCK, [agreementId]);
    return {
      async release() {
        await client.query("rollback");
        client.release();
      },
    };
  }

  it("1. stopAfter received: the resumer applies it once, and a second pass changes nothing", async () => {
    const { e } = await received(stopped);
    const rt = await runtimeOn(stopped);
    try {
      const first = await resumePayments(stopped.pool, rt.runtime.requests);
      expect(first.applied).toBeGreaterThanOrEqual(1);
      expect(await counts(stopped, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
      const second = await resumePayments(stopped.pool, rt.runtime.requests);
      expect(second.applied).toBe(0);
      expect(await counts(stopped, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
    } finally {
      await rt.close();
    }
  });

  it("2. an injected failure after the payment insert rolls back whole; the resumer then applies it", async () => {
    const e = await fresh(failing);
    const got = await pay(failing, e.agreementId, settled("3000.00", "deposit", await today(failing)));
    expect(got.status, JSON.stringify(got.body)).toBe(500);
    expect(got.body.error ?? got.body.code).toBe("server_error");
    expect(await counts(failing, e.agreementId)).toMatchObject({ inbound: 1, payments: 0, receipts: 0, moneyDeliveries: 0 });
    const rt = await runtimeOn(failing);
    try {
      await resumePayments(failing.pool, rt.runtime.requests);
      expect(await counts(failing, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
    } finally {
      await rt.close();
    }
  });

  it("3. a backend killed mid-apply leaves the row unapplied; the resumer applies it once", async () => {
    const { e, inboundId } = await received(stopped);
    const rt = await runtimeOn(stopped);
    const lock = await holdPayLock(stopped, e.agreementId);
    try {
      const req = rt.request(stopped.ownerA, "POST", `/api/inbound-events/${inboundId}/apply`, {});
      let pids: number[] = [];
      await until("the apply to wait on the pay lock", 20_000, async () => (pids = await blockedPids(stopped)).length > 0);
      for (const pid of pids) await stopped.pool.query("select pg_terminate_backend($1)", [pid]);
      const r = await req;
      expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(500);
    } finally {
      await lock.release();
    }
    try {
      expect(await counts(stopped, e.agreementId)).toMatchObject({ inbound: 1, payments: 0 });
      await resumePayments(stopped.pool, rt.runtime.requests);
      expect(await counts(stopped, e.agreementId)).toMatchObject({ payments: 1, receipts: 1, moneyDeliveries: 1 });
      await resumePayments(stopped.pool, rt.runtime.requests);
      expect(await counts(stopped, e.agreementId)).toMatchObject({ payments: 1, receipts: 1, moneyDeliveries: 1 });
    } finally {
      await rt.close();
    }
  });

  it("4. a SIGKILLed server leaves the row unapplied; the next server applies it at start-up", async () => {
    const { e } = await received(stopped);
    const lock = await holdPayLock(stopped, e.agreementId);
    const start = async (name: string) => {
      const port = await new Promise<number>((resolve, reject) => {
        const s = createServer();
        s.once("error", reject);
        s.listen(0, "127.0.0.1", () => {
          const p = (s.address() as { port: number }).port;
          s.close(() => resolve(p));
        });
      });
      const log = createWriteStream(join(logDir, `${name}.log`));
      const child = spawn("node", ["server/index.js", "--dev", `--port=${port}`], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: stopped.dbUrl,
          ROOFTEC_DB_LOGIN_SECRET: TEST_LOGIN_SECRET,
          BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
          BETTER_AUTH_URL: `http://127.0.0.1:${port}`,
          NODE_ENV: "development",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout!.pipe(log);
      child.stderr!.pipe(log);
      children.push(child);
      return child;
    };
    try {
      const child1 = await start("child1");
      await until("child 1's start-up resume to wait on the pay lock", 90_000, async () => (await blockedPids(stopped)).length > 0);
      child1.kill("SIGKILL");
      await new Promise((r) => (child1.exitCode !== null || child1.signalCode !== null ? r(null) : child1.once("exit", r)));
      await lock.release();
      await until("the killed server's transaction to end", 30_000, async () => (await blockedPids(stopped)).length === 0);
      expect(await counts(stopped, e.agreementId)).toMatchObject({ inbound: 1, payments: 0 });

      const child2 = await start("child2");
      await until("child 2's start-up resume to apply the payment", 90_000, async () => (await counts(stopped, e.agreementId)).payments === 1);
      child2.kill("SIGTERM");
      await new Promise((r) => (child2.exitCode !== null || child2.signalCode !== null ? r(null) : child2.once("exit", r)));
      expect(await counts(stopped, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
    } finally {
      await lock.release().catch(() => undefined);
      for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill("SIGKILL");
    }
  }, 180_000);

  it("5. a revoked recorder's row waits with its reason; another Owner/Admin applies it, as themselves", async () => {
    const w = plain;
    const e = await fresh(w);
    const made = await w.request(w.ownerA, "POST", "/api/members", { role: "owner_admin", email: "owner2@company-a.test", name: "Owner Two" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const input = manualPaymentFromData({ kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w), tender: "Check 1042" });
    const rec = await asMember(w, { ...w.ownerA, userId: made.body.member.user_id as string }, (c: pg.PoolClient) =>
      recordManualInbound(c, e.agreementId, key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!), input),
    );
    const revoked = await w.request(w.ownerA, "DELETE", `/api/members/${made.body.member.id}`);
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    const r = await resumePayments(w.pool, w.requests);
    expect(r.waiting).toBeGreaterThanOrEqual(1);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 0 });
    const page = await ledger(w, e.projectId);
    expect(page.body.waiting[0]).toMatchObject({ inboundId: rec.inboundId, reason: "recorder_not_active" });
    const applied = await w.request(w.ownerA, "POST", `/api/inbound-events/${rec.inboundId}/apply`, {});
    expect(applied.body).toMatchObject({ status: "applied" });
    const paid = await w.pool.query("select recorded_by from payment_event where id = $1", [rec.inboundId]);
    expect(paid.rows[0].recorded_by).toBe(w.ownerA.userId);
    await resumePayments(w.pool, w.requests);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1 });
  });

  it("6. eight resumers at once apply one unapplied row once", async () => {
    const w = plain;
    const e = await fresh(w);
    const input = manualPaymentFromData({ kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w), tender: "Check 1042" });
    await asMember(w, w.ownerA, (c: pg.PoolClient) => recordManualInbound(c, e.agreementId, key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!), input));
    await Promise.all(Array.from({ length: 8 }, () => resumePayments(w.pool, w.requests)));
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
  });
});
