import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { describe, expect, it } from "vitest";

import { ADMIN_URL, freshDatabase, hasDatabase } from "./helpers";

// T12 review F13: a test database's teardown. pool.end() resolves once the pool has started ending its idle
// clients, before their backends have exited; DROP DATABASE ... WITH (FORCE) then terminates any backend still alive
// (57P01), and the idle client reports that as an 'error' event on the pool. With no listener, that event is an
// uncaught exception, and Vitest fails a run in which every test passed. The helper listens before it ends the pool.

describe.skipIf(!hasDatabase)("test database teardown (review F13)", () => {
  it("listens for idle-client errors before ending the pool, so a backend terminated during the drop is not an uncaught error", async () => {
    const db = await freshDatabase();
    const client = await db.pool.connect();
    const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]!.pid;
    client.release();
    expect(db.pool.idleCount).toBe(1);

    let listening = -1;
    const end = db.pool.end.bind(db.pool);
    db.pool.end = (async () => {
      listening = db.pool.listenerCount("error");
      if (listening > 0) {
        // What the FORCE drop does to a backend that outlives pool.end(): terminate it while its client is idle.
        const admin = new pg.Client({ connectionString: ADMIN_URL });
        await admin.connect();
        await admin.query("select pg_terminate_backend($1)", [pid]);
        await admin.end();
        for (let i = 0; i < 100 && db.pool.totalCount > 0; i += 1) await new Promise((r) => setTimeout(r, 20));
        expect(db.pool.totalCount, "the pool dropped the terminated client").toBe(0);
      }
      return end();
    }) as typeof db.pool.end;

    await db.drop();
    expect(listening, "an 'error' listener is attached when the pool is ended").toBeGreaterThan(0);
  });
});

// CI on PR 16 (4ea1a73) failed with every test passing: migrations.test.ts made its own pool, ended it with a bare
// pool.end() and dropped its database WITH (FORCE), so the same 57P01 escaped from a pool the helper never saw.
describe("every test that drops a database WITH (FORCE) ends its pools through endPool()", () => {
  const dir = join(process.cwd(), "tests", "integration");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  it.each(files)("%s", (file) => {
    // endPool()'s own body is the one place a pool's .end() is called directly.
    const src = readFileSync(join(dir, file), "utf8").replace(/export async function endPool\([\s\S]*?\n\}\n/, "");
    if (!/with \(force\)/i.test(src) || !/(?:new pg\.Pool|createPool)\(/.test(src)) return;
    // Each pool variable created in the file is ended through endPool(), never with a bare .end().
    const pools = [...src.matchAll(/(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*(?:new pg\.Pool|createPool)\(|(\w+)\s*=\s*(?:new pg\.Pool|createPool)\(/g)].map((m) => m[1] ?? m[2]);
    for (const name of pools) {
      expect(new RegExp(`\\b${name}\\??\\.end\\(`).test(src), `${file}: ${name}.end() bypasses endPool()`).toBe(false);
      expect(new RegExp(`endPool\\(${name}\\)`).test(src), `${file}: ${name} is not ended through endPool()`).toBe(true);
    }
  });
});

