# A32, customer documents (2026-12-10)

- Mission: A32 Customer document viewer, split under the size rule of plan 4.1 into A32b (English wording templates and renderer), A32c (Spanish wording versions) and A32 (the engine). Tier L; chain of command; plan gate by the advisor on 2026-12-10. The plan's task count goes from 72 to 74.
- Who: builder, checker, reviewer and fixer per part; advisor gates: plan and done. Coordinator tiered and accepted.
- Status by part:
  - A32b, PR 105: merged. Renderer in `packages/domain`, 19 English templates, saved statute text.
  - A32c, PR 106: merged. 19 Spanish wording versions, stored with fingerprints.
  - A32, PR 111: waiting on A31a (PR 104) before merge. Its CI was green on `1440f6d`; the done-gate changes run in CI on the next head.

## How the templates are made and checked

- `scripts/document-templates.mjs` copies each printed section out of `docs/reference/legal/drafts/` into `packages/domain/src/document-templates.generated.ts`. Nothing is retyped.
- `npm run templates` writes the generated file. `npm run templates:check` fails on drift from the drafts, and on any Spanish file that is missing, extra or stale.
- Each template has a manifest entry with a SHA-256 fingerprint; a document stores the version it printed.
- Parts not switched on are cut by marker and listed with their reason. The renderer is pure; `printMoney` never prints $0.00 for an unknown.

## Saved statute texts and the two allowed differences

- Statute text was read again on 2026-12-10 from the State's and Cornell's public pages and saved in `docs/reference/legal/statutes/`. The 16 CFR 701.3 sentences are saved as `cfr-16-701.3.txt`.
- The test compares each "statute's words" block with the saved text. Exactly two differences are allowed, both in the door-to-door form:
  - "YOUR RESIDENCE" where the State's text reads "YOU RESIDENCE";
  - the federal words "OR SEND A TELEGRAM".
- Any other difference stops the task for Carson.
- Neither statute publishes a Spanish text. The Spanish statutory forms are translated sentence by sentence and are for counsel to confirm.

## General contractor paper rule

- The General contractor opens the pick list, the work order (on jobs he is assigned to), the inspection report, the certificate and the warranty.
- He is refused the quote, agreement, change order, invoice, receipt and credit memo.
- Carson's question 34 says "unless the Owner or an Admin adds it". Stored grants therefore count: a stored Customer amounts (Read) permission opens the quote, agreement, notice, execution-record and change-order papers; a stored Payments (Read) permission opens the invoice, receipt and credit memo.
- The rule is one check in `server/authorize.ts`, applied to the list, search and routes alike. The pick list carries no price.
- The General contractor's sweep test now assigns him to a job, so it reads his assigned-job answers instead of refusals.

## Decisions for Carson's yes

- Practice mode: all 23 drafts are the app's templates for practice mode, with "pending counsel" in the footer only. No real customer signs until counsel has reviewed the short list. (Carson, 2026-11-17, question 43; recorded by the coordinator.)
- No emergency work authorization is issued (question 45, default Path B). Urgent work goes on an ordinary agreement. (Default, coordinator.)
- A change order stays a practice copy until counsel says whether it carries its own right to cancel (question 47, default). (Default, coordinator.)
- The excise sentence prints under each total, for the accountant to confirm (question 48, default). (Default, coordinator.)
- The company signer on the certificate of completion is the Owner or an Admin (question 55, default). (Default, coordinator.)
- "License" and "color" print on customer documents (question 56). (Coordinator, from the word list.)
- Spanish papers are $0 translations in practice mode, with no paid translation (Carson's rows W38, W40, W59; coordinator).
- The General contractor paper rule with the stored-grant reading of question 34 (coordinator, at the done gate).

## Next

- Open items for Carson:
  - Confirm the default readings of questions 45, 47, 48 and 55 by dated line.
  - Give the license numbers that question 59 requires before any real agreement.
  - Decide whether the D02 sentence about separate emergency authorizations stays.
  - Decide whether D09's "Carson will call back at {{company_phone}}" keeps the name. Under rule 1.4j the name belongs in a field.
  - Approve or change the Spanish wording and the statutory Spanish forms with counsel's short list.
- Open for A32 itself:
  - The screen (`app/pages/document/`), the sender for document emails, and the switch of old renderers to the drafted wording (A33 onward) are not built, so A32 is not done by the plan's "Done when".
  - The changed-price display needs A31a.
  - `docs/spec/permissions.md` names no rule for the certificate, warranty and cancellation notice for Sales, the Project manager and Crew. The list holds them back; an open-items line records it.
  - The direct job-file route still serves a supplier receipt file to the General contractor. A job-files task closes it.
  - The search group reads at most 500 candidate rows before the per-role filter.
  - Spanish server labels for the list ("not set", "not assigned", document titles) need twins before Spanish papers are filled.
- Records: `docs/tasks/A32{b,c,}.md`; change notes `docs/changes/2026-12-10-A32{b,c,}.md`.
