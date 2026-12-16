import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AREA_TAGGED_TABLES } from "../../server/areas";
import { createWorld, hasDatabase, newProject, type World } from "./helpers";

// Gates 3, A2 (settings): lead sources and areas warn, and never stop (Carson, 2026-12-16: "Nothing for the owner should be blocked").
// Every value is synthetic.
const box = (name: string, lon: number, lat: number, extra: Record<string, unknown> = {}) => ({
  name, state: "MT", timeZone: "America/Denver", centre: { lon, lat }, zoom: 11, bbox: [lon - 0.5, lat - 0.25, lon + 0.5, lat + 0.25], ...extra,
});

describe.skipIf(!hasDatabase)("gates 3 A2: lead sources and areas warn, acknowledge, proceed", () => {
  let w: World;
  const del = (id: string, body: unknown = {}) => w.request(w.ownerA, "DELETE", `/api/areas/${id}`, body);
  const patch = (id: string, body: unknown) => w.request(w.ownerA, "PATCH", `/api/areas/${id}`, body);
  const areas = async () => (await w.request(w.ownerA, "GET", "/api/areas")).body.areas as Array<{ id: string; name: string; isDefault: boolean; revision: number; timeZone: string }>;
  const mk = async (b: unknown) => {
    const r = await w.request(w.ownerA, "POST", "/api/areas", b);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.area as { id: string; name: string; revision: number };
  };
  const acks = async (key: string) => (await w.pool.query("select subject_table, subject_id, warning_text from warning_ack where company_id = $1 and warning_key = $2", [w.companyA, key])).rows;

  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => w?.close());

  it("retiring Other warns, writes nothing, then goes through on Acknowledge and is recorded", async () => {
    const list = async () => (await w.request(w.ownerA, "GET", "/api/lead-sources")).body.sources as Array<{ key: string; retired: boolean; revision: number }>;
    const other = (await list()).find((s) => s.key === "other")!;
    const first = await w.request(w.ownerA, "PATCH", "/api/lead-sources/other", { retired: true, revision: other.revision });
    expect([first.status, first.body.error]).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["lead_source.retire_other"]);
    expect(first.body.message).toMatch(/Other is where a lead with no named source goes/);
    expect((await list()).find((s) => s.key === "other")!.retired).toBe(false);
    expect(await acks("lead_source.retire_other")).toEqual([]);

    const fp = first.body.warnings[0].fingerprint as string;
    const done = await w.request(w.ownerA, "PATCH", "/api/lead-sources/other", { retired: true, revision: other.revision, acknowledge: [fp] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.source.retired).toBe(true);
    expect(await acks("lead_source.retire_other")).toHaveLength(1);
    // Restoring it is no warning.
    const back = await w.request(w.ownerA, "PATCH", "/api/lead-sources/other", { retired: false, revision: done.body.source.revision });
    expect(back.status).toBe(200);
    // A label change on Other never warns.
    expect((await w.request(w.ownerA, "PATCH", "/api/lead-sources/other", { label: "Something else", revision: back.body.source.revision })).status).toBe(200);
  });

  it("a time zone change on an area that jobs use warns with the count, then goes through; changed facts ask again", async () => {
    const helena = await mk(box("Helena, MT", -112.039, 46.589));
    const { projectId } = await newProject(w, w.ownerA, "1 Synthetic Zone Way", { lat: 46.589, lng: -112.039 });
    expect((await w.pool.query("select area_id from project where id = $1", [projectId])).rows[0].area_id).toBe(helena.id);

    const r1 = await patch(helena.id, { revision: helena.revision, timeZone: "America/Boise" });
    expect([r1.status, r1.body.error]).toEqual([409, "acknowledge_required"]);
    const warn = r1.body.warnings[0];
    expect(warn.key).toBe("area.zone_change_moves_job_days");
    expect(warn.values).toMatchObject({ projects: 1, to: { timeZone: "America/Boise" } });
    expect(warn.text).toMatch(/deadline days are counted in the area's current time zone/);
    expect((await areas()).find((a) => a.id === helena.id)!.timeZone).toBe("America/Denver");
    expect(await acks("area.zone_change_moves_job_days")).toEqual([]);

    // The facts changed (another zone): a new fingerprint, so the old press does not carry over.
    const r2 = await patch(helena.id, { revision: helena.revision, timeZone: "America/Phoenix", acknowledge: [warn.fingerprint] });
    expect([r2.status, r2.body.error]).toEqual([409, "acknowledge_required"]);

    const ok = await patch(helena.id, { revision: helena.revision, timeZone: "America/Boise", acknowledge: [warn.fingerprint] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.area.timeZone).toBe("America/Boise");
    expect(await acks("area.zone_change_moves_job_days")).toHaveLength(1);
    // The job's days now follow the area's zone, which is what the warning said.
    expect((await w.pool.query("select project_time_zone($1, $2) as z", [w.companyA, projectId])).rows[0].z).toBe("America/Boise");
    // A change nobody uses needs no warning, and neither does a name.
    expect((await patch(helena.id, { revision: ok.body.area.revision, name: "Helena, Montana" })).status).toBe(200);
  });

  it("the only area is kept: no acknowledge, a message to add another area first", async () => {
    const solo = await createWorld();
    try {
      const a = await solo.request(solo.ownerA, "POST", "/api/areas", box("Solo, MT", -110, 46));
      expect(a.status).toBe(201);
      const r = await solo.request(solo.ownerA, "DELETE", `/api/areas/${a.body.area.id}`, {});
      expect([r.status, r.body.error]).toEqual([409, "area_in_use"]);
      expect(r.body.message).toMatch(/Add another area first/);
      expect(r.body.warnings).toBeUndefined();
    } finally {
      await solo.close();
    }
  });

  it("deleting the default with records warns twice, then hands over the default, moves every record in every guarded table, and deletes", async () => {
    const keep = await mk(box("Keep, MT", -105, 45)); // Helena is older, so it is the one that takes over unless the request names Keep
    const gone = await mk(box("Gone, MT", -100, 44));
    const seedAs = async (fn: (c: import("pg").PoolClient) => Promise<void>) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
        await fn(c);
        await c.query("commit");
      } catch (e) {
        await c.query("rollback");
        throw e;
      } finally {
        c.release();
      }
    };
    // Make Gone the default (as the pane's "Set as default" does), then seed records on it.
    expect((await w.request(w.ownerA, "POST", `/api/areas/${gone.id}/default`, {})).status).toBe(200);
    const { projectId, propertyId } = await newProject(w, w.ownerA, "2 Synthetic Move Way", { lat: 44, lng: -100 });
    expect((await w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId])).rows[0].area_id).toBe(gone.id);
    const pinned = (await w.pool.query("select rule_set_key from project where id = $1", [projectId])).rows[0].rule_set_key;
    await w.pool.query("update area set rule_set_key = 'MT' where id = $1 or id = $2", [gone.id, keep.id]); // the areas' rules change after the job was pinned
    await seedAs(async (c) => {
      const sha = "a".repeat(64);
      await c.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values (gen_random_uuid(), $1, $2, 'before_work', $3, now(), 'image/jpeg', 10, $4)`,
        [w.companyA, projectId, w.ownerA.userId, sha],
      );
      await c.query(
        `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
         values ($1, $2, 'receipt', 'blob/mv', $3, 'image/jpeg', 10, $4, $3)`,
        [w.companyA, projectId, sha, randomUUID()],
      );
      await c.query(
        `insert into studio_import (id, company_id, project_id, property_id, blob_key, sha256, byte_size, file_name, studio_format, studio_version, studio_name, house_source, studio_tier, imported_by)
         values (gen_random_uuid(), $1, $2, $3, 'blob/studio', $4, 10, 'house.json', 'rooftec-studio-project', 1, 'Synthetic house', 'preset', 'desk', $5)`,
        [w.companyA, projectId, propertyId, sha, w.ownerA.userId],
      );
      await c.query(
        `insert into job_model_file (company_id, project_id, blob_key, sha256, byte_size, file_name, media_type, attached_by) values ($1, $2, 'blob/m', $3, 100, 'x.png', 'image/png', $4)`,
        [w.companyA, projectId, sha, w.ownerA.userId],
      );
      await c.query("insert into watched_address (company_id, property_id) values ($1, $2)", [w.companyA, propertyId]);
      await c.query("insert into storm_day_notice_sent (company_id, storm_day, watched_count, area_id) values ($1, '2026-06-01', 1, $2), ($1, '2026-06-02', 1, $2), ($1, '2026-06-02', 1, $3)", [w.companyA, gone.id, keep.id]);
      await c.query("insert into territory (company_id, name, area, created_by, area_id) values ($1, 'T1', st_makeenvelope(-100.1, 43.9, -100.0, 44.0, 4326), $2, $3)", [w.companyA, w.ownerA.userId, gone.id]);
      await c.query("insert into territory (company_id, name, area, created_by, area_id) values ($1, 'T2', st_makeenvelope(-100.3, 43.9, -100.2, 44.0, 4326), $2, $3)", [w.companyA, w.ownerA.userId, gone.id]);
      await c.query("update territory set retired_at = now() where name = 'T2' and company_id = $1", [w.companyA]);
      await c.query("insert into city_refresh_run (company_id, layer, started_by, region_key, area_id) select $1, 'permits', $2, region_key, $3 from (select min(key) as region_key from data_region) r", [w.companyA, w.ownerA.userId, gone.id]);
      await c.query("insert into city_tag_change (company_id, permit_number, tag, created_by, area_id) values ($1, 'SYN-MV-1', 'Roof', $2, $3)", [w.companyA, w.ownerA.userId, gone.id]);
      const up = await c.query<{ id: string }>("insert into city_export_upload (company_id, uploaded_by, file_sha256, rows_in_file, matched, unmatched, has_contractor_column, area_id) values ($1, $2, repeat('a', 64), 1, 1, 0, false, $3) returning id", [w.companyA, w.ownerA.userId, gone.id]);
      await c.query("insert into city_permit_export (company_id, upload_id, line, permit_number, source, area_id) values ($1, $2, 1, 'SYN-MV-1', 'synthetic', $3)", [w.companyA, up.rows[0]!.id, gone.id]);
      await c.query(
        `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
         values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint(-100, 44), 4326), st_multi(st_makeenvelope(-100.0001, 43.9999, -99.9999, 44.0001, 4326)), 'synthetic', now())`,
        [randomUUID()],
      );
      await c.query(
        `insert into canvass_event (company_id, building_id, kind, note, idempotency_key, request_sha256, actor, area_id)
         select $1, id, 'note', 'Fence gate sticks.', $2, repeat('a', 64), $3, $4 from building_index where source_id is not null order by seen_at desc limit 1`,
        [w.companyA, randomUUID(), w.ownerA.userId, gone.id],
      );
    });
    const carried = async (id: string) => {
      const out: Record<string, number> = {};
      for (const t of AREA_TAGGED_TABLES) {
        const n = (await w.pool.query(`select count(*)::int as n from ${t} where area_id = $1`, [id])).rows[0].n as number;
        if (n) out[t] = n;
      }
      return out;
    };
    const before = await carried(gone.id);
    for (const t of ["property", "project", "photo", "job_document", "studio_import", "job_model_file", "watched_address", "territory", "city_refresh_run", "city_tag_change", "city_export_upload", "city_permit_export", "storm_day_notice_sent", "canvass_event"]) {
      expect(before[t], `${t} seeded on the area`).toBeGreaterThan(0);
    }
    const keepBefore = await carried(keep.id);

    // Without Acknowledge: both warnings, nothing changes. Helena (made first) is the oldest other area, so it takes over as default; the records follow it.
    const r1 = await del(gone.id);
    expect([r1.status, r1.body.error]).toEqual([409, "acknowledge_required"]);
    const keys = r1.body.warnings.map((x: { key: string }) => x.key);
    expect(keys).toEqual(["area.delete_default", "area.delete_moves_records"]);
    const moves = r1.body.warnings[1];
    expect(moves.values.counts).toEqual(before);
    expect(moves.values.moveToName).toBe("Helena, Montana");
    expect(moves.text).toMatch(/move to Helena, Montana, the default area/);
    expect((await areas()).find((a) => a.id === gone.id)?.isDefault).toBe(true);
    expect(await carried(gone.id)).toEqual(before);
    expect(await acks("area.delete_moves_records")).toEqual([]);

    // A newDefaultId that is no area of this company is a bad value (400), not a warning.
    expect((await del(gone.id, { newDefaultId: "nonsense" })).status).toBe(400);
    expect((await del(gone.id, { newDefaultId: randomUUID() })).status).toBe(400);
    expect((await del(gone.id, { newDefaultId: gone.id })).status).toBe(400);

    // Naming another area that takes over changes the facts (a new fingerprint), and a stale press is ignored.
    const r2 = await del(gone.id, { newDefaultId: keep.id, acknowledge: r1.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect([r2.status, r2.body.error]).toEqual([409, "acknowledge_required"]);
    expect(r2.body.warnings[1].values.moveToName).toBe("Keep, MT");

    const ok = await del(gone.id, { newDefaultId: keep.id, acknowledge: r2.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ deleted: true, movedTo: keep.id });
    const now = await areas();
    expect(now.find((a) => a.id === gone.id)).toBeUndefined();
    expect(now.filter((a) => a.isDefault).map((a) => a.id)).toEqual([keep.id]);
    // Every record moved; none stayed behind or lost its area.
    const after = await carried(keep.id);
    for (const [t, n] of Object.entries(before)) {
      const had = keepBefore[t] ?? 0;
      // A storm-day notice the target already had for the same day is not repeated.
      expect(after[t], t).toBe(t === "storm_day_notice_sent" ? had + 1 : had + n);
    }
    for (const t of AREA_TAGGED_TABLES) expect((await w.pool.query(`select count(*)::int as n from ${t} where area_id = $1`, [gone.id])).rows[0].n, t).toBe(0);
    // The job keeps its rule set; its zone now reads through the new area.
    expect((await w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId])).rows[0]).toEqual({ area_id: keep.id, rule_set_key: pinned });
    expect((await acks("area.delete_default")).length).toBe(1);
    expect((await acks("area.delete_moves_records")).length).toBe(1);
  });

  it("the move is not open to a request: the pin and the append-only guards still hold for rooftec_app", async () => {
    const a = await mk(box("Pin A, MT", -95, 43));
    const b = await mk(box("Pin B, MT", -90, 42));
    const { projectId } = await newProject(w, w.ownerA, "3 Synthetic Pin Way", { lat: 43, lng: -95 });
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role rooftec_app");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      await c.query("select set_config('rooftec.area_move', $1, true)", [a.id]);
      await expect(c.query("update project set area_id = $2 where id = $1", [projectId, b.id])).rejects.toMatchObject({ code: "RT409" });
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});
