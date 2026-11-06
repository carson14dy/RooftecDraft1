import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_MIGRATIONS_DIR, migrate } from "../../server/migrate";
import { freshDatabase, hasDatabase } from "./helpers";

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

  it("refuses to run an older build against a newer database", async () => {
    await db.pool.query("insert into schema_migrations (version, name, checksum) values ('999', '999_future.sql', 'x')");
    try {
      await expect(migrate(db.pool)).rejects.toThrow(/does not include/);
    } finally {
      await db.pool.query("delete from schema_migrations where version = '999'");
    }
  });
});
