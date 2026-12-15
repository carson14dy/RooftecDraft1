## 2026-12-15: Sample 5, the Overview's Photos tab adds photos

Branch `claude/sample5-office-photos`. Found by the sample 5 walk of the back half ([record](../tasks/sample5-walk.md), issue 5).

**Scope.** The Owner had no office screen that uploads a job photo, so the four stage photos physical completion needs could not exist and Closeout was unreachable. The Overview's designed "Add photos" control (stage choice from the stage chips) is wired. This revises A28's "not wired" reading; the /crew redirect for the Owner (Owner 7) is unchanged.
- `app/lib/photo-capture.ts` (new): `queuePhoto`, the one step "file to LocalPhoto saved on the device" (type sniff, `PHOTO_MAX_BYTES`, sha256, capture time = the file's modified time when not in the future, else now), plus `thumbnail`. `app/routes/crew.tsx` now calls it; its behaviour and messages are unchanged.
- `app/pages/project/overview/bag.ts`: Add photos is drawn for the Owner/Admin and for a General contractor on a job assigned to him (the roles that hold `photo.upload`; no server flag needed). The Project manager and Sales get no control. Offline the control says so and saves nothing. `addPhotos` now receives the chosen stage.
- `app/pages/project/overview/Overview.tsx`: `addPhotos` saves each file, runs the crew phone's uploader (`syncPhotos`), says the uploader's reason for any failure, and reloads the tab on success. `app/routes/project-overview.tsx` passes the company id.
- `public/words/en.json`, `public/words/es.json`: four new rows (with Spanish); the "not uploaded here" row is replaced.
- Tests: `tests/e2e/a28-project.spec.ts` (the Photos tab now draws the add control for the Owner and no "does not upload photos yet" line; CI follow-up), `tests/unit/a28-overview-bag.test.ts` (the "no control" test now asserts the Owner and an assigned General contractor get it), `tests/unit/overview-add-photos.test.ts`, `tests/unit/photo-capture.test.ts`.

**Decisions.**
- Carson, 2026-12-14: blocked features are finished with the recommended choice (owner-only app).
- Recommended: the Overview's designed Add photos control, capture time as the crew phone takes it (file modified time). No product rule changes.

**Checks.**
- CI follow-up: `npx playwright test tests/e2e/a28-project.spec.ts` (local build, PostGIS): 3 passed.
- `npm run typecheck`: passed.
- `npm run words:check`: ok, 7973 keys in each language.
- `npx vitest run` on the bag, add-photos, photo-capture and owner-crew-home tests: 4 files, 47 tests passed.
- `npm test`: 358 files passed, 1 skipped; 6399 tests passed, 5 skipped, 1 todo, 1 expected fail.
- Local production build with PostGIS, owner-only on (the sample 5 walk, Playwright): the Owner adds one photo to each of the four stages from the Photos tab, each stage then reads 1, Closeout's Record physical completion reads "4 of 4 stages have uploaded photos", physical completion is recorded and the completion certificate is stored.
