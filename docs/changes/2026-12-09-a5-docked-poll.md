# 2026-12-09: The docked-popup height check waits for the resize

- **Failure:** `tests/e2e/canvas-gate/a5-popups.spec.ts` ("docked at 900 tall: the top a fresh open gives") failed on PRs 69 and 82 with the same value, 77.625, and passed on PR 73.
- **Root cause:** after the last `setViewportSize` (480 to 900 tall) the test read the popup's top once. The browser's resize event can land after that call returns; the popup was still at its 480-tall top (28) while a fresh open at 900 tall gives about 105.6, a difference of 77.6. The `inside` check before it passed because 28 is already inside a 900-tall window.
- **Fix:** the final check polls, like the `inside` checks above it. The change is identical to the one on PR 80 (6463e83), so either merges cleanly after the other. The app's behaviour and the expected value are unchanged.
