import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { importStorms, type StormImportDeps } from "../../server/app";
import { noticeStormDay, ringOf } from "../../server/map/watched";
import { reconcile } from "../../server/reconcile";
import { ADMIN_URL, createWorld, endPool, hasDatabase, type Member, type World } from "./helpers";

// A41 Maps, T2: the watched ring and the storm-day notice. Every address, report and person is synthetic.

const ROOT = join(__dirname, "..", "..");
const LON = -96.7;
const LAT = 43.5;
/** 0.02 degrees of latitude is about 2.2 km (inside STM-5's 3 km); 0.03 is about 3.3 km (outside). */
const NEAR = 0.02;
const FAR = 0.03;
const DAY = "2025-07-09"; // a storm day runs 12:00 UTC to 12:00 UTC: a report at 22:00 UTC on the 9th belongs to it
const DAY2 = "2025-07-20";
const DAY3 = "2025-07-25";
const DAY4 = "2025-07-30";
const AT = (day: string) => `${day}T22:00:00Z`;

describe.skipIf(!hasDatabase)("A41: the watched ring and the storm-day notice", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let sales: Member;
  let gc: Member;
  let seq = 0;
  let nearA: string;
  let farA: string;
  let unknownA: string;
  let smallA: string;
  let nearB: string;

  const property = async (company: string, address: string, dLat: number) =>
    (await w.pool.query<{ id: string }>(
      `insert into property (company_id, address_line, city, normalized_address, location, location_source, location_label)
       values ($1, $2, 'Sioux Falls', lower($2), st_setsrid(st_makepoint($3, $4), 4326)::geography, 'manual_pin', 'entered') returning id`,
      [company, address, LON, LAT + dLat],
    )).rows[0]!.id;
  /** A hail report `dLat` degrees north of the base point on a storm day; a null size is "UNK". */
  const hail = async (day: string, dLat: number, inches: number | null) => {
    seq += 1;
    await w.pool.query(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary, office)
       values ('us-sd-sioux-falls', 'spc_daily', $1, 'hail', $2, $3, 'in', st_setsrid(st_makepoint($4, $5), 4326)::geography, true, 'FSD')
       on conflict (region_key, source_key) do nothing`,
      [`spc_daily:a41:${day}:${seq}`, AT(day), inches, LON, LAT + dLat],
    );
  };
  const watch = (m: Member | null, propertyId: string) => w.request(m, "POST", "/api/maps/watched", { propertyId });
  const ring = async (m: Member, day: string) => {
    const r = await w.request(m, "GET", `/api/maps/watched?day=${day}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { day: string; km: number; minHailInches: number | null; addresses: Array<{ propertyId: string; reports: number; unknownSizeReports: number; largestInches: number | null }>; unknownSize: Array<{ propertyId: string }> };
  };
  const notices = async (m: Member) => (await w.request(m, "GET", "/api/notifications")).body.items.filter((i: { kind: string }) => i.kind === "storm_day") as Array<{ text: string; href: string }>;
  const noticeRows = async () => Number((await w.pool.query("select count(*) as n from storm_day_notice_sent")).rows[0].n);
  /** The importers the real CLI calls, replaced by ones that store the day's synthetic reports and call no network. */
  const deps = (day: string, extra: (d: string) => Promise<void> = async () => {}): StormImportDeps => ({
    pool: w.pool,
    importSpcDay: async (_p, d) => { await extra(d); return { source: "spc_daily", day: d, ok: true, stored: 1 }; },
    importMeshDay: async (_p, d) => ({ source: "mrms_mesh_max_1440", day: d, ok: true, stored: 1 }),
    importSpcYear: async (_p, y) => { await extra(day); return { source: "spc_database", day: String(y), ok: true, stored: 1 }; },
  });

  beforeAll(async () => {
    w = await createWorld();
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    sales = await w.addMember(w.companyA, "estimator", "sales@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    nearA = await property(w.companyA, "1 Ring Test Ave", NEAR);
    farA = await property(w.companyA, "2 Ring Test Ave", FAR);
    unknownA = await property(w.companyA, "3 Ring Test Ave", 0.1); // only an unknown-size report is near it
    smallA = await property(w.companyA, "4 Ring Test Ave", 0.2); // only a 1.0 inch report is near it
    nearB = await property(w.companyB, "9 Other Company Rd", NEAR);
    // One 1.75 inch report at the base point; one of unknown size near unknownA; a 1.0 inch report near smallA.
    await hail(DAY, 0, 1.75);
    await hail(DAY, 0.1, null);
    await hail(DAY, 0.2, 1.0);
  }, 120_000);
  afterAll(async () => w?.close());

  it("starts nothing by itself: no schedule, timer or queue entry for the notice", async () => {
    for (const f of ["server/map/watched.ts", "server/app.ts"]) {
      const code = readFileSync(join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(code, f).not.toMatch(/setInterval|setTimeout|\.schedule\(|\bcron\b|boss\.|createQueue|\.send\(/);
    }
    const jobs = readFileSync(join(ROOT, "server/jobs.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(jobs).not.toMatch(/\.schedule\(|createQueue|\.work\(|\.send\(|\.cron/);
    const { rows } = await w.pool.query("select to_regclass('pgboss.schedule') as s");
    if (rows[0].s) expect(Number((await w.pool.query("select count(*) as n from pgboss.schedule")).rows[0].n)).toBe(0);
    expect(await noticeRows()).toBe(0);
  });

  it("lets the Owner, an Admin, Sales and the Project manager watch and stop; refuses the General contractor and Crew", async () => {
    for (const m of [gc, w.crewA]) {
      expect((await watch(m, nearA)).status, m.email).toBe(403);
      expect((await w.request(m, "POST", `/api/maps/watched/${nearA}/stop`, {})).status, m.email).toBe(403);
      expect((await w.request(m, "GET", `/api/maps/watched?day=${DAY}`)).status, m.email).toBe(403);
    }
    expect((await watch(null, nearA)).status).toBe(401);
    expect(Number((await w.pool.query("select count(*) as n from watched_address")).rows[0].n)).toBe(0);
    const first = await watch(w.ownerA, nearA);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({ watching: true, by: w.ownerA.userId });
    expect(typeof first.body.since).toBe("string");
    expect((await watch(w.ownerA, nearA)).status).toBe(200); // already watched: nothing new
    for (const [m, p] of [[admin, farA], [sales, unknownA], [pm, smallA]] as const) expect((await watch(m, p)).status, m.email).toBe(201);
    expect((await watch(w.ownerA, "not-an-id")).status).toBe(400);
    expect((await watch(w.ownerA, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await watch(w.ownerA, nearB)).status).toBe(404); // another company's property is not found
    expect(Number((await w.pool.query("select count(*) as n from watched_address")).rows[0].n)).toBe(4);
  });

  it("counts only reports within STM-5; an unset size counts every hail report, unknown sizes included", async () => {
    const r = await ring(w.ownerA, DAY);
    expect(r.km).toBe(3);
    expect(r.minHailInches).toBeNull();
    const byProperty = Object.fromEntries(r.addresses.map((a) => [a.propertyId, a]));
    expect(Object.keys(byProperty).sort()).toEqual([nearA, smallA, unknownA].sort());
    expect(byProperty[nearA]).toMatchObject({ reports: 1, largestInches: 1.75, unknownSizeReports: 0 });
    expect(byProperty[unknownA]).toMatchObject({ reports: 1, largestInches: null, unknownSizeReports: 1 }); // unknown stays unknown, never 0
    expect(byProperty[smallA]).toMatchObject({ reports: 1, largestInches: 1 });
    expect(byProperty[farA!]).toBeUndefined(); // about 3.3 km: outside
    expect(r.unknownSize).toEqual([]);
    expect((await ring(w.ownerA, "2025-07-08")).addresses).toEqual([]); // another storm day
    expect((await w.request(w.ownerA, "GET", "/api/maps/watched?day=2025-7-9")).status).toBe(400);
    expect((await w.request(w.ownerA, "GET", "/api/maps/watched")).status).toBe(400);
  });

  it("with STM-6 set, only reports at or above it count and unknown sizes are listed as unknown", async () => {
    const set = await w.request(w.ownerA, "PUT", "/api/settings/STM-6", { value: "1.5 inches" });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    const r = await ring(w.ownerA, DAY);
    expect(r.minHailInches).toBe(1.5);
    expect(r.addresses.map((a) => a.propertyId)).toEqual([nearA]);
    expect(r.unknownSize.map((a) => a.propertyId)).toEqual([unknownA]);
    await w.request(w.ownerA, "PUT", "/api/settings/STM-6", { value: null });
    expect((await ring(w.ownerA, DAY)).addresses).toHaveLength(3);
  });

  it("reads STM-6 as a decimal or a simple fraction of an inch, refuses text it cannot read, and shows the typed line as Set, not 'stored, not read'", async () => {
    const frac = await w.request(w.ownerA, "PUT", "/api/settings/STM-6", { value: "3/4 in" });
    expect(frac.status, JSON.stringify(frac.body)).toBe(201);
    expect(frac.body).toMatchObject({ id: "STM-6", word: "Set", source: "typed" });
    expect("storedNotRead" in frac.body).toBe(false);
    expect((await ring(w.ownerA, DAY)).minHailInches).toBe(0.75); // not 3
    const mixed = await w.request(w.ownerA, "PUT", "/api/settings/STM-6", { value: "1 1/4 inches" });
    expect(mixed.status).toBe(201);
    expect((await ring(w.ownerA, DAY)).minHailInches).toBe(1.25);
    for (const bad of ["big hail", "3/0", "1.5 cm", "0"]) expect((await w.request(w.ownerA, "PUT", "/api/settings/STM-6", { value: bad })).status, bad).toBe(400);
    expect((await ring(w.ownerA, DAY)).minHailInches).toBe(1.25); // a refused value changes nothing
    await w.request(w.ownerA, "PUT", "/api/settings/STM-6", { value: null });
    expect((await ring(w.ownerA, DAY)).minHailInches).toBeNull();
  });

  it("takes a decimal STM-5 distance: 2.5 km reads, and it still measures (2.2 km is inside 2.5 and outside 2.1)", async () => {
    const at = async (km: number) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role rooftec_app");
        await c.query("select set_config('app.company_id', $1, true)", [w.companyA]);
        return (await ringOf(c, DAY, km)).addresses.map((a) => a.propertyId);
      } finally {
        await c.query("rollback");
        c.release();
      }
    };
    expect(await at(2.5)).toContain(nearA);
    expect(await at(2.5)).not.toContain(farA);
    expect(await at(2.1)).not.toContain(nearA);
  });

  it("answers 400 for a day that is not on the calendar", async () => {
    for (const day of ["2026-02-31", "2025-02-29", "2026-04-31", "2026-13-01"]) {
      expect((await w.request(w.ownerA, "GET", `/api/maps/watched?day=${day}`)).status, day).toBe(400);
    }
    expect((await w.request(w.ownerA, "GET", "/api/maps/watched?day=2024-02-29")).status).toBe(200);
  });

  it("never shows or counts another company's watched addresses", async () => {
    expect((await watch(w.ownerB, nearB)).status).toBe(201);
    const b = await ring(w.ownerB, DAY);
    expect(b.addresses.map((a) => a.propertyId)).toEqual([nearB]);
    expect((await ring(w.ownerA, DAY)).addresses.map((a) => a.propertyId)).not.toContain(nearB);
    // Company B cannot stop company A's watch: not found.
    const aWatch = (await w.pool.query<{ id: string }>("select id from watched_address where property_id = $1", [nearA])).rows[0]!.id;
    expect((await w.request(w.ownerB, "POST", `/api/maps/watched/${aWatch}/stop`, {})).status).toBe(404);
  });

  it("tells the Owner and Admins only, once per company per day: importing twice sends no second notice", async () => {
    const lines: string[] = [];
    await importStorms({ from: DAY, to: DAY, sources: ["spc_daily", "mesh"] }, (l) => lines.push(l), deps(DAY));
    expect(lines.some((l) => /storm day 2025-07-09: 2 companies told/.test(l)), lines.join("|")).toBe(true);
    const first = await notices(w.ownerA);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ text: `Storm day ${DAY}: 3 watched addresses within 3 km of a hail report`, href: `/maps#storms=${DAY}` });
    expect(await notices(admin)).toHaveLength(1);
    for (const m of [pm, sales, gc, w.crewA]) expect(await notices(m), m.email).toEqual([]);
    // Company B has one watched address: the singular form, its own notice, and nothing of company A's.
    const b = await notices(w.ownerB);
    expect(b).toHaveLength(1);
    expect(b[0]!.text).toBe(`Storm day ${DAY}: 1 watched address within 3 km of a hail report`);
    expect(await noticeRows()).toBe(2);
    await importStorms({ from: DAY, to: DAY, sources: ["spc_daily"] }, () => {}, deps(DAY));
    expect(await notices(w.ownerA)).toHaveLength(1);
    expect(await notices(admin)).toHaveLength(1);
    expect(await notices(w.ownerB)).toHaveLength(1);
    expect(await noticeRows()).toBe(2);
    // The notice holds a day, a count and a distance only.
    const payloads = (await w.pool.query<{ payload: Record<string, unknown> }>("select payload from notification where kind = 'storm_day'")).rows.map((r) => Object.keys(r.payload).sort());
    for (const keys of payloads) expect(keys).toEqual(["count", "day", "km"]);
  });

  it("the Spanish reader gets the notice in Español", async () => {
    await w.pool.query("update membership set language = 'es' where id = $1", [admin.membershipId]);
    const [n] = await notices(admin);
    expect(n!.text).toBe(`Día de tormenta ${DAY}: 3 direcciones vigiladas a menos de 3 km de un reporte de granizo`);
  });

  it("sends none for SPC database years (back-fills) and none with --no-notify, and a day with no watched address near a report sends none", async () => {
    const hailDay = async (d: string) => { await hail(d, 0, 2.0); };
    await importStorms({ years: [2025], sources: [] }, () => {}, deps(DAY2, hailDay));
    expect(await noticeRows()).toBe(2);
    await importStorms({ from: DAY2, to: DAY2, sources: ["spc_daily"], notify: false }, () => {}, deps(DAY2, hailDay));
    expect(await noticeRows()).toBe(2);
    expect(await notices(w.ownerA)).toHaveLength(1);
    // A day with a report far from every watched address: no company is told.
    const farDay = async (d: string) => { await hail(d, 0.5, 2.0); };
    await importStorms({ from: DAY3, to: DAY3, sources: ["spc_daily"] }, () => {}, deps(DAY3, farDay));
    expect(await noticeRows()).toBe(2);
    // --no-notify did not use the day up: the same day imported with notices on tells the companies once.
    await importStorms({ from: DAY2, to: DAY2, sources: ["spc_daily"] }, () => {}, deps(DAY2, hailDay));
    expect(await noticeRows()).toBe(4);
    expect(await notices(w.ownerA)).toHaveLength(2);
  });

  it("an import that stored nothing tells no one", async () => {
    await hail(DAY4, 0, 2.0);
    const down: StormImportDeps = { pool: w.pool, importSpcDay: async (_p, d) => ({ source: "spc_daily", day: d, ok: false, stored: 0, reason: "answered 503" }) };
    await importStorms({ from: DAY4, to: DAY4, sources: ["spc_daily"] }, () => {}, down);
    expect(await noticeRows()).toBe(4);
  });

  it("stop keeps the history; watching again adds to it; a stopped address leaves the ring", async () => {
    const id = (await w.pool.query<{ id: string }>("select id from watched_address where property_id = $1", [smallA])).rows[0]!.id;
    const stopped = await w.request(w.ownerA, "POST", `/api/maps/watched/${id}/stop`, { reason: "Customer moved" });
    expect(stopped.status, JSON.stringify(stopped.body)).toBe(200);
    const again = await w.request(w.ownerA, "POST", `/api/maps/watched/${id}/stop`, {});
    expect([again.status, again.body]).toEqual([200, { id, watching: false }]);
    expect((await ring(w.ownerA, DAY)).addresses.map((a) => a.propertyId)).not.toContain(smallA);
    expect((await watch(w.ownerA, smallA)).status).toBe(201);
    expect((await ring(w.ownerA, DAY)).addresses.map((a) => a.propertyId)).toContain(smallA);
    const events = (await w.pool.query<{ kind: string; reason: string | null; by_user: string | null }>("select kind, reason, by_user from watched_address_event where watched_address_id = $1 order by seq", [id])).rows;
    expect(events.map((e) => e.kind)).toEqual(["started", "stopped", "started"]);
    expect(events[1]).toMatchObject({ reason: "Customer moved", by_user: w.ownerA.userId });
    expect(Number((await w.pool.query("select count(*) as n from watched_address where property_id = $1", [smallA])).rows[0].n)).toBe(1);
    // Append-only, and a stop is not a delete.
    await expect(w.pool.query("update watched_address_event set reason = 'x'")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from watched_address_event")).rejects.toThrow(/append-only/);
    // The audit trail names each event.
    expect(Number((await w.pool.query("select count(*) as n from audit_event where table_name = 'watched_address_event'")).rows[0].n)).toBeGreaterThanOrEqual(3);
  });

  it("is kept to each company by row-level security", async () => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role rooftec_app");
      await c.query("select set_config('app.company_id', $1, true)", [w.companyB]);
      expect(Number((await c.query("select count(*) as n from watched_address")).rows[0].n)).toBe(1);
      expect(Number((await c.query("select count(*) as n from watched_address_event")).rows[0].n)).toBe(1);
      expect(Number((await c.query("select count(*) as n from storm_day_notice_sent")).rows[0].n)).toBe(2);
      await expect(c.query("insert into watched_address (company_id, property_id) values ($1, $2)", [w.companyA, nearA])).rejects.toThrow();
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  it("joins the export and the restore check", async () => {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const lines = (t: string) => strFromU8(files[`csv/${t}.csv`]!).trim().split("\r\n");
    expect(lines("watched_address")).toHaveLength(1 + 4);
    expect(lines("watched_address_event")).toHaveLength(1 + 6);
    expect(lines("storm_day_notice_sent")).toHaveLength(1 + 2);
    const manifest = JSON.parse(strFromU8(files["manifest.json"]!));
    const tables = manifest.files.filter((f: { table?: string }) => f.table).map((f: { table: string }) => f.table);
    expect(tables).toEqual(expect.arrayContaining(["watched_address", "watched_address_event", "storm_day_notice_sent"]));
    // Restore into an isolated database: the counts reconcile for both company tables and the notice record.
    // pg_dump must be the server's major version (CI runs it inside the database container: PG_DUMP, PG_RESTORE); without that, only the export half runs.
    const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";
    const PG_RESTORE = process.env.PG_RESTORE ?? "pg_restore";
    const dumpMajor = /(\d+)\.\d+/.exec(String(spawnSync("sh", ["-c", `${PG_DUMP} --version`]).stdout))?.[1];
    const serverMajor = String(Math.floor(Number((await w.pool.query("show server_version_num")).rows[0].server_version_num) / 10000));
    if (dumpMajor !== serverMajor) return;
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    const dump = spawnSync("sh", ["-c", `${PG_DUMP} --format=custom --no-owner --dbname='${u.toString()}'`], { maxBuffer: 256 * 1024 * 1024 });
    expect(dump.status, String(dump.stderr)).toBe(0);
    const restoreName = `${w.dbName}_restore`;
    const adminClient = new pg.Client({ connectionString: ADMIN_URL });
    await adminClient.connect();
    await adminClient.query(`create database ${restoreName}`);
    await adminClient.end();
    u.pathname = `/${restoreName}`;
    const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${u.toString()}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
    expect(restore.status, String(restore.stderr)).toBe(0);
    const restored = new pg.Pool({ connectionString: u.toString(), max: 2 });
    try {
      const report = await reconcile(w.pool, restored);
      expect(report.problems).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.tables.find((t) => t.table === "watched_address")?.restoredRows).toBe(5);
      expect(report.tables.find((t) => t.table === "watched_address_event")?.restoredRows).toBe(7);
      expect(report.tables.find((t) => t.table === "storm_day_notice_sent")?.restoredRows).toBe(4);
    } finally {
      await endPool(restored);
      const cleanup = new pg.Client({ connectionString: ADMIN_URL });
      await cleanup.connect();
      await cleanup.query(`drop database if exists ${restoreName} with (force)`);
      await cleanup.end();
    }
  }, 180_000);

  it("leaves the sample storm out of the ring and the notice: a real report on another day near the same address still counts", async () => {
    const SAMPLE_DAY = "2025-09-10";
    const REAL_DAY = "2025-09-12";
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      await c.query("select set_config('rooftec_sample.company', $1, true)", [w.companyA]);
      await c.query(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary, office)
         values ('us-sd-sioux-falls', 'spc_daily', 'spc_daily:a41:sample-storm', 'hail', $1, 1.75, 'in', st_setsrid(st_makepoint($2, $3), 4326)::geography, true, 'FSD')`,
        [AT(SAMPLE_DAY), LON, LAT],
      );
      await c.query("commit");
    } finally {
      c.release();
    }
    expect((await w.pool.query("select sample from storm_report where source_key = 'spc_daily:a41:sample-storm'")).rows).toEqual([{ sample: true }]);
    await hail(REAL_DAY, 0, 1.75);
    expect((await ring(w.ownerA, REAL_DAY)).addresses.map((a) => a.propertyId)).toContain(nearA); // the control: a real report rings the watched address
    expect((await ring(w.ownerA, SAMPLE_DAY)).addresses).toEqual([]);
    expect((await ring(w.ownerA, SAMPLE_DAY)).unknownSize).toEqual([]);
    const sent = await noticeRows();
    expect(await noticeStormDay(w.pool, SAMPLE_DAY)).toBe(0);
    expect(await noticeRows()).toBe(sent);
  });

  it("marks a day sent only when a notice was delivered: a company with no Owner or Admin is left unmarked and told once someone is there", async () => {
    const company = (await w.pool.query<{ id: string }>("insert into company (name) values ('No Owner Co') returning id")).rows[0]!.id;
    const prop = await property(company, "5 Ring Test Ave", NEAR);
    const watched = (await w.pool.query<{ id: string }>("insert into watched_address (company_id, property_id) values ($1, $2) returning id", [company, prop])).rows[0]!.id;
    await w.pool.query("insert into watched_address_event (company_id, watched_address_id, kind) values ($1, $2, 'started')", [company, watched]);
    const marked = async () => Number((await w.pool.query("select count(*) as n from storm_day_notice_sent where company_id = $1", [company])).rows[0].n);
    const before = await noticeRows();
    expect(await noticeStormDay(w.pool, DAY)).toBe(0);
    expect(await marked()).toBe(0); // nobody to tell: not marked sent
    expect(await noticeRows()).toBe(before);
    const owner = await w.addMember(company, "owner_admin", "late-owner@no-owner-co.test");
    expect(await noticeStormDay(w.pool, DAY)).toBe(1); // A and B were told before; this company is told now
    expect(await marked()).toBe(1);
    expect(await notices(owner)).toHaveLength(1);
    expect(await noticeStormDay(w.pool, DAY)).toBe(0); // and only once
    expect(await notices(owner)).toHaveLength(1);
    expect(await noticeRows()).toBe(before + 1);
  });
});
