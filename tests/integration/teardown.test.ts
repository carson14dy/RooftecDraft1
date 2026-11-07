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
