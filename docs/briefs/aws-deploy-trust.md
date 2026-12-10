# Brief: Move the AWS deploy trust to RooftecDraft1

Project: Rooftec
Tier guess: L (it changes who AWS lets deploy)
Skill stack (DYT Brain, Skill stacks): Bug fix

## Goal
The deploy workflow can sign in to AWS again after the rename. The deploy role trusts exactly `repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main` and no other repository or branch.

Update 2026-12-10: GitHub's token for this repository carries the ID form of the subject (owner and repository each followed by `@` and their number), not the name form `repo:carson14dy/RooftecDraft1:ref:refs/heads/main` this brief first named. CloudTrail recorded the ID form on the refused sign-in; Carson approved and applied the ID-form trust live, and main follows it ([note](../changes/2026-12-10-deploy-trust-id-sub.md)).

## Why
Carson renamed the repository from `carson14dy/SiouxFallsApp` to `carson14dy/RooftecDraft1` and made it public (2026-12-09). GitHub's sign-in token names the repository by its current name. The role still names the old one, so every deploy would be refused, and nothing deploys until this is fixed. Pinning the new name exactly keeps the old rule: only `main` of this one repository may deploy. That matters more now that the repository is public and anyone can open a pull request against it.

## Scope
- In:
  - `infra/aws/iam.tf:152`: the trust condition's `sub` value.
  - `scripts/infra-check.mjs:65`: `GITHUB_SUB`, the value the setup check requires.
  - `tests/unit/infra-check.test.ts:176`: the expected message in the "a GitHub trust for every branch" case.
  - `.github/workflows/deploy.yml:13`: the comment that names the trusted subject.
  - `infra/aws/README.md`: a conditional step. If the stack already exists, `tofu plan` should show one in-place update to `aws_iam_role.deploy` (its trust policy), then `tofu apply`; if not, Step 6 picks the change up.
  - The task record and the change entry: `docs/changes/` once PR 77 is in, otherwise CHANGELOG.md.
- Out:
  - Any `tofu apply`, `tofu plan` against the real account, or other AWS call. Carson runs the apply.
  - The deploy workflow itself, and running it.
  - Historical documents that name the old repository (plan, decisions, research, archive, tasks). They are records.
  - The server folder `/opt/siouxfallsapp` (cloud-init, deploy/, ops/backup/, the README). It is a path on the server, not the repository's identity; renaming it would move a live install for no gain.
  - `toolkit/registry.json`'s brain note name (`SiouxFallsApp (repo)`). It belongs to the DYT Brain note and is not a trust setting.

## Context pointers
- Files: `infra/aws/iam.tf`, `scripts/infra-check.mjs`, `tests/unit/infra-check.test.ts`, `.github/workflows/deploy.yml`, `infra/aws/README.md`
- Prior decisions: A53 (the AWS setup files), CLAUDE.md "Before the first write" step 2 (public as RooftecDraft1, Carson 2026-12-09)
- Pattern to follow: the existing trust block in `infra/aws/iam.tf`; the infra-check rule that compares `sub` to `GITHUB_SUB`

## Constraints
- No credentials. Run only the local checks: `npm run infra:check` and the unit tests. OpenTofu is not installed here and no tool is added, so `tofu fmt -check` and `tofu validate` run in CI's "AWS setup files" job only.
- `StringEquals` stays (exact match, case-sensitive). Do not widen to `StringLike` or a wildcard.
- No new dependency or tool.

## Acceptance checks
- [ ] `grep -rni "carson14dy/siouxfallsapp" infra/ scripts/ .github/ deploy/ ops/` prints nothing (the test file keeps the old name once, inside the case that proves it is refused)
- [ ] `npx vitest run tests/unit/infra-check.test.ts` passes, including the cases that refuse a wildcard branch and another repository
- [ ] The infra check passes on `infra/aws/`, and fails if `iam.tf` still names `SiouxFallsApp`. Show that red run once, then the green one.
- [ ] CI's "AWS setup files" job passes `tofu fmt -check` and `tofu validate` on `infra/aws/`
- [ ] The CI "AWS setup files" job is green on the pull request
- [ ] The README step tells Carson the exact command and the one change the plan should show

## Open questions
- Letter case: GitHub puts the repository's name in the token as it is now, `RooftecDraft1`. The trust uses that case. If Carson renames it again, the trust breaks again. Recommended: keep the name (the plan's default). An alternative is a token subject built on the repository's number, which survives a rename. That needs a GitHub setting and changes the check, so it is listed here and not built.
- The live role keeps the old trust until Carson runs `tofu apply`. Until then a deploy fails at sign-in with "Not authorized to perform sts:AssumeRoleWithWebIdentity". That is safe (it fails closed), and it is expected.
