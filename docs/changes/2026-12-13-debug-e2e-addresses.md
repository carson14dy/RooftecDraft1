## 2026-12-13: end-to-end specs no longer share sign-in rate-limit addresses

- **Failure:** on PR 203 (head `ad040862`), `tests/e2e/a29-lead.spec.ts:257` failed at sign-in, and passed when the job was re-run. The coordinator asked the engine lane to stop it failing at random.
- **Root cause:** the app keys Better Auth's sign-in rate limit on X-Forwarded-For (`server/auth.ts:69-70`). Better Auth allows 3 sign-ins per address per 10 seconds on `/sign-in*` (`node_modules/better-auth/dist/api/rate-limiter/index.mjs:308-311`). Each spec chose its own fake address by hand, `10.<octet>.<n>.<RUN>`, with RUN a random last octet. Many specs shared a second octet:
  - 10.97 was shared by 7 specs, a29-lead among them;
  - 10.94 by 7;
  - 10.93 and 10.95 by 4 each;
  - 10.98 by 3;
  - 10.51, 10.84, 10.85, 10.86, 10.88, 10.91, 10.96 and 10.99 by 2 each.

  Spec files run side by side against one server. Two specs that drew the same RUN therefore shared one bucket, and a sign-in that came fourth inside 10 seconds was refused.

  Five specs also signed someone in on a request that carried no address at all: a21, a45, a47, a49 and three tests in t6. Those sign-ins all landed in one shared loopback bucket.
- **Fix:**
  - **`tests/e2e/addresses.ts`** lists every spec that signs in. Each spec owns `10.<1 + its place in the list>.<n>.<RUN>`.
    - `clientFor(spec)` gives the header for client n.
    - `clientAddress(spec, n)` gives the bare address.
    - Both throw for a spec not on the list, or an n outside 0-255.

    RUN is now one per worker process. It still changes per run, so a local run against a reused server does not meet an earlier run's buckets.
  - **All 59 specs** that send X-Forwarded-For now take it from the helper and keep their own n. That count includes `a36a-1-production`, which reached main while this branch was open, on 10.98 again; the guard caught it in CI. This covers the inline cases too:
    - f12-wiring's `198.51.100.i`;
    - mx2-map and mx4-canvass;
    - a50b-notices;
    - t6-property;
    - t9-export's fixed `10.89.0.1` and `10.89.0.2`.
  - **The header-less sign-ins** now send their spec's own address: a21 and a49 use `client(2)`, a45 and a47 use `client(4)`, and t6 uses n 4-6 through `signIn(page, n)`.
- **Guard:** `tests/unit/e2e-addresses.test.ts` checks that:
  - no spec writes an X-Forwarded-For value of its own;
  - every spec that sends one uses the helper under its own file name and is on the list;
  - the list has no duplicates and names only specs that exist;
  - every spec gets its own second octet;
  - the helper refuses an unknown spec or an n outside 0-255.

  A new spec that signs in must add its name to the list.
- **Checks (local, PostgreSQL 16 with PostGIS):**
  - `npx vitest run tests/unit/e2e-addresses.test.ts`: 5 passed.
  - `npm run typecheck`: clean.
  - `npm test`: 308 files passed (1 skipped); 5788 tests passed.
  - `npx playwright test` over the 11 changed specs whose sign-ins or special cases moved (a29-lead, t6-property, a21, a45, a47, a49, f12-wiring, t9-export, mx2-map, mx4-canvass, a50b-notices): 33 passed.
- **Left as is:** requests that are not sign-ins and carry no address still share Better Auth's general bucket. Examples are `reset-password` after a bootstrap, and f12's health checks. The server logs "falling back to a single shared per-path bucket" for them. That limit is 100 per 10 seconds, so the suite does not come near it.
- **No product rule changes:** only test files changed, plus this note.
