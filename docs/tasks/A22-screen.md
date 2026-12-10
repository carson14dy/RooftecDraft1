# Task record: A22 screen, Tools: the Calendar tab and its rail mini popup

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A22 of the app plan (4.1, "A22 · Tools: Calendar and bookings"), the screen half, tier L (a screen with the pixel and canvas gates, legal and money dates on screen, rights per role) |
| Approved | The coordinator, 2026-12-10, from its lane queue once the A21 screen merged (PR 110), under Carson DeYoung's standing approval of 2026-11-06. Brief `docs/briefs/a22-calendar-screen.md`; the advisor plan gate was passed in round 2 |
| Goal | The brief's acceptance checks: `/tools/cal` draws the Calendar tab from the engine; the rail's P-10 shows the same feed; the booking contact can be set and copied; no sample data; the generated board and the design untouched |
| Branch | `claude/a22-calendar-screen`, pull request 118 |
| Effort | Recon 3 rounds, plan gate 2 rounds, 4 builds (T1 engine and T2 values in parallel, then T3 page, then T4 rail), 1 merge-conflict fix (Settings against A50), 1 review (0 blockers, 3 should-fix, 5 nits), 1 fix round |
| Wall clock | 2026-12-10, from about 03:38 UTC (branch made) |
| Provider wait, user wait | Not measured; user wait 0 |
| Cost | $0 |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None. The chips show the clocks' recorded days, and nothing is computed |

## Checks

| Check | Result |
|---|---|
| T1: `npm run typecheck`; integration a22-calendar, a15-sweeps | Clean; 47 passed |
| T2: `tools-values`, `tools-parity` | 61 passed |
| T3: typecheck; `npm test`; `words:check`; `port:check`; design-leftovers, port-isolation, shell-links; e2e a22-calendar and a21-tools | Clean; 3,711 passed; ok (4,594 keys each); 132 files match; 37 passed; 3 passed |
| T4: typecheck; `npm test`; `words:check`; `port:check`; e2e a22-calendar and a21-tools (one worker) | Clean; 3,717 passed; ok (4,597 keys each); 132 files match; 3 passed |
| After merging main (`9e0f453`): typecheck, `npm test`, `port:check`, `words:check` | Clean; 3,790 passed; 132 files match; 4,630 keys each |
| Defect found by review | The e2e decline step depended on order: it clicked Decline before the refetch after Accept. The fix round is below |
| Fix round: typecheck; `npm test`; `words:check`; integration a22-calendar; e2e a22-calendar with `--repeat-each=5 --workers=2`; a21-tools | Clean; 3,796 passed; ok; 29 passed; 10 of 10 passed; 1 passed |
| After the second merge of main (A45 words): typecheck, `npm test`, `words:check` (no duplicate keys) | Clean; 3,860 passed; 4,679 keys each |
| Second review round (re-check) | Two findings, fixed by the coordinator by hand: the reason sheet (cancel, decline) now holds the Calendar while it writes and reads; reopening the rail popup no longer flashes a refresh error. `rail-calendar`, `tools-values`, `live-popups`: 127 passed; typecheck clean |
| Done-gate e2e (hidden items and results asserted in the browser): a22, a21 and a49-settings with one worker; a22 repeated 3 times with two workers | 4 passed; 6 passed. New appointment, both Reschedule buttons, the three pinned lines and the head date line are not visible; a cancelled event reads "Cancelled: <reason>" with no actions; after the decline, Pending is empty |
| Plan's named tests | Feed per role: passed (integration). Booking accept, decline and match on seeded requests: accept and decline passed (e2e and integration), match passed in integration only (no screen control). Booking contact copied and refused when unset: passed (e2e). Tools default picture: not run here; the pixel gate runs in CI on the sample build |
| Run only in CI | `secrets:check`, `licenses:check`, `constants:check`, `sample:build`, the pixel gate and the canvas checks |
| CI on the final head | See pull request 118 |

## Open questions for Carson

See the change note, `docs/changes/2026-12-10-A22-screen.md`, "Open items for Carson". None blocks this task.
