# Task record: move the AWS deploy trust to RooftecDraft1

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Move the AWS deploy role's GitHub sign-in trust from `carson14dy/SiouxFallsApp` to `carson14dy/RooftecDraft1`. Brief `docs/briefs/aws-deploy-trust.md`, accepted by the coordinator 2026-12-09; Carson renamed the repository on 2026-12-09 |
| Goal | The role trusts exactly `repo:carson14dy/RooftecDraft1:ref:refs/heads/main` with `StringEquals`, and no other repository or branch |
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

- A token subject built on the repository's number would survive a rename. It needs a GitHub setting and changes the check; not built, for Carson.
- The live role (if any) keeps the old trust until Carson runs `tofu plan` and `tofu apply`. Until then a deploy fails at sign-in, which fails closed. No live stack is claimed here.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | Not measured |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; no paid service used |
