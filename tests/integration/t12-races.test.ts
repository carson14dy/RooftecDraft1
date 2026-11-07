import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_URL, buildRoof, createWorld, hasDatabase, type World } from "./helpers";
import { CASH, accept, approve, approved, key, newOption, oneSection, prepare, prepared, syntheticFull } from "./quote-helpers";

// T12 review F2, F3 and F16: a project's quote chain changes one move at a time. Every prepare, approval and
// acceptance takes the project's quote lock, then the option's, in the routes and again in the trigger, and the
// trigger refuses a write under REPEATABLE READ or SERIALIZABLE, whose stale snapshot a lock cannot refresh. Each
// race is forced with a lock held by a side connection, so the interleaving is the same on every run.

const COPY_COLUMNS = [
  "company_id", "project_id", "property_id", "option_id", "number", "supersedes_id", "idempotency_key", "request_sha256", "pricing_mode",
  "price_basis", "base_cents", "extras_cents", "total_cents", "total_unknown_reason", "overhead_pct", "overhead_override_reason",
  "overhead_max_pct", "margin_pct", "floor_check", "constants_version", "recipe_id", "recipe_version", "priced_at", "hold_days",
  "snapshot_json", "snapshot_sha256", "customer_json", "view_estimate", "view_internal", "warnings",
];
const PDF = Buffer.from("%PDF-1.4\nsynthetic test bytes, not a real quote\n", "latin1");

const errorOf = async (p: Promise<unknown>): Promise<{ code: string; message: string } | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    return { code: String((e as { code?: string }).code), message: String((e as { message?: string }).message) };
  }
};

