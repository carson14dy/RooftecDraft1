# 2026-12-09: Port tool splits the page parts out of the board files

- **Root cause:** A49's live Settings route imported `Page` and `PageAfter` from the board file. That file's default export also imports the shell blocks (Header, Nav, Foot, Rail), so the bundler put those blocks in a chunk shared with `_office`, and the rail marker appeared in two chunks. Stubbing the board's default export brought the marker count back to 1, which confirmed the cause.
- **Change:** `tools/port/port.mjs` writes each board's `Page`, `PageBody` and `PageAfter` to `app/ui/generated/_pages/<Name>.tsx`; the board file imports and re-exports them, so existing imports keep working. The board file keeps only the imports its own outer markup uses.
- **Holds heading:** the Settings setting-detail sheet's "What it holds back" heading and paragraph are wrapped by an explicit rule (`GATED_HEADINGS` in `port.mjs`: board name plus exact heading) in `v.pgD?.holds ? <>...</> : null`. A18 keeps the holds list server-only, so the live page leaves it empty. The pinned design file is unchanged; the sample build still sets `pgD.holds`, so its picture is unchanged.
- **Files:** `tools/port/port.mjs`; 23 regenerated boards in `app/ui/generated/`; new `app/ui/generated/_pages/` (23 files); `docs/tasks/A1b-port-report.md`; `tests/unit/port-pages.test.ts`.
- **Unchanged:** no `.logic.ts` file and no `REWRITTEN` entry changed.
- 2026-12-09 (coordinator): shipped alone, before A49, so the other lanes merge main once.
