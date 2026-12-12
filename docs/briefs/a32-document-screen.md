# Brief: A32 Document screen (customer document viewer)

Project: Rooftec
Tier guess: L (role refusals on money papers)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
A job's stored document opens on its own page, `/documents/:id`, drawn as the design's `Document` board: the slim bar, the chip, the fingerprint, Back, the role refusal panels, the "not on file" panel, the left-off list, and the paper itself.

## Why
Plan row "A32 · Customer document viewer" (`docs/plan/rooftec-app-plan.md:1666-1673`, approved by Carson 2026-11-17). The engine (`server/documents.ts`) already lists a job's documents by role and the shell already builds `/documents/<id>` (`app/shell/links.ts:163-165`), but no page answers that address.

## Scope
- In: one-document read and file routes; the page; Document links from the shell and the Overview's documents list; the plan's tests.
- Out: sending by email or text (P-31 send sheet: held, open item); the customer link page; new templates; any change to stored documents or their fingerprints.

## Decisions (coordinator, 2026-12-12; recorded as dated lines in the change note and the decision register)
1. **The paper is the stored file's own lines.** Every response carries `X-Frame-Options: DENY` (`server/frame-guard.ts:43`), so no PDF frame. The paper area draws the lines read back from the bytes the file route serves (`pdfLines`, `server/pdf.ts:230`), the way the Quote tab shows a stored version (A31a, `server/quotes.ts:900`). Download and Print open the file route in its own tab. The paper therefore cannot differ from the fingerprinted file. The design's drawn-paper blocks (headings, tables, totals) are not rebuilt: "screen done for every kind" is not met for the paper region, and the task record says so.
2. **One read path for list, viewer and file.** `GET /api/documents/:id` and `GET /api/documents/:id/file` find the row through the list's own code (`storedRows`, `capsOf`, `mayOpenRow`, `heldBack`), so the list and the viewer cannot disagree. The per-kind routes are unchanged. No role gains `closeout.read`, `material.read` or `permit.read`.
3. **The General contractor (Jaran)** opens the pick list, the work order, the inspection report, the certificate and the warranty, and is refused on a quote, an agreement, a change order, an invoice, a receipt and a credit memo: the plan row's rule. `docs/spec/permissions.md` says nothing either way, so the dated line cites the plan row. Both on-request renderers are safe by construction (`server/pick-list.ts:7`, `server/inspection-report.ts:3`); the test still reads his five kinds' lines.
4. **Work order:** no PDF is stored. Its lines come from the stored `content_json` through a pure function; the file route renders them with `textPdf` on request. Its fingerprint is the stored `content_sha256` (the content, not the rendered bytes).
5. **Chip:** a stored kind shows "Stored". The pick list and the inspection report are printed on request and have no stored hash: no chip and no fingerprint. "Superseded" is unreachable (the list filters superseded rows). "Preview" is not used.
6. **Not the app's own text PDF** (a job file upload, or an agreement document whose renderer is not the app's text PDF): no paper. The page shows the panel with a Download link to the file route, which serves it as an attachment, as its current route does. `pdfLines` never reads foreign bytes.
7. **Layout:** the board is bare (no office frame) but needs the viewer's role, the kit sheet, popups and toasts. The route is its own module that reads the viewer the way `_office.tsx` does and loads the kit and live sheets, with no shell. No routed layout today is both bare and viewer-aware.
8. **Certificates and warranties for Sales, the Project manager and Crew:** the engine holds them back (`heldBack`, `server/document-rows.ts:62`), the design lets Sales and the Project manager open them. Follow the engine; open item for Carson; the parity test carves it out.
9. **Send by email / Send by text:** drawn by the design, held (not live) until the send sheet exists. Open item.

## API contract (T1 builds it, T2 consumes it)
`GET /api/documents/:id` (action `company.read`; checks in the handler):
- 200 `{ document: { id, kind, title, jobNumber, projectId, createdAt, stored: boolean, fingerprint: { short, full } | null, file: "/api/documents/<id>/file", downloadOnly: boolean, pages: string[][] | null, may: { send: false } } }`. `fingerprint` is null for the General contractor and for on-request kinds. `pages` is null when `downloadOnly`.
- 403 `{ error: "refused", reason: "gc" | "owner" | "own" }` with nothing else (no title, job number or fingerprint).
- 404 `{ error: "not_found" }`: an unknown id, another company's id, or a job outside the actor's scope (a General contractor not assigned to the job).

`GET /api/documents/:id/file`: the same checks; the stored bytes (or the on-request render), `inline` for the app's own text PDFs, `attachment` for the rest.

## Context pointers
- Engine: `server/documents.ts:49-80` (ROWS_SQL), `:179` (documentsOfJob), `:210` (routes); `server/document-rows.ts` (titles, heldBack, short fingerprint); `server/authorize.ts:348-358` (paper groups).
- Renderers: `server/pdf.ts` (textPdf, pdfLines), `server/pick-list.ts`, `server/inspection-report.ts`, `packages/domain/src/work-order.ts:179` (decodeWorkOrder).
- Design: `design/canvas/v1/Document.dc.html` PAGE:LOGIC (~8267-8325), KIT:PAPER (~8071-8085, template ~948-965).
- Pattern: A49 Settings (`app/pages/settings/`), A29 Lead (`app/pages/project/lead/`), A31a Quote (`app/pages/project/quote/`).

## Acceptance checks
- [ ] `npx vitest run -c vitest.integration.config.ts tests/integration/a32-document-screen.test.ts` passes:
  - [ ] Jaran (role `general_contractor`, assigned): 200 on `/api/documents/:id` and `/file` for the pick list, work order, inspection report, certificate and warranty; 403 `reason: "gc"` on both routes for a quote, agreement, change order, invoice, receipt and credit memo.
  - [ ] Jaran on a job he is not assigned to: 404 on both routes.
  - [ ] The role-by-kind table: list-visible equals viewer-allowed equals file-allowed for every role and kind; every cell where the per-kind route differs is named in the test.
  - [ ] For each stored PDF kind, sha256 of `/file` bytes equals `fingerprint.full` and the stored `sha256`.
  - [ ] FX14 case: the General contractor's and Crew's responses carry no amount, owner name, mailing address or contractor name; his five kinds' lines hold none of them.
  - [ ] No internal figure, constant ID or draft value on any customer document's lines; the design's own cancellation sentence appears on no stored document.
- [ ] Unit: the bag builder, its parity with the board's legacy logic (role refusals, chip, fingerprint, Back), key coverage and hydration; `tests/unit/shell-links.test.ts` with Document in REPLACED; `tests/unit/client-bundle.test.ts` forbids the server module.
- [ ] `npm run typecheck`, `npm test`, `npm run port:check`, `npm run words:check`, `npm run build`.
- [ ] e2e: Owner opens a stored quote at `/documents/:id` and sees the paper's lines and the fingerprint; Jaran opening the same id sees "This document is for the office and sales."

## Open questions
None blocking. Open items: decisions 8 and 9.
