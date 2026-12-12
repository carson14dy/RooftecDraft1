---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A42c canvass phone

**What:** `/canvass/phone` is the canvasser's phone page (Owner, Admins, Project manager, Sales; not the General contractor or Crew): today's doors in street order, door results and Do not knock with a reason. Pull request 163 on `claude/a42c-canvass-phone`; the re-pin was pull request 160. Cost $0.
**Offline rules:**
- The phone stores only an allow-list: door id, point, latest status, Do-not-knock flag, site address, `asOf`, licence dates, the viewer's membership id, name, role and time zone. No door history, Do-not-knock reason or member name.
- A result is queued on the phone (IndexedDB `rooftec-canvass`) and sent once, byte for byte and in order, per member, with an idempotency key. 201 or a replay removes it; a refusal moves it to held with the server's words; a network error or 5xx keeps it and backs off (the signal coming back forces a send). Sends time out at 30 s.
- The phone's own time is kept as `observed_at` only when it is between 7 days ago and 5 minutes ahead, else null (accepted).
- Sign out clears the stored doors. A note draft stays in the page only.
**Port-tool rule:** a bare board's design links must go through `hr(v, file)`, so `tools/port/port.mjs` passes the link option for bare boards and the bag must give `$link` (`app/shell/links.ts` `shellHref`). Otherwise `href="X.dc.html"` reaches the production bundle and `draft:check:prod` fails. The next bare board to go live must do this.
**Open for Carson:** walk-list weights CNV-1 to CNV-10; the Project manager's canvass rights; the 3 km storm alert and smallest hail size; no mailing-address slot in the drawer; the General contractor can infer a Do-not-knock building; arrival order; the site address stored on the phone; held results have no dismiss; Spanish rows need review; no entry point to the phone.
**Record:** docs/tasks/A42.md; change note docs/changes/2026-12-12-a42c-canvass-phone.md.
