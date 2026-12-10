## 2026-12-10: A47 P2, re-pin of Index.dc.html (date, time and the restore window as holes)

Brief: [docs/briefs/a47-index-screen.md](../briefs/a47-index-screen.md), re-pin bullet and ticket P2. Rules: A25a, A27a, A28 re-pins ([2026-12-09-a25a-dashboard.md](2026-12-09-a25a-dashboard.md)).

### Pin hash
`design/canvas/v1/SHA256SUMS` and the `design` field of the 11 `Index` entries of tests/visual/goldens/manifest.json: `c3595fc9395ed7eea1c101f0c46e5c19924173d2fde7ade17c7bf5b43e252310` to `3ea4c988316342ad27baecefb75b1aa5ec8f9fa67556e74dc47eba8d0eddd3ac`. No other pin moved; no golden picture changed.

### Holes (each a whole text node; old text)
Design logic (PAGE:LOGIC, before `pgReady`) returns exactly the old strings, so the sample renders the same.
- `pgDateLine`: "Saturday, November 14 · 10:12 am Central · Everything on file" (`NOW.line + ' · Everything on file'`), `div.pg-hdt > p`.
- `pgAsOfText`: "As of 10:12 am" (`NOW.asOf`), `span.sh-asof` in the section header (offline only).
- `pgArchiveNote`: "Retired jobs stay here for 90 days. Retention after 90 days: " (trailing space kept), `p.pg-note`, before the retention chip button.
- `pgDeletedNote`: "Deleted jobs stay in this list for 90 days. After that the Owner or an Admin can still restore one under “Deleted more than 90 days ago”. Delete for good asks for its P-number.", `p.kit-p`.
- `pgOldLabel`: "Deleted more than 90 days ago", the chip button in `.pg-chips`.

Kept literal: none. Other "90 days" text lives in the design's logic (`pgCount`, `emptyText`, `plus90`) and in the shell's sheets and catalogue, not in `_pages/Index.tsx`; they are not part of this ticket.

### CSS audit
`tests/unit/repin-text-nodes.test.ts` has an Index entry (five holes). Over the four sheets (tokens, shell, kit, app/styles/pages/Index.css) no rule ending in `span`, `*` or a bare pseudo-class reaches any hole's wrapper (descendant, child and sibling selectors checked over each hole's ancestors; no exemption). `.pg-note` is a flex container: a text node and a wrapper span are both one flex item, and the pixels agree.

### Live keys for the page to set
- `pgDateLine`: the real date line, e.g. "Saturday, November 14 · 10:12 am Central", plus " · Everything on file" if the page keeps that suffix.
- `pgAsOfText`: "As of <time>" taken after mount (shown only offline).
- `pgArchiveNote`: "Retired jobs stay here for N days. Retention after N days: " from the server's restore window.
- `pgDeletedNote`: the Deleted explanation with N from the server's window.
- `pgOldLabel`: "Deleted more than N days ago".

### Checks
- `npm run port` (5 files written), `port:check` (131 match), `port:verify-canvas` (all pass), `tests/unit/a1a-pin.test.ts` and `repin-text-nodes.test.ts` (67 passed), `npm run typecheck`: pass.
- Pixels: `npm run sample:build` on 5b587fb0 (separate worktree) and on this change; all 11 Index visual cases shot with the gate's own `shoot()` in the same local Chromium (index-1440x900, index-390x844, index-eli, index-export, index-first-use, index-gabe, index-gc, index-loading, index-merge, index-offline-390x844, index-pm): every PNG byte-identical, 0 different pixels. The Archive and Deleted tabs are in no case; the CSS audit covers them. The pixel gate runs in CI.
