import { randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// Migration 310 (sample job, T1): the tag, the job numbers, the deletion bypass, sample_purge() and the send guards, tested in SQL.
// Rows that only have to exist are made as the owner with foreign-key triggers off (session_replication_role = replica); the guards under
// test are switched to ENABLE ALWAYS so they still fire there. Everything is synthetic.

describe.skipIf(!hasDatabase)("310: sample records", () => {
  let w: World;
  let n = 0;
  const A = () => w.companyA;

  // ---------- helpers ----------
  const relaxed = new Set<string>();
  const relax = async (table: string) => {
    if (relaxed.has(table)) return;
    relaxed.add(table);
    const { rows } = await w.pool.query<{ conname: string }>("select conname from pg_constraint where conrelid = $1::regclass and contype = 'c'", [table]);
    for (const r of rows) await w.pool.query(`alter table ${table} drop constraint ${JSON.stringify(r.conname)}`);
  };

  /** One row in `table` with every required column dummied, `overrides` (raw SQL) on top. Returns its id. */
  const seed = async (table: string, overrides: Record<string, string>): Promise<string> => {
    await relax(table);
    const client = await w.pool.connect();
    try {
      await client.query("begin");
      await client.query("set local session_replication_role = replica");
      const { rows } = await client.query<{ name: string; ft: string; typtype: string; oid: number }>(
        `select quote_ident(a.attname) as name, format_type(a.atttypid, a.atttypmod) as ft, t.typtype, a.atttypid::int as oid
           from pg_attribute a join pg_type t on t.oid = a.atttypid
          where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''
            and ((a.attnotnull and not a.atthasdef) or a.attname = any ($2))`,
        [table, Object.keys(overrides)],
      );
      const cols: string[] = [];
      const vals: string[] = [];
      for (const r of rows) {
        let v: string;
        if (overrides[r.name] !== undefined) v = overrides[r.name]!;
        else if (r.name === "company_id") v = `'${A()}'`;
        else if (r.typtype === "e") v = `'${(await client.query("select enumlabel from pg_enum where enumtypid = $1 order by enumsortorder limit 1", [r.oid])).rows[0].enumlabel}'`;
        else if (r.ft === "uuid") v = "gen_random_uuid()";
        else if (r.ft === "text" || r.ft.startsWith("character")) v = "'x' || left(gen_random_uuid()::text, 8)";
        else if (/^(integer|bigint|smallint|numeric)/.test(r.ft)) v = "1";
        else if (r.ft === "boolean") v = "false";
        else if (r.ft.startsWith("timestamp")) v = "now()";
        else if (r.ft === "date") v = "current_date";
        else if (r.ft === "jsonb" || r.ft === "json") v = "'[]'::jsonb";
        else if (r.ft === "bytea") v = "decode(repeat('ab', 32), 'hex')";
        else if (r.ft.endsWith("[]")) v = "'{}'";
        else throw new Error(`seed ${table}: no value for ${r.name} ${r.ft}`);
        cols.push(r.name);
        vals.push(v);
      }
      const { rows: made } = await client.query(`insert into ${table} (${cols.join(", ")}) values (${vals.join(", ")}) returning id`);
      await client.query("commit");
      return made[0].id as string;
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw new Error(`seed ${table}: ${(e as Error).message}`);
    } finally {
      client.release();
    }
  };

  /** Runs `fn` as the owner in one transaction, with rooftec_sample.add on or not. */
  const asOwnerPool = async <T>(sample: boolean, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      if (sample) await c.query("select set_config('rooftec_sample.add', 'on', true)");
      if (sample) await c.query("select set_config('rooftec_sample.company', $1, true)", [A()]); // migration 311: a sample storm names its company
      const r = await fn(c);
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };

  interface Job {
    propertyId: string;
    contactId: string;
    projectId: string;
  }
  /** A property, a contact and a project, made as one transaction; the tag comes from rooftec_sample.add. */
  const makeJob = (sample: boolean, company = A(), user = () => w.ownerA.userId): Promise<Job> =>
    asOwnerPool(sample, async (c) => {
      const k = ++n;
      const prop = (await c.query("insert into property (company_id, address_line, normalized_address) values ($1, $2, $3) returning id", [company, `${k} Sample Test Ln`, `${k} sample test ln`])).rows[0].id;
      const contact = (await c.query("insert into contact (company_id, name) values ($1, $2) returning id", [company, `Sam Sample ${k}`])).rows[0].id;
      const project = (
        await c.query(
          `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due)
           values ($1, $2, 'replacement', $3, 'phone_call', $4, 'Measure the roof', '2026-12-20') returning id`,
          [company, prop, `sample-test-${randomUUID()}`, user()],
        )
      ).rows[0].id;
      return { propertyId: prop, contactId: contact, projectId: project };
    });

  const flag = async (table: string, id: string) => (await w.pool.query(`select sample from ${table} where id = $1`, [id])).rows[0].sample as boolean;
  const numberOf = async (id: string) => (await w.pool.query("select job_number from project where id = $1", [id])).rows[0].job_number as number;
  const lit = (s: string) => `'${s}'`;

  const asApp = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const codeOf = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return e as { code?: string; message: string };
    }
  };

  /** Every public table's row count and a hash of its rows, from the catalog (audit_event and the PostGIS reference table apart). */
  const snapshot = async () => {
    const { rows } = await w.pool.query<{ t: string }>("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys') order by 1");
    const out: Record<string, string> = {};
    for (const { t } of rows) {
      const r = await w.pool.query(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`);
      out[t] = `${r.rows[0].n}:${r.rows[0].h}`;
    }
    return out;
  };
  const auditCount = async () => (await w.pool.query("select count(*)::int as n from audit_event")).rows[0].n as number;
  const audit = (table: string, id: string, company = A()) =>
    w.pool.query("insert into audit_event (company_id, action, table_name, record_id, after) values ($1, 'insert', $2, $3, '{}')", [company, table, id]);

  const stormSql = `insert into storm_report (source, source_key, kind, occurred_at, magnitude, unit, location, preliminary, state, region_key)
                    values ('spc_daily', $1, 'hail', now(), 1.5, 'in', 'POINT(-114.002366 46.861041)'::geography, true, 'MT', 'us-mt-missoula') returning id`;

  beforeAll(async () => {
    w = await createWorld();
    // The send-guard tables are written below with every other trigger off: the sample guard alone stays on.
    for (const t of ["delivery", "signed_link", "review_request"]) await w.pool.query(`alter table ${t} enable always trigger a00_sample_no_send`);
  }, 120_000);
  afterAll(async () => w?.close());

  // ---------- the tag ----------
  it("inserts with rooftec_sample.add on are sample; without it they are not; a supplied value is ignored", async () => {
    const real = await makeJob(false);
    const sample = await makeJob(true);
    for (const [t, id] of [["project", real.projectId], ["property", real.propertyId], ["contact", real.contactId]] as const) expect(await flag(t, id), t).toBe(false);
    for (const [t, id] of [["project", sample.projectId], ["property", sample.propertyId], ["contact", sample.contactId]] as const) expect(await flag(t, id), t).toBe(true);

    const forced = await asOwnerPool(true, async (c) => (await c.query("insert into contact (company_id, name, sample) values ($1, 'Forced', false) returning id, sample", [A()])).rows[0]);
    expect(forced.sample).toBe(true);
    const ignored = await asOwnerPool(false, async (c) => (await c.query("insert into contact (company_id, name, sample) values ($1, 'Ignored', true) returning id, sample", [A()])).rows[0]);
    expect(ignored.sample).toBe(false);

    const storm = await asOwnerPool(true, async (c) => (await c.query(stormSql, [`sample-storm-${randomUUID()}`])).rows[0].id);
    expect(await flag("storm_report", storm)).toBe(true);
    const realStorm = await asOwnerPool(false, async (c) => (await c.query(stormSql, [`real-storm-${randomUUID()}`])).rows[0].id);
    expect(await flag("storm_report", realStorm)).toBe(false);
    await w.pool.query("delete from storm_report where id = any ($1)", [[storm, realStorm]]);
  });

  it("the tag never changes: real to sample and sample to real both refuse with sample_fixed, and other updates go through", async () => {
    const real = await makeJob(false);
    const sample = await makeJob(true);
    for (const [t, id, to] of [["project", real.projectId, true], ["property", real.propertyId, true], ["contact", real.contactId, true], ["project", sample.projectId, false], ["contact", sample.contactId, false]] as const) {
      const e = await codeOf(w.pool.query(`update ${t} set sample = $2 where id = $1`, [id, to]));
      expect([t, e?.code, e?.message.startsWith("sample_fixed: ")]).toEqual([t, "RT409", true]);
    }
    expect(await codeOf(w.pool.query("update project set next_action = 'Call back' where id = $1", [sample.projectId]))).toBeNull();
    expect(await flag("project", sample.projectId)).toBe(true);
    expect(await flag("project", real.projectId)).toBe(false);
  });

  // ---------- job numbers ----------
  it("a sample project is numbered from 90001 in its own sequence; the real counter and the next real number are untouched", async () => {
    const counter = async () => (await w.pool.query("select last_number from job_counter where company_id = $1", [A()])).rows[0].last_number as number;
    const real1 = await makeJob(false);
    const before = await counter();
    expect(await numberOf(real1.projectId)).toBe(before);
    const s1 = await makeJob(true);
    const s2 = await makeJob(true);
    const sampleNumbers = (await w.pool.query("select job_number from project where company_id = $1 and sample order by job_number", [A()])).rows.map((r) => r.job_number as number);
    expect(sampleNumbers[0]).toBe(90001);
    expect(await numberOf(s2.projectId)).toBe((await numberOf(s1.projectId)) + 1);
    expect(await counter()).toBe(before);
    const real2 = await makeJob(false);
    expect(await numberOf(real2.projectId)).toBe(before + 1);
    // 040's rule still holds: a number never changes.
    const e = await codeOf(w.pool.query("update project set job_number = job_number + 1 where id = $1", [s1.projectId]));
    expect(e?.code).toBe("42501");
  });

  // ---------- nothing leaves the app ----------
  describe("send guards", () => {
    let real: Job;
    let sample: Job;
    let realVersion: string;
    let sampleVersion: string;
    beforeAll(async () => {
      real = await makeJob(false);
      sample = await makeJob(true);
      realVersion = await seed("estimate_version", { project_id: lit(real.projectId), property_id: lit(real.propertyId) });
      sampleVersion = await seed("estimate_version", { project_id: lit(sample.projectId), property_id: lit(sample.propertyId) });
    });
    const refused = (e: { code?: string; message: string } | null) => [e?.code, e?.message.startsWith("sample_no_send: This is a sample job. Nothing for a sample job leaves the app.")];
    const seedAs = (table: string, job: Job, version: string, extra: Record<string, string> = {}) =>
      seed(table, { project_id: lit(job.projectId), ...(table === "review_request" ? {} : { version_id: lit(version) }), ...extra });

    it.each(["signed_link", "review_request"])("%s: refused for a sample job, allowed for a real one", async (table) => {
      expect(await codeOf(seedAs(table, real, realVersion)), `${table} real`).toBeNull();
      const e = await codeOf(seedAs(table, sample, sampleVersion));
      // seed() wraps the database error in its own text; the words and the code are in the message.
      expect(e?.message, `${table} sample`).toContain("sample_no_send: This is a sample job. Nothing for a sample job leaves the app.");
    });

    it("delivery: a DRAFT may be created for a sample job (a stored paper nothing has handed to anyone); a row past draft is refused, and allowed for a real one", async () => {
      expect(await codeOf(seedAs("delivery", sample, sampleVersion)), "sample draft").toBeNull();
      expect(await codeOf(seedAs("delivery", real, realVersion)), "real draft").toBeNull();
      const queued = { status: "'queued'", approved_by: "gen_random_uuid()", approved_at: "now()" };
      expect(await codeOf(seedAs("delivery", real, realVersion, queued)), "real queued").toBeNull();
      const e = await codeOf(seedAs("delivery", sample, sampleVersion, queued));
      expect(e?.message, "sample queued").toContain("sample_no_send: This is a sample job. Nothing for a sample job leaves the app.");
    });

    it("the refusal is the database's RT409 with the sample_no_send words (what pgError turns into a 409)", async () => {
      await relax("signed_link");
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        const e = await codeOf(c.query(`insert into signed_link (company_id, project_id, version_id) select $1, $2, gen_random_uuid()`, [A(), sample.projectId]));
        expect(refused(e)).toEqual(["RT409", true]);
      } finally {
        await c.query("rollback").catch(() => undefined);
        c.release();
      }
    });

    it("delivery: an update that moves the status past draft is refused for a sample job and allowed for a real one", async () => {
      // A sample delivery can only exist if its guard was off for the insert.
      await w.pool.query("alter table delivery disable trigger a00_sample_no_send");
      const sampleDelivery = await seedAs("delivery", sample, sampleVersion);
      await w.pool.query("alter table delivery enable always trigger a00_sample_no_send");
      const realDelivery = await seedAs("delivery", real, realVersion);
      const move = async (id: string, status: string) => {
        const c = await w.pool.connect();
        try {
          await c.query("begin");
          await c.query("set local session_replication_role = replica");
          await c.query("update delivery set status = $2 where id = $1", [id, status]);
          await c.query("commit");
        } catch (e) {
          await c.query("rollback").catch(() => undefined);
          return e as { code?: string; message: string };
        } finally {
          c.release();
        }
        return null;
      };
      expect(refused(await move(sampleDelivery, "queued"))).toEqual(["RT409", true]);
      expect(refused(await move(sampleDelivery, "sent"))).toEqual(["RT409", true]);
      expect(await move(sampleDelivery, "draft")).toBeNull();
      expect(await move(realDelivery, "queued")).toBeNull();
    });
  });

  // ---------- the app role ----------
  it("rooftec_app has no DELETE of its own, on a root or on an append-only table", async () => {
    const j = await makeJob(true);
    const photo = await seed("photo", { project_id: lit(j.projectId) });
    for (const [t, id] of [["project", j.projectId], ["photo", photo]] as const) {
      const e = await codeOf(asApp((c) => c.query(`delete from ${t} where id = $1`, [id])));
      expect([t, e?.code]).toEqual([t, "42501"]);
    }
    // The owner without the flag meets append_only() as before (and the flag does nothing for the app role: it has no DELETE to use it with).
    const owner = await codeOf(w.pool.query("delete from photo where id = $1", [photo]));
    expect([owner?.code, /append-only/.test(owner?.message ?? "")]).toEqual(["42501", true]);
    const flagged = await codeOf(asApp(async (c) => {
      await c.query("select set_config('rooftec_sample.purge', 'on', true)");
      await c.query("delete from photo where id = $1", [photo]);
    }));
    expect(flagged?.code).toBe("42501");
    expect((await w.pool.query("select 1 from photo where id = $1", [photo])).rowCount).toBe(1);
    await asOwnerPool(false, async (c) => {
      await c.query("select set_config('rooftec_sample.purge', 'on', true)");
      await c.query("delete from photo where id = $1", [photo]);
      await c.query("delete from project where id = $1", [j.projectId]);
      await c.query("delete from property where id = $1", [j.propertyId]);
      await c.query("delete from contact where id = $1", [j.contactId]);
    }).catch(() => undefined);
  });

  // ---------- sample_purge ----------
  it("only rooftec_app may run it", async () => {
    const { rows } = await w.pool.query("select has_function_privilege('rooftec_app', 'sample_purge()', 'execute') as app, has_function_privilege('rooftec_web', 'sample_purge()', 'execute') as web, has_function_privilege('rooftec_auth', 'sample_purge()', 'execute') as auth");
    expect(rows[0]).toEqual({ app: true, web: false, auth: false });
  });

  it("removes the sample job, its descendants (append-only and guarded ones too) and their audit rows; a real job and everything else is untouched", async () => {
    await asApp((c) => c.query("select sample_purge()")); // the sample jobs the tests above left
    await asMember(w, w.ownerB, (c) => c.query("select sample_purge()"));
    // A real job with rows of its own, and another company's sample job.
    const real = await makeJob(false);
    const realVersion = await seed("estimate_version", { project_id: lit(real.projectId), property_id: lit(real.propertyId) });
    await seed("estimate_document", { version_id: lit(realVersion) });
    await seed("project_contact", { project_id: lit(real.projectId), contact_id: lit(real.contactId) });
    const realPhoto = await seed("photo", { project_id: lit(real.projectId) });
    await audit("photo", realPhoto);
    const realStorm = await asOwnerPool(false, async (c) => (await c.query(stormSql, [`real-storm-${randomUUID()}`])).rows[0].id);
    const otherCompany = await makeJob(true, w.companyB, () => w.ownerB.userId);
    const before = await snapshot();
    const auditBefore = await auditCount();
    const removedBefore = (await w.pool.query("select count(*)::int as n from audit_event where table_name = 'sample_job'")).rows[0].n as number;

    // The sample job.
    const s = await makeJob(true);
    const sha = "ab".repeat(32);
    const key = `${A()}/${sha}`;
    const version = await seed("estimate_version", { project_id: lit(s.projectId), property_id: lit(s.propertyId) });
    const doc = await seed("estimate_document", { version_id: lit(version) });
    const photo = await seed("photo", { project_id: lit(s.projectId), sha256: lit(sha), blob_key: lit(key) });
    const point = await seed("contact_point", { contact_id: lit(s.contactId) });
    const link = await seed("project_contact", { project_id: lit(s.projectId), contact_id: lit(s.contactId) });
    const step = await seed("project_step_entered", { project_id: lit(s.projectId) });
    // A sample job cannot hold these rows (the guard refuses them), so the guard is off while they are seeded and back on after.
    const guarded = ["delivery", "signed_link", "review_request"];
    for (const g of guarded) await w.pool.query(`alter table ${g} disable trigger a00_sample_no_send`);
    const review = await seed("review_request", { project_id: lit(s.projectId) });
    const delivery = await seed("delivery", { project_id: lit(s.projectId), version_id: lit(version) });
    const signedLink = await seed("signed_link", { project_id: lit(s.projectId), version_id: lit(version) });
    for (const g of guarded) await w.pool.query(`alter table ${g} enable always trigger a00_sample_no_send`);
    const storm = await asOwnerPool(true, async (c) => (await c.query(stormSql, [`sample-storm-${randomUUID()}`])).rows[0].id);
    const doomed: Array<[string, string]> = [["project", s.projectId], ["property", s.propertyId], ["contact", s.contactId], ["estimate_version", version], ["estimate_document", doc], ["photo", photo], ["contact_point", point], ["project_contact", link], ["project_step_entered", step], ["review_request", review], ["delivery", delivery], ["signed_link", signedLink]];
    for (const [t, id] of doomed.filter(([t]) => !["project", "property", "contact"].includes(t))) await audit(t, id);
    const withAudit = (await w.pool.query("select count(*)::int as n from audit_event where record_id = any ($1)", [doomed.map(([, id]) => id)])).rows[0].n;
    expect(withAudit).toBeGreaterThan(doomed.length - 1); // the project, property and contact rows are audited by their own triggers

    const result = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(result.counts).toMatchObject({ project: 1, property: 1, contact: 1, estimate_version: 1, estimate_document: 1, photo: 1, contact_point: 1, project_contact: 1, project_step_entered: 1, review_request: 1, delivery: 1, signed_link: 1, storm_report: 1 });
    expect(result.blobs).toEqual([{ company_id: A(), sha256: sha, blob_key: key }]);
    expect(result.audit_rows).toBeGreaterThanOrEqual(doomed.length);

    for (const [t, id] of [...doomed, ["storm_report", storm] as [string, string]]) expect((await w.pool.query(`select 1 from ${t} where id = $1`, [id])).rowCount, t).toBe(0);
    // No audit row names a deleted record, and the only new one says the sample job was removed.
    expect((await w.pool.query("select count(*)::int as n from audit_event where record_id = any ($1)", [[...doomed.map(([, id]) => id), storm]])).rows[0].n).toBe(0);
    expect(await auditCount()).toBe(auditBefore + 1);
    const removed = (await w.pool.query("select company_id, actor_user_id, action, before from audit_event where table_name = 'sample_job' order by id desc")).rows;
    expect(removed).toHaveLength(removedBefore + 1);
    expect(removed[0]).toMatchObject({ company_id: A(), actor_user_id: w.ownerA.userId, action: "delete" });
    expect(removed[0].before.counts.project).toBe(1);

    // Everything else is as it was: every table's rows and their hashes, the real job, another company's sample job and the real storm report.
    expect(await snapshot()).toEqual(before);
    expect(await flag("project", otherCompany.projectId)).toBe(true);
    expect((await w.pool.query("select 1 from storm_report where id = $1", [realStorm])).rowCount).toBe(1);

    // A second press finds nothing and writes nothing.
    const again = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(again).toEqual({ counts: {}, blobs: [], audit_rows: 0 });
    expect(await auditCount()).toBe(auditBefore + 1);

    // Another company's Owner removes only their own sample job.
    const b = (await asMember(w, w.ownerB, (c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(b.counts).toMatchObject({ project: 1, property: 1, contact: 1 });
    expect((await w.pool.query("select 1 from project where id = $1", [otherCompany.projectId])).rowCount).toBe(0);
  });

  it("refuses, and deletes nothing, when a real record depends on the sample job", async () => {
    // A real project at a sample property.
    await asApp((c) => c.query("select sample_purge()")); // start clean
    const s = await makeJob(true);
    const realOnSample = await asOwnerPool(false, async (c) =>
      (
        await c.query(
          `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due)
           values ($1, $2, 'repair', $3, 'phone_call', $4, 'x', '2026-12-20') returning id`,
          [A(), s.propertyId, `sample-test-${randomUUID()}`, w.ownerA.userId],
        )
      ).rows[0].id,
    );
    // Migration 311: a project on a sample property inherits the tag, so the real job is staged by turning the tag off with its guard off.
    expect(await flag("project", realOnSample)).toBe(true);
    await w.pool.query("alter table project disable trigger project_sample_fixed");
    await w.pool.query("update project set sample = false where id = $1", [realOnSample]);
    await w.pool.query("alter table project enable trigger project_sample_fixed");
    const e = await codeOf(asApp((c) => c.query("select sample_purge()")));
    expect([e?.code, e?.message.startsWith("sample_purge_refused: ")]).toEqual(["RT409", true]);
    expect(e?.message).toMatch(/^sample_purge_refused: A real job \(job \d+\) is on the sample property; delete or move it first\.$/);
    expect(e?.message).not.toContain(realOnSample);
    expect((await w.pool.query("select 1 from project where id = $1", [s.projectId])).rowCount).toBe(1);
    expect((await w.pool.query("select 1 from property where id = $1", [s.propertyId])).rowCount).toBe(1);
    await w.pool.query("delete from project where id = $1", [realOnSample]);

    // A sample record that points at a real root record (a sample project's person link to a real contact).
    const real = await makeJob(false);
    await seed("project_contact", { project_id: lit(s.projectId), contact_id: lit(real.contactId) });
    const e2 = await codeOf(asApp((c) => c.query("select sample_purge()")));
    expect([e2?.code, e2?.message.startsWith("sample_purge_refused: ")]).toEqual(["RT409", true]);
    expect(e2?.message).toBe(`sample_purge_refused: A real contact (${(await w.pool.query("select name from contact where id = $1", [real.contactId])).rows[0].name}) is on the sample job; delete or move it first.`);
    expect((await w.pool.query("select 1 from project where id = $1", [s.projectId])).rowCount).toBe(1);

    // The sample contact on a real job is named by the job's number.
    await w.pool.query("delete from project_contact where project_id = $1", [s.projectId]);
    const link2 = await seed("project_contact", { project_id: lit(real.projectId), contact_id: lit(s.contactId) });
    const jobNo = (await w.pool.query("select job_number from project where id = $1", [real.projectId])).rows[0].job_number;
    const e3 = await codeOf(asApp((c) => c.query("select sample_purge()")));
    expect([e3?.code, e3?.message]).toEqual(["RT409", `sample_purge_refused: A sample record (project contact) is on a real job (job ${jobNo}); delete or move it first.`]);
    await w.pool.query("delete from project_contact where id = $1", [link2]);

    // With the real link gone the same call succeeds.
    await w.pool.query("delete from project_contact where project_id = $1", [s.projectId]);
    const ok = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(ok.counts.project).toBe(1);
  });
});
