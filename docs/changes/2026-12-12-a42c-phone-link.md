## 2026-12-12: A42c follow-up, the way into the canvass phone

Closes the A42c open item "no entry point" ([A42c change note](2026-12-12-a42c-canvass-phone.md)). Asked for by the coordinator after pull request 163 merged.

### What changed
- **The Canvass page** (`app/pages/canvass/CanvassPage.tsx`) puts an "Open the canvass phone" link in the Door results header. It shows for every role that records a door result: the Owner and Admins, the Project manager and Sales. The General contractor and Crew get no link. The link is placed the way A42b placed "Rename or reassign a territory": a portal into the board's own markup. The design file is not changed, so nothing is re-pinned and the sample is untouched.
- **`app/shell/links.ts`:** `Canvass-Phone` joins `REPLACED`, so any design link to the phone now leads to `/canvass/phone` instead of the old `/map?tab=canvass`. No board links to it today.
- **Words:** `app.canvass-open-the-canvass-phone`, "Open the canvass phone" / "Abrir el teléfono de puerta a puerta". The Spanish uses the term already used by `perm.the-canvass-phone-is-not-offered-to-the-gc`.

### Dated lines (the Maps and Canvass lane, under "recommended", 2026-12-12)
- 2026-12-12. **A portal, not a re-pin.** The link sits beside the board's own controls on the live page only. A link in the design itself would need Carson's design pass and a re-pin.
- 2026-12-12. **Tests edited:** `tests/unit/shell-links.test.ts` (the `REPLACED` list gains `Canvass-Phone`); `tests/e2e/a42-canvass.spec.ts` (Sales sees the link with `href="/canvass/phone"`; the General contractor does not).

### Checks (local)
- `npm run typecheck`: clean. `npm run words:check`: 6078 keys, every key has its twin.
- `shell-links`, `words-screens`, `words`: 67 passed.
- `tests/e2e/a42-canvass.spec.ts`: 5 passed.
- `npm test`: 280 files passed, 1 skipped; 5261 tests passed.
