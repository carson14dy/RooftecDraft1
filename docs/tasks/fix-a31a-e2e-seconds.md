# Task record: flaky A31a end-to-end test (datetime-local seconds)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Main CI on 673a518 (2026-12-10) failed `tests/e2e/a31a-quote.spec.ts:321` with "Malformed value". Tier S (one test line) |
| Approved | The coordinator, 2026-12-10, under Carson DeYoung's standing approval (2026-11-06) |
| Cause | The test fills a `datetime-local` input with a time that includes seconds. When the seconds are 00 Chromium stores HH:MM, so Playwright reads back a different string and throws. Reproduced in the pinned Chromium: `T14:41:00` throws, `T14:41` and `T14:41:07` store as typed |
| Fix | Drop a trailing `:00` before filling (PR 151, merged as 45ebd44) |
| Effort, wall clock, waits | Not measured |
| Cost | $0 |
| Checks | `npm run typecheck`: passed; secret scan clean; PR CI green; main's failed job rerun green |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
