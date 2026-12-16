---
publish: false
type: session
project: Rooftec
date: 2026-12-16
tier: L
status: shipped
---
# 2026-12-16 Sample 2: the Sample Court practice neighbourhood

- **Mission.** Carson, 2026-12-15: "make sample data for everything for testing instead of me using real data for a real customer … within missoula city limits." On 2026-12-15 and 2026-12-16 he widened it:
  - "an entire culdesac of different generated homes of about 12";
  - "treat each of the houses in the sample neighborhood as a project";
  - "Put it all into a zip folder so I can put it all into a local app".
- **What the Owner gets.** The Settings page **Sample job** (`/account/practice-job`), and `node server/cli.js sample-add` / `sample-remove`. Together they add or remove twelve made-up projects on the fictional Sample Court in west Missoula.
  - The people, phones and emails are fictional (406-555-01xx, @example.com).
  - The roofs are measured through the Roof Layer Studio importer, with rig and before, during and after photos.
  - The SAMPLE prices and the practice signatures are labelled SAMPLE.
  - The stages run from a new lead to closed out.
- **Pull requests.** 277 (the first job), 278 (quote snapshot fix), 303 (S3 delete, HOLD on the IAM grant), 305 (the cul-de-sac), 312 (SAMPLE prices), 319 (practice signature), 327 (twelve projects) and 334 (past signing).
- **Pattern.**
  - Every record is tagged sample at insert from a transaction setting, and the tag never changes.
  - `sample_purge()` is the only delete. It walks foreign keys from every table with a `sample` column, and refuses when it reaches a real record.
  - `sample_no_send` refuses deliveries, except an in-person practice signature.
  - Add drives the real API in-process as the Owner. It is resumable per lot, and a versioned marker note says a lot is complete.
- **Lessons.**
  - Walk the production path with no seams before building. Lots that "should" reach a stage are often held by a company value: legal details, warranty years, Montana mail days.
  - A purge that counts rows with one `jsonb_build_object` call breaks beyond 50 tables (the 100-argument limit).
  - The idempotency key name differs by route (`key` and `idempotencyKey`), so a resumed Add can make duplicate rows if the name is wrong.
  - Concurrent test runs that share one PostgreSQL cluster break each other's login roles; give each agent its own cluster.
- **Open for Carson.**
  - The company's legal details and labor warranty years, so the signed lots finish.
  - The project export has no generated papers, which matters for the zip.
  - Montana MTR values.
  - The S3 delete grant.
