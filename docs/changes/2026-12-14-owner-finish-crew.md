## 2026-12-14: Owner finish, the crew phone is not a dead end

Branch `claude/owner-finish-crew`.

### Scope
- `app/lib/launch.ts`: new pure helper `ownerCrewHome(role, job)`. For the Owner (`owner_admin`) it returns `/projects/<job>/production` when `job` is UUID-shaped, else `/`; for every other role it returns null.
- `app/routes/crew.tsx`: right after the cold-launch block, the Owner is sent to that address (`window.location.replace`). Crew and every other role behave as before. View-as never yields crew (`server/auth.ts` `VIEWABLE_ROLES`), so there is no loop with `app/routes/_office.tsx:49`. The crew phone code and styles stay (A39 is parked).
- `docs/plan/a51-inventory.md`: the `/crew` row notes the redirect.
- `tests/unit/owner-crew-home.test.ts`: new. `tests/e2e/pwa-launch.spec.ts`: "Owner, in a browser tab, opening /crew" now expects the Dashboard (it expected the crew page).

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner who opens /crew goes to the job's Production tab (with ?job=) or the Dashboard; the crew phone code stays.

### Checks
- See the task record. End-to-end specs not run locally; CI runs `pwa-launch.spec.ts`, `design-cream-5.spec.ts`, `design-cream-review-R4.spec.ts`, `t8-photos.spec.ts` (these four sign in as crew, unchanged) and the canvas gate (`Survey2-Crew`, `/crew`, sample build).

### CI follow-up
- `tests/e2e/t8-photos.spec.ts` ("photos left when access ends are kept and recovered") showed the Owner signing in on a crew phone to upload photos kept there (photo contract). The Owner now stays on `/crew` while this device holds any photo not yet on the server (queued, uploading or failed), so those photos upload under his sign-in; with none, he goes to the office.
