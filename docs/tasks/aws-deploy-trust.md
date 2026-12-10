# Task record: move the AWS deploy trust to RooftecDraft1

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Move the AWS deploy role's GitHub sign-in trust from `carson14dy/SiouxFallsApp` to `carson14dy/RooftecDraft1`. Brief `docs/briefs/aws-deploy-trust.md`, accepted by the coordinator 2026-12-09; Carson renamed the repository on 2026-12-09 |
| Goal | The role trusts exactly `repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main` (the ID form, since 2026-12-10; first built as the name form `repo:carson14dy/RooftecDraft1:ref:refs/heads/main`) with `StringEquals`, and no other repository or branch |
| Files | `infra/aws/iam.tf`, `scripts/infra-check.mjs`, `tests/unit/infra-check.test.ts`, `.github/workflows/deploy.yml` (comment), `infra/aws/README.md` (Troubleshooting entry), this record |
| Effort | Not measured |

## Checks and defects

| Check | Result |
|---|---|
| `node scripts/infra-check.mjs` with the new `GITHUB_SUB` and the old `iam.tf` (red) | Failed: "iam.tf: github_trust: the GitHub trust must require sub exactly repo:carson14dy/RooftecDraft1:ref:refs/heads/main" |
| The same, after `iam.tf` changed (green) | Passed: "infra/aws is inside the approved setup." |
| `npx vitest run tests/unit/infra-check.test.ts` | Passed: 133 of 133 tests, including the new old-name refusal case |
| `tofu fmt -check`, `tofu validate`, CI "AWS setup files" job | Not run here (OpenTofu is not installed); CI runs them |

No defects found.

Exit lines: none touched.

## Scope note

The scope grew on 2026-12-09 by Carson's decision to include the plan, runbook and state changes for creating the stack now (see `docs/changes/2026-12-09-aws-deploy-trust.md`).

## Open items

- A token subject built on the repository's number would survive a rename. It needs a GitHub setting and changes the check; not built, for Carson. Since 2026-12-10 GitHub sends the ID form for this repository (see the follow-up below), which adds the numbers but still carries both names, so a rename still changes it.
- The live role (if any) keeps the old trust until Carson runs `tofu plan` and `tofu apply`. Until then a deploy fails at sign-in, which fails closed. No live stack is claimed here.

## Follow-up 2026-12-10: the ID-form subject

GitHub's token for this repository carries `repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main`; CloudTrail recorded it on the refused `AssumeRoleWithWebIdentity` call. Carson approved and applied that one-line trust change live on 2026-12-10 from his own machine. Main now matches: `infra/aws/iam.tf:152`, `scripts/infra-check.mjs:65` (`GITHUB_SUB`), `tests/unit/infra-check.test.ts:177-178` (the case for the old name form now refuses the name form), the comment at `.github/workflows/deploy.yml:13`. `StringEquals` stays. The owner number 295004403 and the repository number 1441473622 were read from the GitHub API (`repos/carson14dy/RooftecDraft1`) in this session. Note: [2026-12-10-deploy-trust-id-sub](../changes/2026-12-10-deploy-trust-id-sub.md). No `tofu` command and no AWS call ran here.

| Check (2026-12-10) | Result |
|---|---|
| `node scripts/infra-check.mjs` with the new `GITHUB_SUB` and the name-form `iam.tf` (red) | Failed: "iam.tf: github_trust: the GitHub trust must require sub exactly repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main" |
| The same with the ID-form `iam.tf` (green) | Passed: "infra/aws is inside the approved setup." |
| `npx vitest run tests/unit/infra-check.test.ts` | Passed: 134 of 134 |
| `npm run typecheck` | Passed |
| `npm test` | Passed: 198 files, 3,367 tests (5 skipped, 1 todo) |
| `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` | Passed |
| `tofu fmt -check`, `tofu validate` | Not run here; CI's "AWS setup files" job runs them |

Exit lines: none touched. Wall clock, provider wait, user wait, effort: not measured. Cost: $0.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | Not measured |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; no paid service used |
