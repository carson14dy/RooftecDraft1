import { expect, test } from "@playwright/test";
import pg from "pg";

import { clientAddress } from "./addresses";

// F12 review, tests-2: the production server (the webServer, built from build/) runs its health check on rooftec_web
// and sign-in on rooftec_auth, never on the database owner. pg_stat_activity shows each live backend's login, pool name
// (application_name) and the last statement it ran; the server's pools keep a connection open for about ten seconds
// after use, so the statement a request just ran is visible on the connection that ran it. Needs DATABASE_URL, as the
// screen tests do (CI's e2e job).

const DATABASE_URL = process.env.DATABASE_URL;

/** Every other backend on this database whose last statement matches `pattern`: its login and pool name. */
async function ranBy(client: pg.Client, pattern: string): Promise<string[]> {
  const { rows } = await client.query<{ who: string }>(
    `select usename || '/' || application_name as who from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid() and query like $1 order by 1`,
    [pattern],
  );
  return rows.map((r) => r.who);
}

test.describe("the server's logins in production", () => {
  test.skip(!DATABASE_URL, "needs DATABASE_URL (the screen tests' database)");

  test("the health check runs on rooftec_web and sign-in on rooftec_auth, never on the owner (tests-2)", async ({ request, baseURL }) => {
    const client = new pg.Client({ connectionString: DATABASE_URL });
    await client.connect();
    try {
      let health: string[] = [];
      let signIn: string[] = [];
      // Other test files share the server, so a pooled connection may run another statement before this one looks;
      // a few tries are enough for both to show.
      for (let i = 1; i <= 20; i += 1) {
        if (!health.includes("rooftec_web/rooftec-web")) {
          const h = await request.get("/healthz");
          expect((await h.json()).db).toBe("ok");
          health = await ranBy(client, "%postgis_lib_version%");
          // Nothing but the request login ever runs the health check.
          expect(health.filter((who) => who !== "rooftec_web/rooftec-web")).toEqual([]);
        }
        if (!signIn.includes("rooftec_auth/rooftec-auth")) {
          // An unknown address: Better Auth looks it up in auth_user and refuses. Its own client address per try
          // (tests/e2e/addresses.ts), so the sign-in rate limit (keyed on X-Forwarded-For behind Caddy) never answers instead.
          const s = await request.post("/api/auth/sign-in/email", {
            headers: { origin: baseURL!, "x-forwarded-for": clientAddress("f12-wiring", i) },
            data: { email: `nobody-${i}@f12-wiring.test`, password: ["not", "a", "member", String(i)].join("-") },
          });
          expect(s.status()).toBe(401);
          signIn = await ranBy(client, '%"auth\\_user"%');
        }
        if (health.includes("rooftec_web/rooftec-web") && signIn.includes("rooftec_auth/rooftec-auth")) break;
      }
      expect(health).toContain("rooftec_web/rooftec-web");
      expect(signIn).toContain("rooftec_auth/rooftec-auth");
    } finally {
      await client.end();
    }
  });
});
