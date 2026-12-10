# Task record: A29 T0, the lead read (engine)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A29 T0: a `may` block, member names beside ids, the seller's name beside Lead from, on `GET /projects/:id`. Brief: `docs/briefs/a29-lead-screen.md`, decision 1 |
| Approved | Tier L under Carson DeYoung's standing approval (2026-11-06) and the coordinator's brief (2026-12-10) |
| Goal and files | `server/projects.ts`; `tests/integration/a29-lead-read.test.ts`; this record and the change note. No migration |
| Effort | Not measured |
| Checks and defects | See the change note and the run output of the coordinator. Defects: not measured |
| Exit lines | **B1.5** (unauthorized access is denied server-side): the `may` flags are each compared with the matching write for each role. Others: not run |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. No package or paid service added |

coordinator, 2026-12-10: G1 dropped at the done gate as a product-rule change; question for Carson in open items.
