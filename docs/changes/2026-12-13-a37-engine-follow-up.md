## 2026-12-13: A37 engine follow-up, before the Closeout screen

Brief: [docs/briefs/a37-closeout-screen.md](../briefs/a37-closeout-screen.md) ("Proof results", pull request 0). Record: [docs/tasks/A37-engine-follow-up.md](../tasks/A37-engine-follow-up.md). The Closeout re-pin and the screen follow as their own pull requests.

### Scope
- **Proof tests** (`tests/integration/a37-closeout-proof.test.ts`). Every clause of plan :1726-1729 now has a named test:
  - follow-ups stay drafts;
  - the Admin's certificate;
  - the lien "unknown" for every role, and the lien equal to the domain on the overview;
  - the two-General-contractor writes;
  - the read per role (reasons, money, contact data).
- **The assigned General contractor creates a callback** when the company has two or more General contractors. Before, the callback's first status rows were refused (`gc_job_scope_guard`, migration 042), because nobody was assigned to the new job and the General contractor may not assign one.
  - Migration 106 (`106_callback_gc_assignment.sql`) assigns a callback to the General contractor who holds the source job's open assignment, when he is the one making it.
  - The same holds in a company with one General contractor: his callback on a job he holds is now assigned to him (before, it stayed unassigned there). A change of behaviour, tested in `a37-closeout-proof.test.ts`.
  - Owner, Admin and Project manager callbacks, and a General contractor without the source job's assignment, are unchanged: no assignment row.
- **The closeout read tells the Owner and Admins whether the job has a seller** (`commission.hasSeller`), so the page shows the W52 line only on a job with a seller. It carries no name or amount, and every other role still gets `commission: null`.

### Decisions (coordinator lane, 2026-12-12 and 2026-12-13)
- The callback carries its maker's assignment from the source job, since plan :1726 has the General contractor create callbacks.
- **Lien dates on the Closeout page** come from `GET /projects/:id/overview`; the closeout read has none.
- **Not changed:**
  - reads are not scoped per job, as elsewhere;
  - the warranty record is `closeout.manage`, which includes the General contractor;
  - the certificate and warranty documents stay `closeout.paperwork`, for the Owner and Admins.
- **Certificates and warranties** on the Closeout page follow the Index rule: Sales and the Project manager get no open link.

### Open items
- The certificate and warranty PDFs open for every reader of the closeout page (`closeout.read`). The page holds them back from Sales and the Project manager; the route is open item `docs/plan/open-items.md:318`.
- The A36a Production screens (A36a-1, A36a-2) are unbuilt and come before A36b.
- The hand-over step of the follow-up chain (A46).
- For Carson: accept the callback-assignment exception in permissions.md (migration 106).

### Checks
Measured 2026-12-13 on `68b9efc4` (main merged in), local PostgreSQL 16 with PostGIS:
- typecheck; `npm test` (5,530 tests); `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check`; build plus `client-bundle`: pass.
- `npm run test:e2e` on a fresh database: 239 passed, 1 skipped.
- `npm run test:integration`: 188 of 189 files and 2,618 tests passed; the 5 failures were all in `t9-backups` ("the database has migration 106, which this build does not include").
  - Run alone on the same head, `t9-backups` passes 13 of 13.
  - The full run overlapped tests and a build in a second worktree that shares this checkout's `node_modules` and has no migration 106.
  - The suite is run again in CI on PostgreSQL 18.
- **The touched files:** `a37-closeout-proof`, `table-guard`, `a37-closeout-engine`, `t15-closeout-api`, `t15-closeout-sql`, `a14-roles` and `a15-sweeps` pass, 166 tests (after review round 1).
- **Reviews:** three rounds. The last one passed.
