# Task record: reference pictures compressed with oxipng

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Shrink the committed reference pictures losslessly with oxipng; add oxipng as a development tool; keep the 40 MB cap; confirm with the pixel gate that no pixel changed |
| Approved | Carson DeYoung, 2026-11-29, in this session: "use oxipng (option 1). Yes to adding it as a new tool. Keep the 40 MB cap and confirm with the pixel gate that no pixel changed." |
| Goal | `tests/visual/goldens/*.png` hold the same pixels in fewer bytes; new pictures arrive compressed; the compare is repeatable |
| Files | `scripts/pictures-compress.mjs`, `scripts/pictures-same.mjs`, `tests/unit/pictures-compress.test.ts`, `tools/port/render-canvas.mjs`, `tests/visual/remake.spec.ts`, `tests/visual/README.md`, `tests/visual/goldens/*.png` and `manifest.json`, `scripts/licenses.mjs`, `THIRD_PARTY_NOTICES.md`, `package.json` (one script), this record, CHANGELOG.md, CURRENT_STATE.md |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files. Effort: not measured |
| Branch | claude/pictures-oxipng, from main at 0974a3b |

## The tool

- oxipng 10.2.1 (MIT, Copyright (c) 2016 Joshua Holmer; LICENSE read in the crate). Listed in `scripts/licenses.mjs` and `THIRD_PARTY_NOTICES.md` as a separate tool, not an npm package, not in `package.json` dependencies, the app image or any client.
- Installed with `cargo install oxipng --locked --version 10.2.1` (the GitHub release download was refused by this environment's proxy, 403). The binary built here: SHA-256 `62ecb3c076651b281a5d1a86c8aac997d08d3b395ef02eefddc8b24e200650d2` (x86_64 linux, glibc; the hash is of this build, not of an upstream release asset).
- Flags, fixed in `scripts/pictures-compress.mjs`: `-o max --strip safe --nb --np --ng` (plus `-q`). All lossless. Never `--alpha` or `--scale16`. oxipng's default colour-type reduction stays on: 81 of the 115 pictures had an RGBA header (colour type 6) and 34 were already RGB (type 2) at HEAD (0974a3b); all 115 are now RGB (type 2), read from each file's IHDR byte 25. Every RGBA picture was all-opaque, so the decoded pixels are the same (alpha 255), which `tests/visual/png.ts` reads as the same pixels (alpha 255). The bit-depth, palette and grayscale reductions are off so the output stays 8-bit truecolour, the only kind the gate's reader accepts. Measured: with and without those three flags the total was the same, 24,509,209 bytes.
- The re-make (`npm run visual:remake`) refuses before rendering when oxipng is not found (`OXIPNG` or `PATH`), and writes each new picture compressed, with the manifest's `sha256` and `bytes` from the compressed file. Pictures whose pixels are unchanged keep their committed bytes. Inside the pinned image the binary is mounted read-only at its own path and passed as `OXIPNG`; that Docker path was not run here (no Docker daemon).

## Result

| Measure | Before | After |
|---|---|---|
| 115 pictures, bytes | 30,677,021 | 24,509,209 |
| goldens folder files incl. manifest.json (the size check's total) | 30,717,060 | 24,549,238 |
| Share of the 40 MB (41,943,040 bytes) cap | 73.2 % | 58.5 % |

Run time of `npm run pictures:compress`: 4 min 15 s wall clock, 16 min 47 s CPU, on this machine.

Manifest: only each picture's `sha256` and `bytes` changed (230 lines changed, 0 other fields; `design`, `made`, runtime, image, browser, heights unchanged).

## Checks

| Check | Result |
|---|---|
| `node scripts/pictures-same.mjs <the 115 originals> tests/visual/goldens` | 115 files compared, 0 differing pixels, 0 files differ or are missing (every picture printed "0 differing pixels") |
| Pixel gate (`npm run visual`) in the pinned image | Pass. Pull request 57, CI run 46326429841 (job 141546236987, head c5dae13), in the pinned image: all 115 cases 0 different pixels, self-test 75,683 different pixels, 117 passed in 4.1 min. Not run locally (no Docker) |
| `tests/unit/visual-gate.test.ts` "stay under the 40 MB cap", and the manifest hash and size test | Pass |
| `tests/unit/pictures-compress.test.ts` (synthetic: same pixels, other compression = 0 different; one changed pixel = 1; changed alpha counts; no lossy flag) | Pass |
| `npm run typecheck` | Pass |
| `npm test` | Pass (130 files passed, 1 skipped; 2,291 tests) |
| `npm run licenses:check`, `npm run secrets:check`, `npm run constants:check` | Pass |
| CI classifier (`scripts/ci-changes.mjs`) on this change | `visual=true`, `canvas=true`, `e2e=true` (the package file changed, so every pull-request job runs) |

Defects: none found.

## Exit lines

None touched.

## Time

| Field | Value |
|---|---|
| Wall clock | Not measured for the whole task; compression run 4 min 15 s |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 (oxipng is free; no paid service used; no CI minutes spent by this session) |

## Legal audit

oxipng 10.2.1, MIT: permissive, run unmodified as a separate development tool, not shipped (W9).

## Open items

- The pixel gate's CI run number on this pull request (Carson fills it in).
- The pictures' history: the old uncompressed pictures stay in git history; the repository does not shrink, only the working tree and later additions.
- The pinned oxipng is a local cargo build; nothing in CI installs it, so `visual:remake` needs it on the machine that runs it.
