import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_MIGRATIONS_DIR, migrate } from "../../server/migrate";
import { ADMIN_URL, endPool, freshDatabase, hasDatabase } from "./helpers";

// T4: ordered migrations, one transaction each, and no silent edits to applied files.
describe.skipIf(!hasDatabase)("migrations", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  beforeAll(async () => {
    db = await freshDatabase();
  });
  afterAll(async () => db?.drop());

  it("applies every file once and records it", async () => {
    const { rows } = await db.pool.query("select version, name from schema_migrations order by version");
    const files = readdirSync(DEFAULT_MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    expect(rows.map((r) => r.name)).toEqual(files);
  });

  it("is a no-op the second time", async () => {
    const again = await migrate(db.pool);
    expect(again.applied).toEqual([]);
    expect(again.skipped.length).toBeGreaterThan(0);
  });

  it("installs PostGIS", async () => {
    const { rows } = await db.pool.query("select postgis_lib_version() as v");
    expect(rows[0].v).toMatch(/^3\./);
  });

  it("refuses an applied migration that was edited afterwards", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rooftec-mig-"));
    try {
      cpSync(DEFAULT_MIGRATIONS_DIR, dir, { recursive: true });
      const first = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()[0]!;
      writeFileSync(join(dir, first), "-- edited\nselect 1;\n");
      await expect(migrate(db.pool, dir)).rejects.toThrow(/changed after it was applied/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("applies 007 over every pitch shape 004 allowed: a half or out-of-range range becomes unknown, an exact pitch stays (review F26)", async () => {
    // A database at 006 holding hand-made rows that T6's writer never produced but 004's checks allowed.
    const name = `rooftec_t_mig_${Date.now().toString(36)}`;
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`create database ${name}`);
    const url = new URL(ADMIN_URL!);
    url.pathname = `/${name}`;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 2 });
    const upTo006 = mkdtempSync(join(tmpdir(), "rooftec-mig-006-"));
    try {
      for (const f of readdirSync(DEFAULT_MIGRATIONS_DIR).filter((f) => /^00[1-6]_.*\.sql$/.test(f))) cpSync(join(DEFAULT_MIGRATIONS_DIR, f), join(upTo006, f));
      expect((await migrate(pool, upTo006)).applied).toHaveLength(6);
      const company = (await pool.query<{ id: string }>("insert into company (name) values ('Synthetic Migration Co') returning id")).rows[0]!.id;
      const property = (await pool.query<{ id: string }>("insert into property (company_id, normalized_address) values ($1, '1 synthetic st') returning id", [company])).rows[0]!.id;
      const structure = (await pool.query<{ id: string }>("insert into structure (company_id, property_id, name) values ($1, $2, 'House') returning id", [company, property])).rows[0]!.id;
      const section = async (cols: Record<string, unknown>) =>
        (
          await pool.query<{ id: string }>(
            `insert into roof_section (company_id, structure_id, name${Object.keys(cols).map((c) => `, ${c}`).join("")})
             values ($1, $2, 'S'${Object.keys(cols).map((_, i) => `, $${i + 3}`).join("")}) returning id`,
            [company, structure, ...Object.values(cols)],
          )
        ).rows[0]!.id;
      const rows = {
        exact: await section({ pitch: "6.00", pitch_source: "entered" }),
        exactNoSource: await section({ pitch: "5.00" }),
        exactAndRange: await section({ pitch: "6.00", pitch_low: "5.00", pitch_high: "7.00", pitch_source: "entered" }),
        lowOnly: await section({ pitch_low: "6.50", pitch_source: "entered" }),
        highOnly: await section({ pitch_high: "7.50" }),
        outOfRange: await section({ pitch_low: "20.00", pitch_high: "30.00" }),
        range: await section({ pitch_low: "6.50", pitch_high: "7.50" }),
        none: await section({}),
      };
      const result = await migrate(pool);
      expect(result.applied.length).toBeGreaterThanOrEqual(2);
      const { rows: after } = await pool.query(
        `select id, pitch::text, pitch_low::text as low, pitch_high::text as high, pitch_high_inclusive as inclusive, pitch_label as label, pitch_source as source,
                pitch_at is not null as has_at from roof_section`,
      );
      const by = Object.fromEntries(after.map((r) => [r.id, r]));
      const unknownPitch = { pitch: null, low: null, high: null, inclusive: null, label: null, source: null, has_at: false };
      expect(by[rows.exact]).toMatchObject({ pitch: "6.00", low: null, label: "entered", source: "entered", has_at: true });
      expect(by[rows.exactNoSource]).toMatchObject({ pitch: "5.00", label: "entered", source: "entered", has_at: true });
      expect(by[rows.exactAndRange]).toMatchObject({ pitch: "6.00", low: null, high: null, inclusive: null, label: "entered", has_at: true });
      for (const k of ["lowOnly", "highOnly", "outOfRange", "none"] as const) expect(by[rows[k]], k).toMatchObject(unknownPitch);
      expect(by[rows.range]).toMatchObject({ pitch: null, low: "6.50", high: "7.50", inclusive: true, label: "entered", source: "entered", has_at: true });
      // The audit trail keeps what each normalised row held.
      const audit = await pool.query("select before->>'pitch_low' as low from audit_event where table_name = 'roof_section' and record_id = $1 and action = 'update' order by id", [rows.lowOnly]);
      expect(audit.rows[0]).toEqual({ low: "6.50" });
    } finally {
      rmSync(upTo006, { recursive: true, force: true });
      await endPool(pool);
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
  });

  it("refuses to run an older build against a newer database", async () => {
    await db.pool.query("insert into schema_migrations (version, name, checksum) values ('999', '999_future.sql', 'x')");
    try {
      await expect(migrate(db.pool)).rejects.toThrow(/does not include/);
    } finally {
      await db.pool.query("delete from schema_migrations where version = '999'");
    }
  });
});
