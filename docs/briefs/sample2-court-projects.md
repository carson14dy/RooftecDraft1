# Brief: Sample 2e, every Sample Court home is a sample project

Project: Rooftec. Tier L (many services; documents; money read paths).

## Why (Carson, 2026-12-16, through the coordinator, verbatim)
- "I also want you to treat each of the houses in the sample neighborhood as a project. So they will all be different projects and you generate all the information you need"
- "After you are done generating the homes, inspection photos, customer information, and customer wants and needs, all documents signatures. And all other information needed from projects. Put it all into a zip folder so I can put it all into a local app."

Lane sample 7 builds the zip from the app's export. So everything here lives in the database and blob store the normal way, made through the app's real API.

## Two PRs (advisor plan gate, 2026-12-16)
- **PR A (this brief, now):**
  - lots 1 to 6 as projects up to "quoted / approved" (no signing);
  - customer information and wants-and-needs for all twelve;
  - `ensureSamplePriceBook` wired into Add;
  - a versioned lot marker, so an older sample answers "Remove the old sample job first, then Add";
  - which note kind reaches the project export.
- **PR B (after #319 merges):**
  - signing to closeout, after a production-path walk of one lot to closed-out on a Missoula company with real constants and no seams;
  - the reachable stages set from what that walk shows;
  - the warnings Add acknowledges, listed per lot as dated choices.
  - **Walk tests:** the main job at 107 Sample Ct (lot 7) stays walkable for `sample-walk-front` and `sample-walk-back`. Another lot carries the closed-out example.

## PR A content
1. **Recon first, written into the change note.** Read and record, with path:line, what the app has for:
   - household members (`project_contact.role`, `server/customers.ts`, `inquiries.ts`);
   - contact preference;
   - insurance (the docs/spec/data-model.md Insurance section, migration 115);
   - job scope and work orders (`server/job-scope.ts`, `work-orders.ts`);
   - quote options and estimate-option fields, for shingle line and colour and for upgrades.

   Use every real field that fits. Run the project export (`POST /projects/:id/export`) on a sample job in a test and list its tables and files. A note kind that the export does not carry is not used for this data.
2. **Customer and household** for each lot through the real API:
   - the primary contact (a fictional name, 406-555-01xx unique per person, @example.com, consent as the app records it);
   - a lead source from the Owner's list;
   - household members and preferences in the fields found in step 1, otherwise in one structured note headed "Sample: customer and household".
3. **Wants and needs** for each lot:
   - real fields where step 1 finds them;
   - otherwise one structured note headed "Sample: wants and needs", covering shingle line and colour, gutters, ridge vent, upgrades, budget range, timeline and deadlines, insurance or retail (claim, adjuster and deductible, all reading as samples: "Sample Mutual Insurance", claim "SAMPLE-CLM-0xx"), concerns (HOA, pets, landscaping, driveway, noise, kids, working from home), access and parking, and how they like to be contacted;
   - the change note lists every item that has no app field, for Carson.
4. **Lots 1 to 6** (no signing):
   - 1: new lead;
   - 2: inspection booked;
   - 3: inspected with storm damage, with the inspection report;
   - 4: measured;
   - 5: quoted with two options;
   - 6: the 1963 roof in terracotta-coloured asphalt shingles, quoted and approved (its manifest and studio file say asphalt; corrected 2026-12-16).

   Each lot's measurements come through the real importer from its own `house.rooftec.json`, and its rig photos come along. Quotes use the SAMPLE prices (`ensureSamplePriceBook`, called once before quotes).
5. **Lots 7 to 12 keep their PR 305 behaviour** until PR B, plus the customer and wants-and-needs data.
6. **Add and Remove.**
   - The marker is versioned, and the upgrade from a #305-era sample is tested.
   - Add is resumable per lot.
   - Measure the timing. If one Add gets long, the page and CLI call Add one lot per request.
   - Remove leaves every table as before.
   - Real totals are unchanged: re-run #319's aggregates baseline.

## Rules
- No real company names (insurer, HOA, supplier); every name reads as a sample.
- No fake users for crew: hold such a step instead.
- Never write company legal details from Add.
- Never invent Montana legal values.
- Nothing sends.
- Unknown stays unknown.
