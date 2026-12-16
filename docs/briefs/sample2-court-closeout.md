# Brief: Sample 2f (PR B): Sample Court homes past signing, to closed out

Project: Rooftec. Tier L (agreements, money, closeout documents). It follows [sample2-court-projects](sample2-court-projects.md) (PR A, #327, merged).

## Why
Carson, 2026-12-16 (through the coordinator), verbatim:
- "I also want you to treat each of the houses in the sample neighborhood as a project."
- "After you are done generating the homes, inspection photos, customer information, and customer wants and needs, all documents signatures. And all other information needed from projects. Put it all into a zip folder so I can put it all into a local app."

## Settled by the re-walk (2026-12-16)
A walk on the production path, with no database seams, ran from an approved sample quote to "closed" in four variants. Every step was on the same day, with no backdating.
- **No company legal details:** the agreement answers 409 `required_fields` (S49). Add never writes them, so it holds there.
- **Legal details set, labor warranty years unset:** everything runs through the completion certificate. The warranty document answers 409 `labor_years_not_set`; paperwork and closing then hold too. Add never writes the years, so it holds there.
- **The open cancellation window and `mail_grace_unset`** (a Montana value that is not set) answer 409 `order_hold`. That covers material purchase, receipts, a change order's material order, and the readiness sign-off. None of them is needed to close, so they are held steps on every signed lot.
- **Closing needs a permit record:** a final inspection passed, or "not required" with a reason.
- **A decking change order works on a sample job:** prepare, approve, the return file, accept. Nothing is delivered.
- **Four PDFs print no SAMPLE line:** the inspection report, the pick list, the work order and `job-record.pdf`.

## The lots (lot 7 is not touched: the walk specs drive it)
| Lot | Target | Steps beyond PR A |
|---|---|---|
| 8 | quoted and approved | none (as merged) |
| 9 | signed with a deposit | agreement (acknowledged `legal.rule_set_unknown`), in-person hand-over, practice signature, executed; payment schedule summing to the contract; deposit invoice and a settled deposit payment; receipt |
| 10 | in production, mid tear-off | lot 9's steps; permit drafted then pulled; install schedule entry; work order; one work day; decking change order accepted; the phase photos "during"; material purchase held (`order_hold`) |
| 11 | come-back lead | none (as merged) |
| 12 | closed out, warranty and certificate | lot 10's steps; permit completed with a passed final inspection; the phase photos "after"; the six closeout checks; physical completion; completion certificate; warranty record and warranty document; paperwork; the remaining installments paid; closed |

Each lot is a prefix of one walked pipeline. Every step reads first and acts only when the lot is behind, because bodies carry revisions and expected heads.

## Rules
- **Never write:**
  - company legal details;
  - labor warranty years;
  - Montana values;
  - real brand names. The warranty product is "Sample architectural shingle", in the lot's new colour from the phase manifest.
- **Acknowledge only listed warning keys:** an allow-list per step; any other key holds the step with that key. Each key in the list is a dated choice in the change note.
- **Money:**
  - Amounts come from the contract total the API returns (`GET /api/projects/:id/payments` `summary.contract`), never a hard-coded figure.
  - Deposit about a third and progress about a third, in whole dollars; final is the remainder.
- **The permit:**
  - Every permit number reads SAMPLE.
  - Lot 12's final inspection is "passed" with the note "Sample: made up. No City record." This reverses PR A's "no City result is invented" for the closed-out lot only, as a dated choice.
- **Holds:**
  - **`required_fields` and `labor_years_not_set`** are holds the Owner can lift. A lot held by either gets no closing marker, so the next Add picks it up where it stopped. The page words say so.
  - **`order_hold`** is a lasting hold. It does not stop the marker.
- **The marker goes to version 3.** A version 2 sample answers "Remove the old sample job first, then Add."
- **The four PDFs without a SAMPLE line** gain one when the job is a sample, the same `sampleNote` line the other papers print. Real papers stay byte-identical.
- **Phase photos:** fixtures/sample-missoula/culdesac-phases (sample 6, #316) are bundled the way the cul-de-sac is (a lazy Vite glob, and a `.dockerignore` negation; the Dockerfile and `app/routes.ts` must not name "sample").
  - "before" goes on every lot with a site visit, "during" on 10 and 12, and "after" on 12, each in its manifest stage.
  - Measure Add's time. If it passes 20 s locally, keep the before photos to the signed lots and record that.
- **Nothing sends.** No migration is planned. If `sample_no_send` refuses a step, hold it; do not widen the guard here.

## Tests (all needed before ready)
- **Two worlds.**
  - A fresh company: lots 9, 10 and 12 hold at `required_fields`, and nothing is invented (company and legal rows unchanged).
  - A company where the TEST sets the legal details and years through the Owner's routes (406-555-01xx phone): lot 9 is executed with the deposit, lot 10 is in production and lot 12 is closed.
- **The resume path.** Add with no details, then the test sets them, then Add again: the held lots move on.
- **Version 2 to version 3.**
- **The bytes of every new PDF hold "SAMPLE":** contract, notice, execution record, invoice, receipt, pick list, work order, change order, certificate, warranty, inspection report and job record.
- **Nothing sends:** delivery statuses, `signed_link`, `review_request` and queued pg-boss send jobs.
- **Real totals are unchanged.** Re-run the #319 aggregates list, now with sample payments, invoices, a change order, a material order and a closed job present.
- **Remove after a closed-out lot** leaves every table as before, append-only money rows included, and deletes every blob (return files, payment and closeout documents, phase photos).
- **Export on lot 12:** list what is in the zip.
- **Other lanes' tests still pass:** `sample-walk-front`, `sample-walk-back`, `sample7-bundle`, `sample-court-projects`, `sample-job`.