describe.skipIf(!hasDatabase)("T12 review: the quote chain changes one move at a time per project (F2, F3, F16)", () => {
  let w: World;
  let url: string;
  let address = 900;
  const nextAddress = () => `${(address += 2)} Race Quote Ave`;

  /** A connection of its own, outside the app's pool, as the migration owner. */
  async function side(): Promise<pg.Client> {
    const c = new pg.Client({ connectionString: url });
    c.on("error", () => undefined); // the database is dropped with (force) after the file
    await c.connect();
    return c;
  }

  /** Waits until `n` other sessions in this database wait on a lock of the kind ('advisory', 'relation' or any). */
  async function lockWaiters(n: number, kind: "advisory" | "relation" | "any", timeoutMs = 15_000): Promise<void> {
    const watch = await side();
    try {
      const until = Date.now() + timeoutMs;
      for (;;) {
        const { rows } = await watch.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
            where datname = current_database() and pid <> pg_backend_pid() and wait_event_type = 'Lock' and ($1 = 'any' or wait_event = $1)`,
          [kind],
        );
        if (rows[0]!.n >= n) return;
        if (Date.now() > until) throw new Error(`timed out waiting for ${n} ${kind} lock waiter(s)`);
        await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      await watch.end();
    }
  }

  /** Which comes first: the promise settling, or `n` sessions waiting on an advisory lock. */
  async function settlesOrWaits(p: Promise<unknown>): Promise<"settled" | "waits"> {
    return Promise.race([p.then(() => "settled" as const, () => "settled" as const), lockWaiters(1, "advisory").then(() => "waits" as const)]);
  }

  /** A transaction as rooftec_app, acting as company A's Owner/Admin, at the given isolation. */
  async function appTx(isolation = "read committed"): Promise<pg.Client> {
    const c = await side();
    await c.query(`begin isolation level ${isolation}`);
    await c.query("set local role rooftec_app");
    await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
    return c;
  }

  const copyVersion = async (c: pg.Client, sourceId: string, over: Record<string, unknown>) => {
    const params: unknown[] = [sourceId];
    const exprs = COPY_COLUMNS.map((col) => {
      if (!(col in over)) return col;
      params.push(over[col]);
      return `$${params.length}`;
    });
    const { rows } = await c.query<{ id: string }>(
      `insert into estimate_version (${COPY_COLUMNS.join(", ")}) select ${exprs.join(", ")} from estimate_version where id = $1 returning id`,
      params,
    );
    return rows[0]!.id;
  };
  const rawDocument = (c: pg.Client, versionId: string) =>
    c.query<{ sha256: string }>(
      `insert into estimate_document (company_id, version_id, document_json, document_json_sha256, pdf, byte_size, sha256)
       values ($1, $2, '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), $3::bytea, octet_length($3::bytea), encode(sha256($3::bytea), 'hex'))
       returning sha256`,
      [w.companyA, versionId, PDF],
    );
  const rawApprove = (c: pg.Client, versionId: string, documentSha256: string) =>
    c.query(
      `update estimate_version set state = 'approved', approved_snapshot_sha256 = snapshot_sha256, document_sha256 = $2,
              valid_until = case when hold_days is null then null else (now() at time zone 'America/Chicago')::date + hold_days end where id = $1`,
      [versionId, documentSha256],
    );
  const rawAccept = async (c: pg.Client, versionId: string, documentSha256: string) => {
    const { rows } = await c.query<{ id: string }>(
      `insert into evidence (company_id, kind, capability_mode, captured_by, subject_table, subject_id, detail)
       values ($1, 'quote_acceptance', 'manual', $2, 'estimate_version', $3, $4) returning id`,
      [w.companyA, w.ownerA.userId, versionId, JSON.stringify({ documentSha256 })],
    );
    return c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $2, acceptance_key = $3 where id = $1", [versionId, rows[0]!.id, key("raw-accept")]);
  };

  /** A project with option 1's v1 approved and an empty option 2. */
  async function twoOptions() {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const a1 = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await approved(w, w.ownerA, a1.version.id);
    const opt2 = await newOption(w, w.ownerA, built.projectId, "Option B");
    return { projectId: built.projectId, a1: a1.version.id as string, opt2 };
  }

  const stateOf = async (id: string) => (await w.pool.query<{ state: string }>("select state from estimate_version where id = $1", [id])).rows[0]!.state;
  const documents = async (id: string) => (await w.pool.query<{ n: number }>("select count(*)::int as n from estimate_document where version_id = $1", [id])).rows[0]!.n;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("races", { priceHoldDays: 30n }) });
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    url = u.toString();
  });
  afterAll(async () => w?.close());

  it("F2: refuses to approve another option once a version of the project is accepted (409 version_accepted), with no PDF", async () => {
    const { projectId, a1, opt2 } = await twoOptions();
    const b1 = await prepared(w, w.ownerA, projectId, { pricing: CASH, optionId: opt2, expectedHeadVersionId: null });
    expect((await accept(w, w.ownerA, a1)).status).toBe(200);
    const r = await approve(w, w.ownerA, b1.version.id);
    expect([r.status, r.body.error]).toEqual([409, "version_accepted"]);
    expect(await stateOf(b1.version.id)).toBe("draft");
    expect(await documents(b1.version.id)).toBe(0);
    expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${b1.version.id}/document.pdf`)).status).toBe(404);

    // The trigger holds the same rule in raw SQL, as the app's role.
    const c = await appTx();
    try {
      const { rows } = await rawDocument(c, b1.version.id);
      const e = await errorOf(rawApprove(c, b1.version.id, rows[0]!.sha256));
      expect(e?.code).toBe("RT409");
      expect(e?.message).toMatch(/^version_accepted: /);
    } finally {
      await c.query("rollback");
      await c.end();
    }
  });

  it("F2: an acceptance waits for a prepare already under way in another option, and that version is then never approved", async () => {
    const { projectId, a1, opt2 } = await twoOptions();
    // Hold price_event so the prepare stops after its route checks, before its insert.
    const holder = await side();
    await holder.query("begin");
    await holder.query("lock table price_event in access exclusive mode");
    const prep = prepare(w, w.ownerA, projectId, { pricing: CASH, optionId: opt2, expectedHeadVersionId: null, idempotencyKey: key("race-prep") });
    await lockWaiters(1, "relation");
    const acc = accept(w, w.ownerA, a1);
    const first = await settlesOrWaits(acc);
    await holder.query("commit");
    await holder.end();
    const [p, a] = await Promise.all([prep, acc]);
    expect(first).toBe("waits");
    expect([p.status, p.body.version?.state]).toEqual([201, "draft"]);
    expect(a.status).toBe(200);
    const late = await approve(w, w.ownerA, p.body.version.id);
    expect([late.status, late.body.error]).toEqual([409, "version_accepted"]);
  });

  it("F2: a prepare waits for an acceptance already under way, then answers 409 version_accepted and writes nothing", async () => {
    const { projectId, a1, opt2 } = await twoOptions();
    // Hold evidence so the acceptance stops after its checks, before its evidence row.
    const holder = await side();
    await holder.query("begin");
    await holder.query("lock table evidence in share mode");
    const acc = accept(w, w.ownerA, a1);
    await lockWaiters(1, "relation");
    const prep = prepare(w, w.ownerA, projectId, { pricing: CASH, optionId: opt2, expectedHeadVersionId: null, idempotencyKey: key("race-prep") });
    const first = await settlesOrWaits(prep);
    await holder.query("commit");
    await holder.end();
    const [a, p] = await Promise.all([acc, prep]);
    expect(first).toBe("waits");
    expect(a.status).toBe(200);
    expect([p.status, p.body.error]).toEqual([409, "version_accepted"]);
    expect((await w.pool.query("select count(*)::int as n from estimate_version where option_id = $1", [opt2])).rows[0].n).toBe(0);
  });

  it("F16: two options accepted at once give one 200 and one 409 another_version_accepted, never 'duplicate'", async () => {
    const { projectId, a1, opt2 } = await twoOptions();
    const b1 = await prepared(w, w.ownerA, projectId, { pricing: CASH, optionId: opt2, expectedHeadVersionId: null });
    await approved(w, w.ownerA, b1.version.id);
    const holder = await side();
    await holder.query("begin");
    await holder.query("lock table evidence in share mode");
    const runs = [accept(w, w.ownerA, a1), accept(w, w.ownerA, b1.version.id)];
    await lockWaiters(2, "any");
    await holder.query("commit");
    await holder.end();
    const results = await Promise.all(runs);
    const codes = results.map((r) => [r.status, r.status === 200 ? r.body.version.state : r.body.error]).sort((x, y) => Number(x[0]) - Number(y[0]));
    expect(codes).toEqual([
      [200, "accepted"],
      [409, "another_version_accepted"],
    ]);
    expect((await w.pool.query("select count(*)::int as n from evidence e join estimate_version v on v.id::text = e.subject_id where v.project_id = $1", [projectId])).rows[0].n).toBe(1);
  });

  it("F3: in raw SQL, an approval waits for an uncommitted successor and is then refused (RT409 superseded)", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v1 = (await prepared(w, w.ownerA, built.projectId, { pricing: CASH })).version.id as string;
    const t2 = await appTx();
    const t1 = await appTx();
    try {
      await copyVersion(t2, v1, { number: 2, supersedes_id: v1, idempotency_key: key("raw-v2") });
      const { rows } = await rawDocument(t1, v1);
      const approving = errorOf(rawApprove(t1, v1, rows[0]!.sha256));
      const first = await settlesOrWaits(approving);
      await t2.query("commit");
      const e = await approving;
      expect(first).toBe("waits");
      expect(e?.code).toBe("RT409");
      expect(e?.message).toMatch(/^superseded: /);
    } finally {
      await t1.query("rollback").catch(() => undefined);
      await t2.query("rollback").catch(() => undefined);
      await Promise.all([t1.end(), t2.end()]);
    }
    expect(await stateOf(v1)).toBe("draft");
  });

  it.each(["repeatable read", "serializable"])("F3: refuses to prepare, approve or accept under %s isolation (42501), whose snapshot no lock refreshes", async (isolation) => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const draft = (await prepared(w, w.ownerA, built.projectId, { pricing: CASH })).version.id as string;
    const tryIn = async (fn: (c: pg.Client) => Promise<unknown>) => {
      const c = await appTx(isolation);
      try {
        return await errorOf(fn(c));
      } finally {
        await c.query("rollback");
        await c.end();
      }
    };
    const approveErr = await tryIn(async (c) => rawApprove(c, draft, (await rawDocument(c, draft)).rows[0]!.sha256));
    expect(approveErr?.code).toBe("42501");
    expect(approveErr?.message).toMatch(/READ COMMITTED/);
    const insertErr = await tryIn((c) => copyVersion(c, draft, { number: 2, supersedes_id: draft, idempotency_key: key("raw-v2") }));
    expect(insertErr?.code).toBe("42501");
    const ok = await approved(w, w.ownerA, draft);
    const acceptErr = await tryIn((c) => rawAccept(c, draft, ok.documentSha256));
    expect(acceptErr?.code).toBe("42501");
    expect(await stateOf(draft)).toBe("approved");
    // Under READ COMMITTED the same acceptance passes, so the refusal above is the isolation alone.
    const rc = await appTx();
    try {
      expect(await errorOf(rawAccept(rc, draft, ok.documentSha256))).toBeNull();
    } finally {
      await rc.query("rollback");
      await rc.end();
    }
  });
});
