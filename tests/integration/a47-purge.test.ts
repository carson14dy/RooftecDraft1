import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PURGE_CONTACT_REFS, PURGE_EMPTIED, PURGE_REASONS, referencingKeys } from "../../server/index-delete";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A47 T3: delete for good. The guard refuses by default (every key onto project, read from pg_constraint); the database function
// index_purge_project (074) deletes only the draft and log rows and the project, and the app role has no DELETE of its own.
// Rows that only have to exist are made as the owner with foreign-key triggers off (session_replication_role = replica). Synthetic.

describe.skipIf(!hasDatabase)("A47: delete for good", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  const k = () => `a47-${randomUUID()}`;
  const post = (m: Member | null, path: string, b?: unknown) => w.request(m, "POST", path, b);
  const purge = (m: Member | null, id: string, b: Record<string, unknown> = {}) => post(m, `/api/index/jobs/${id}/purge`, { idempotencyKey: k(), ...b });
  const numberOf = async (id: string) => `P-${(await w.pool.query("select job_number from project where id = $1", [id])).rows[0].job_number}`;
  const exists = async (id: string) => (await w.pool.query("select 1 from project where id = $1", [id])).rowCount === 1;
  let n = 0;
  // This world is private: the CHECKs of a table that only needs a row to exist are dropped once, so a dummy row can be made.
  const relaxed = new Set<string>();
  const relax = async (table: string) => {
    if (relaxed.has(table)) return;
    relaxed.add(table);
    const { rows } = await w.pool.query<{ conname: string }>("select conname from pg_constraint where conrelid = $1::regclass and contype = 'c'", [table]);
    for (const r of rows) await w.pool.query(`alter table ${table} drop constraint ${JSON.stringify(r.conname)}`);
  };
  /** A job, retired and deleted by the Owner. */
  const deleted = async (address = `48${++n} Purge Ln`) => {
    const p = await newProject(w, w.ownerA, address);
    const revision = (await w.pool.query("select revision from project where id = $1", [p.projectId])).rows[0].revision;
    expect((await post(w.ownerA, `/api/projects/${p.projectId}/retire`, { reason: "no_response", revision })).status).toBe(200);
    expect((await post(w.ownerA, `/api/index/jobs/${p.projectId}/delete`, { idempotencyKey: k() })).status).toBe(201);
    return p;
  };
  /** A minimal row in `table` pointing at the job through `column`; every other required column gets a dummy value. */
  // Columns whose checks refuse the seed's generic text (migration 140's studio_import): fixed values that fit them.
  const TABLE_SEED: Record<string, Record<string, string>> = {
    studio_import: { sha256: "repeat('ab', 32)", studio_format: "'rooftec-studio-project'", house_source: "'glb'" },
  };
  const seed = async (table: string, column: string, projectId: string, extra: Record<string, string> = {}, propertyOf = projectId) => {
    extra = { ...TABLE_SEED[table], ...extra };
    await relax(table);
    const client = await w.pool.connect();
    try {
      await client.query("begin");
      await client.query("set local session_replication_role = replica");
      const prop = (await client.query("select property_id from project where id = $1", [propertyOf])).rows[0].property_id;
      // created_by defaults to the signed-in user, which a seed has none of: it is seeded like any other required column.
      const { rows } = await client.query<{ name: string; ft: string; typtype: string; oid: number }>(
        `select quote_ident(a.attname) as name, format_type(a.atttypid, a.atttypmod) as ft, t.typtype, a.atttypid::int as oid
           from pg_attribute a join pg_type t on t.oid = a.atttypid
          where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''
            and (a.attnotnull and (not a.atthasdef or a.attname in ('created_by', 'imported_by')) or a.attname = $2)`,
        [table, column.replace(/"/g, "")],
      );
      const cols: string[] = [];
      const vals: string[] = [];
      for (const r of rows) {
        let v: string;
        if (r.name === column) v = `'${projectId}'`;
        else if (extra[r.name] !== undefined) v = extra[r.name]!;
        else if (r.name === "company_id") v = `'${w.companyA}'`;
        else if (r.name === "property_id") v = `'${prop}'`;
        else if (r.typtype === "e") v = `'${(await client.query("select enumlabel from pg_enum where enumtypid = $1 order by enumsortorder limit 1", [r.oid])).rows[0].enumlabel}'`;
        else if (r.ft === "uuid") v = "gen_random_uuid()";
        else if (r.ft === "text" || r.ft.startsWith("character")) v = "'x' || left(gen_random_uuid()::text, 8)";
        else if (/^(integer|bigint|smallint|numeric)/.test(r.ft)) v = "1";
        else if (r.ft === "boolean") v = "false";
        else if (r.ft.startsWith("timestamp")) v = "now()";
        else if (r.ft === "date") v = "current_date";
        else if (r.ft === "jsonb" || r.ft === "json") v = "'{}'";
        else if (r.ft === "bytea") v = "decode(repeat('ab', 32), 'hex')";
        else if (r.ft.endsWith("[]")) v = "'{}'";
        else throw new Error(`seed ${table}: no value for ${r.name} ${r.ft}`);
        cols.push(r.name);
        vals.push(v);
      }
      await client.query(`insert into ${table} (${cols.join(", ")}) values (${vals.join(", ")})`);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw new Error(`seed ${table}.${column}: ${(e as Error).message}`);
    } finally {
      client.release();
    }
  };
  const rowsOf = async (table: string, id: string) => (await w.pool.query(`select count(*)::int as n from ${table} where project_id = $1`, [id])).rows[0].n as number;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("every table with a key onto project, or onto project_contact, is classified: a new one fails here until someone decides", async () => {
    const c = await w.pool.connect();
    try {
      const onProject = (await referencingKeys(c, "project")).map((r) => r.table);
      const onContact = (await referencingKeys(c, "project_contact")).map((r) => r.table);
      expect(onProject.length).toBeGreaterThan(30);
      expect(onProject.filter((t) => !(PURGE_EMPTIED as readonly string[]).includes(t) && !(t in PURGE_REASONS))).toEqual([]);
      expect(onContact.filter((t) => !(t in PURGE_CONTACT_REFS))).toEqual([]);
      // No stale entries either, and nothing is both emptied and refused.
      const known = new Set(onProject);
      expect([...PURGE_EMPTIED, ...Object.keys(PURGE_REASONS)].filter((t) => !known.has(t))).toEqual([]);
      expect(Object.keys(PURGE_REASONS).filter((t) => (PURGE_EMPTIED as readonly string[]).includes(t))).toEqual([]);
      expect(Object.keys(PURGE_CONTACT_REFS).filter((t) => !new Set(onContact).has(t))).toEqual([]);
    } finally {
      c.release();
    }
  });

  const refusals: Array<[string, string, string]> = Object.keys(PURGE_REASONS).flatMap((t) => (t === "project" ? [] : [[t, "", PURGE_REASONS[t]!] as [string, string, string]]));
  it.each(refusals)("a row in %s refuses the purge with its reason", async (table, _c, reason) => {
    const c = await w.pool.connect();
    let columns: string[];
    try {
      columns = (await referencingKeys(c, "project")).filter((r) => r.table === table).map((r) => r.column);
    } finally {
      c.release();
    }
    for (const column of columns) {
      const { projectId } = await deleted();
      await seed(table, column, projectId);
      const r = await purge(w.ownerA, projectId, { jobNumber: await numberOf(projectId) });
      expect([r.status, r.body.error], `${table}.${column} ${JSON.stringify(r.body)}`).toEqual([409, "purge_refused"]);
      expect(r.body.reasons).toEqual([reason]);
      expect(await exists(projectId)).toBe(true);
      expect(await rowsOf("project_step_entered", projectId)).toBeGreaterThan(0);
    }
  });

  it("names the reasons the brief lists", () => {
    const words = new Set(Object.values(PURGE_REASONS));
    for (const r of ["a quote", "an agreement", "a payment", "a photo", "a delivery", "a recorded outcome", "a change order or work order", "a material order", "a General contractor assignment", "a repeat or callback job", "other records"]) expect(words.has(r), r).toBe(true);
  });

  it("another job's repeat_of or callback_of_project_id pointing at it refuses, and its own self-link does not", async () => {
    for (const column of ["repeat_of", "callback_of_project_id"]) {
      const target = await deleted();
      const other = await newProject(w, w.ownerA, `49${++n} Repeat Ln`);
      const client = await w.pool.connect();
      try {
        await client.query("begin");
        await client.query("set local session_replication_role = replica");
        await client.query(`update project set ${column} = $2 ${column === "callback_of_project_id" ? ", callback_of_version_id = gen_random_uuid()" : ""} where id = $1`, [other.projectId, target.projectId]);
        await client.query("commit");
      } finally {
        await client.query("rollback").catch(() => undefined);
        client.release();
      }
      const r = await purge(w.ownerA, target.projectId, { jobNumber: await numberOf(target.projectId) });
      expect([r.status, r.body.error, r.body.reasons], column).toEqual([409, "purge_refused", ["a repeat or callback job"]]);
    }
  });

  it("a contact that something else points at refuses; a contact nothing points at is emptied", async () => {
    const used = await deleted();
    await seed("project_contact", "project_id", used.projectId);
    const contactId = (await w.pool.query("select id from project_contact where project_id = $1", [used.projectId])).rows[0].id;
    // agreement_signer has a key onto the contact; any job column it has is left a dummy, so only the contact link can refuse.
    await seed("agreement_signer", "project_contact_id", contactId, {}, used.projectId);
    const r = await purge(w.ownerA, used.projectId, { jobNumber: await numberOf(used.projectId) });
    expect([r.status, r.body.error, r.body.reasons]).toEqual([409, "purge_refused", ["an agreement"]]);
    // The refusal says what to do and that the job stays restorable (Gates 3: it stays a refusal; signed papers are never removed).
    expect(r.body.message).toBe("This job stays on file because it has an agreement. It stays deleted and out of every list, and can still be restored.");
    expect(await rowsOf("project_contact", used.projectId)).toBe(1);
  });

  it("a clean purge: the note is kept in the audit, the draft and log rows go, the job is gone, its P-number is never issued again", async () => {
    const { projectId } = await deleted();
    await seed("project_stage_status", "project_id", projectId);
    await seed("project_contact", "project_id", projectId);
    const jobNumber = await numberOf(projectId);
    const before = (await w.pool.query("select last_number from job_counter where company_id = $1", [w.companyA])).rows[0].last_number;
    await seed("project_lead_type", "project_id", projectId);
    for (const t of ["project_stage_status", "project_contact", "project_step_entered", "project_lead_type"]) expect(await rowsOf(t, projectId), t).toBeGreaterThan(0);

    const r = await purge(w.ownerA, projectId, { jobNumber: ` ${jobNumber.toLowerCase()} `, note: "Entered twice by mistake" });
    expect([r.status, r.body], JSON.stringify(r.body)).toEqual([201, { replayed: false, purged: true, jobNumber }]);
    expect(await exists(projectId)).toBe(false);
    for (const t of ["project_stage_status", "project_contact", "project_step_entered", "project_lead_type"]) expect(await rowsOf(t, projectId), t).toBe(0);

    // The audit trigger kept the deleted row, with the note, the actor and the company.
    const audit = (await w.pool.query("select company_id, actor_user_id, before->>'delete_note' as note, before->>'job_number' as num from audit_event where table_name = 'project' and action = 'delete' and record_id = $1", [projectId])).rows;
    expect(audit).toEqual([{ company_id: w.companyA, actor_user_id: w.ownerA.userId, note: "Entered twice by mistake", num: jobNumber.slice(2) }]);
    // The note went in first, as its own audited update.
    const noted = (await w.pool.query("select count(*)::int as n from audit_event where table_name = 'project' and action = 'update' and record_id = $1 and after->>'delete_note' = 'Entered twice by mistake'", [projectId])).rows[0].n;
    expect(noted).toBe(1);

    // The counter never goes back: the next job gets a higher number than the purged one.
    expect((await w.pool.query("select last_number from job_counter where company_id = $1", [w.companyA])).rows[0].last_number).toBe(before);
    const next = await newProject(w, w.ownerA, "499 After Purge Ln");
    const nextNumber = (await w.pool.query("select job_number from project where id = $1", [next.projectId])).rows[0].job_number;
    expect(nextNumber).toBeGreaterThan(before);
    expect(`P-${nextNumber}`).not.toBe(jobNumber);
  });

  it("the wrong P-number, a missing one, a job not deleted, an open job and a missing job are refused", async () => {
    const { projectId } = await deleted();
    const wrong = await purge(w.ownerA, projectId, { jobNumber: "P-1" });
    expect([wrong.status, wrong.body.error]).toEqual([409, "job_number_mismatch"]);
    expect((await purge(w.ownerA, projectId)).status).toBe(400);
    expect((await purge(w.ownerA, projectId, { jobNumber: 1001 })).status).toBe(400);
    expect(await exists(projectId)).toBe(true);

    const restored = await deleted();
    expect((await post(w.ownerA, `/api/index/jobs/${restored.projectId}/restore`, { idempotencyKey: k() })).status).toBe(201);
    const notDeleted = await purge(w.ownerA, restored.projectId, { jobNumber: await numberOf(restored.projectId) });
    expect([notDeleted.status, notDeleted.body.error]).toEqual([409, "not_deleted"]);
    const open = await newProject(w, w.ownerA, "498 Open Ln");
    expect((await purge(w.ownerA, open.projectId, { jobNumber: await numberOf(open.projectId) })).body.error).toBe("not_deleted");
    expect((await purge(w.ownerA, randomUUID(), { jobNumber: "P-1001" })).status).toBe(404);
    expect(await exists(restored.projectId)).toBe(true);
  });

  it("role matrix: only the Owner or an Admin; nobody signed out; another company's Owner gets 404", async () => {
    const { projectId } = await deleted();
    const jobNumber = await numberOf(projectId);
    for (const m of [pm, w.estimatorA, gc, w.crewA]) expect((await purge(m, projectId, { jobNumber })).status, m.email).toBe(403);
    expect((await purge(null, projectId, { jobNumber })).status).toBe(401);
    expect((await purge(w.ownerB, projectId, { jobNumber })).status).toBe(404);
    expect(await exists(projectId)).toBe(true);
    expect((await purge(w.ownerA, projectId, { jobNumber })).status).toBe(201);
  });

  it("a repeat press answers after the row is gone; the same key for another request is refused", async () => {
    const { projectId } = await deleted();
    const jobNumber = await numberOf(projectId);
    const key = k();
    const first = await post(w.ownerA, `/api/index/jobs/${projectId}/purge`, { idempotencyKey: key, jobNumber, note: "x" });
    const again = await post(w.ownerA, `/api/index/jobs/${projectId}/purge`, { idempotencyKey: key, jobNumber, note: "x" });
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body).toEqual({ replayed: true, purged: true, jobNumber });
    expect(await exists(projectId)).toBe(false);
    expect((await post(w.ownerA, `/api/index/jobs/${projectId}/purge`, { idempotencyKey: key, jobNumber, note: "other" })).body.error).toBe("key_reused");
    // A new key on the gone job is a plain 404.
    expect((await purge(w.ownerA, projectId, { jobNumber })).status).toBe(404);
  });

  it("a repeat of a delete or a restore key after the job was purged replays with no job, not a 500", async () => {
    const p = await newProject(w, w.ownerA, "487 Replay Ln");
    const revision = (await w.pool.query("select revision from project where id = $1", [p.projectId])).rows[0].revision;
    expect((await post(w.ownerA, `/api/projects/${p.projectId}/retire`, { reason: "no_response", revision })).status).toBe(200);
    const [kd, kr, kd2] = [k(), k(), k()];
    expect((await post(w.ownerA, `/api/index/jobs/${p.projectId}/delete`, { idempotencyKey: kd })).status).toBe(201);
    expect((await post(w.ownerA, `/api/index/jobs/${p.projectId}/restore`, { idempotencyKey: kr })).status).toBe(201);
    expect((await post(w.ownerA, `/api/index/jobs/${p.projectId}/delete`, { idempotencyKey: kd2 })).status).toBe(201);
    expect((await purge(w.ownerA, p.projectId, { jobNumber: await numberOf(p.projectId) })).status).toBe(201);
    expect(await exists(p.projectId)).toBe(false);
    for (const [path, key] of [["delete", kd], ["restore", kr]] as const) {
      const again = await post(w.ownerA, `/api/index/jobs/${p.projectId}/${path}`, { idempotencyKey: key });
      expect([again.status, again.body], path).toEqual([200, { replayed: true, job: null }]);
    }
  });

  it("a deleted job's photo, job document and payment document answer 404 by id to everyone but the Owner or an Admin", async () => {
    const { projectId } = await deleted();
    await seed("photo", "project_id", projectId);
    await seed("job_document", "project_id", projectId);
    await seed("payment_document", "project_id", projectId);
    const ids = {
      photos: (await w.pool.query("select id from photo where project_id = $1", [projectId])).rows[0].id,
      "job-documents": (await w.pool.query("select id from job_document where project_id = $1", [projectId])).rows[0].id,
      "payment-documents": (await w.pool.query("select id from payment_document where project_id = $1", [projectId])).rows[0].id,
    };
    const paths = [`/api/photos/${ids.photos}`, `/api/photos/${ids.photos}/original`, `/api/job-documents/${ids["job-documents"]}`, `/api/payment-documents/${ids["payment-documents"]}/pdf`];
    // Live first (restored): what each role gets there. Then deleted again: every role that could reach it now gets 404, the Owner does not.
    expect((await post(w.ownerA, `/api/index/jobs/${projectId}/restore`, { idempotencyKey: k() })).status).toBe(201);
    const roles = [pm, gc, w.estimatorA, w.crewA];
    const live = new Map<string, number>();
    for (const path of paths) for (const m of roles) live.set(`${m.email} ${path}`, (await w.request(m, "GET", path)).status);
    expect((await post(w.ownerA, `/api/index/jobs/${projectId}/delete`, { idempotencyKey: k() })).status).toBe(201);
    // (A photo's status is already 404 to a role that did not capture it, and a payment document's PDF is Owner/Admin only today; the guard covers them if that changes.)
    let total = 0;
    for (const path of paths) {
      const reached = roles.filter((m) => ![401, 403, 404].includes(live.get(`${m.email} ${path}`)!));
      total += reached.length;
      for (const m of reached) expect((await w.request(m, "GET", path)).status, `${m.email} ${path}`).toBe(404);
      expect((await w.request(w.ownerA, "GET", path)).status, `owner ${path}`).not.toBe(404);
    }
    expect(total).toBeGreaterThanOrEqual(2); // the General contractor reaches a photo's original and a job document; the rest are Owner/Admin only today, and stay guarded
  });

  describe("the database function, called as the app role without the route", () => {
    const call = (m: Member, id: string, note: string | null = null) => asMember(w, m, (c) => c.query("select index_purge_project($1, $2)", [id, note]));

    it("refuses a job with a recorded outcome or a photo, and nothing is deleted", async () => {
      for (const [table, column] of [["encounter_outcome", "project_id"], ["photo", "project_id"]] as const) {
        const { projectId } = await deleted();
        await seed(table, column, projectId);
        await seed("project_lead_type", "project_id", projectId);
        await expect(call(w.ownerA, projectId), table).rejects.toMatchObject({ code: "23503" });
        expect(await exists(projectId)).toBe(true);
        expect(await rowsOf("project_step_entered", projectId)).toBeGreaterThan(0);
        expect(await rowsOf("project_lead_type", projectId)).toBeGreaterThan(0);
      }
    });

    it("refuses a job that is not deleted, and another company's job", async () => {
      const open = await newProject(w, w.ownerA, "497 Open Ln");
      await expect(call(w.ownerA, open.projectId)).rejects.toMatchObject({ code: "55000" });
      const { projectId } = await deleted();
      await expect(call(w.ownerB, projectId)).rejects.toMatchObject({ code: "P0002" });
      await expect(call(w.ownerA, randomUUID())).rejects.toMatchObject({ code: "P0002" });
      expect(await exists(open.projectId)).toBe(true);
      expect(await exists(projectId)).toBe(true);
    });

    it("purges a clean deleted job, and the app role still cannot delete anything itself", async () => {
      const { projectId } = await deleted();
      await expect(asMember(w, w.ownerA, (c) => c.query("delete from project where id = $1", [projectId]))).rejects.toThrow(/permission denied/);
      await expect(asMember(w, w.ownerA, (c) => c.query("delete from project_stage_status where project_id = $1", [projectId]))).rejects.toThrow(/permission denied/);
      await call(w.ownerA, projectId, "direct");
      expect(await exists(projectId)).toBe(false);
    });

    it("a hand-set flag lets the app role delete no log row", async () => {
      const { projectId } = await deleted();
      for (const t of ["project_step_entered", "project_lead_type"]) {
        await expect(
          asMember(w, w.ownerA, async (c) => {
            await c.query("select set_config('rooftec_purge.project', $1, true)", [projectId]);
            await c.query(`delete from ${t} where project_id = $1`, [projectId]);
          }),
          t,
        ).rejects.toThrow(/permission denied/);
      }
      expect(await rowsOf("project_step_entered", projectId)).toBeGreaterThan(0);
    });

    it("the log tables' trigger allows a delete only with the flag naming a deleted job; update and truncate stay refused; other tables keep append_only", async () => {
      const gone = await deleted();
      const open = await newProject(w, w.ownerA, "496 Open Ln");
      await seed("project_lead_type", "project_id", gone.projectId);
      await seed("project_lead_type", "project_id", open.projectId);
      const attempt = async (sql: string, flag: string | null) => {
        const c = await w.pool.connect();
        try {
          await c.query("begin");
          if (flag) await c.query("select set_config('rooftec_purge.project', $1, true)", [flag]);
          await c.query(sql);
          await c.query("commit");
        } finally {
          await c.query("rollback").catch(() => undefined);
          c.release();
        }
      };
      for (const t of ["project_step_entered", "project_lead_type"]) {
        const del = (id: string) => `delete from ${t} where project_id = '${id}'`;
        await expect(attempt(del(gone.projectId), null), `${t} no flag`).rejects.toThrow(/append-only/);
        await expect(attempt(del(gone.projectId), open.projectId), `${t} other job's flag`).rejects.toThrow(/append-only/);
        await expect(attempt(del(open.projectId), open.projectId), `${t} job not deleted`).rejects.toThrow(/append-only/);
        await expect(attempt(`update ${t} set company_id = company_id where project_id = '${gone.projectId}'`, gone.projectId), `${t} update`).rejects.toThrow(/append-only/);
        await expect(attempt(`truncate ${t}`, gone.projectId), `${t} truncate`).rejects.toThrow(/append-only/);
        await attempt(del(gone.projectId), gone.projectId);
        expect(await rowsOf(t, gone.projectId)).toBe(0);
      }
      const other = (await w.pool.query("select tgrelid::regclass::text as t from pg_trigger where tgname like '%append\\_only' and tgfoid = 'append_only()'::regprocedure and tgrelid::regclass::text in ('project_step_entered', 'project_lead_type')")).rows;
      expect(other).toEqual([]);
      const count = (await w.pool.query("select count(*)::int as n from pg_trigger where tgfoid = 'append_only()'::regprocedure")).rows[0].n;
      expect(count).toBeGreaterThan(10);
    });
  });
});
