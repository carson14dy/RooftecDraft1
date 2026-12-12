## 2026-12-12: a tab left open as one person reloads when another tab signs in as someone else

Debug lane, started by the coordinator at Carson's request (2026-12-12). Brief: [debug-session-switch](../briefs/debug-session-switch.md).

- **Repro.** Two tabs in one browser. Tab 1 signs in as the Owner and opens a form (new lead, a Tools task, Log call, Prepare quote version, sales-language change). Tab 2 signs in as the Project manager. Tab 1 submits: the server saves as the Project manager (the cookie's person), while tab 1 still shows the Owner and a success toast.
- **Fix (client only).** `app/shell/session-watch.ts`: when the window regains focus or the tab becomes visible, the page calls GET /api/me (no-store) and compares the `userId` with its own. A different person reloads the page (the loader then reads the new viewer, or a signed-out visitor goes to sign-in with `next`). No answer or a 401 does nothing, so typed input stays. One check at a time, at most one per 2 seconds. The decision is the pure `sessionAction`. Mounted in `OfficeLayout` (`app/routes/_office.tsx`) and the old `Shell` (`app/components/Shell.tsx`).
- **Tests.** `tests/unit/session-watch.test.ts`; `tests/e2e/debug-session-switch.spec.ts` on `/pipeline` and `/map` (both failed before the mounts, with no reload; both pass after).
- **Limit.** This narrows the window but does not close it: a save sent before the check answers still goes through as the cookie's person.

### Open items for Carson
1. A server-side actor check on every write, which needs the client to send a header naming the viewer it believes it is. That changes the contract across lanes.
2. The phone pages (`/canvass/phone`, `/crew`) and `/documents/:id` do not get the check.
3. A 401 on a save gives no way back to sign-in that keeps the typed input.
