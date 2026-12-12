## 2026-12-12: A42c T0, the page-only re-pin of the canvass phone board (pixel-identical)

Brief: [docs/briefs/a42c-canvass-phone.md](../briefs/a42c-canvass-phone.md), "Plan gate round 1 findings" and "Plan gate round 2" (on branch claude/a42c-canvass-phone). Rules: A25a's re-pin (docs/changes/2026-12-09-a25a-dashboard.md).

### What changed
Four whole text nodes of `design/canvas/v1/Canvass-Phone.dc.html`, all inside `PAGE:CONTENT`, became bag holes. The page's own `PAGE:LOGIC` returns the old string from `pageVals()`, so the sample renders byte for byte as before. Old text, by hole:
- `pgHeading`, the heading: "East side".
- `pgMapStreetLabel`, the map's street label: "S Sycamore Ave".
- `pgOrderHint`, the list hint: "12 doors in street order. A struck door is Do not knock."
- `pgTimesHint`, the history hint: "Times are Central."

No KIT or SHELL block and no other design file changed.

### Pin
`dbe0167c1578c0a5feb4f56f0f8ebd31bbbca8dccfd37f9bfe3a87bc9eb2c136` to `ee8a0a24610d4eeb291a9d1dbbddee233de8c598ea747b0add0954c6bacdb376` in `design/canvas/v1/SHA256SUMS` and the `design` field of the 13 Canvass-Phone entries of `tests/visual/goldens/manifest.json`. No picture and no other manifest value changed. `npm run port` rewrote only the Canvass-Phone generated files, its page sheet header and the port report's counts.

### CSS-wrapper audit
A text hole renders as `span.sc-interp`. Rules over the four holes' ancestors in the page sheet, tokens, shell and kit: `.pg-tt`, `.pg-h1`, `.pg-ml` and `.pg-hint` are plain rules with no descendant `span` or `*`. `.pg-ml` is itself a span but a direct child of `.pg-map`, which has no `span` rule. `.pg-mcap span` and `.pg-rx span` do not contain these holes. No hole was dropped. The hole audit's guard 3 checks the same, with no exemptions.

### Hole audit
`tests/unit/repin-text-nodes.test.ts` gains a Canvass-Phone entry (no exemptions); it takes an optional `source`, because this board is "bare" and its generated file is `app/ui/generated/Canvass-Phone.tsx`, not under `_pages/`.

### Checks (local)
- `npm run port:check`: 131 generated files match a fresh port.
- `npm run port:verify-canvas`: all checks pass.
- `npx vitest run` on repin-text-nodes, a1a-pin, design-leftovers, port-isolation: 4 files, 93 tests pass.
- `npm run typecheck`: clean.
- `npm test`: 4775 passed; 1 unrelated failure, `font-host.test.ts` (this worktree has no `node_modules/@fontsource` files).
- The pixel gate and canvas checks run in CI.
