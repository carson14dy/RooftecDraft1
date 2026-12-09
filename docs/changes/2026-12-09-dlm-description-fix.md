# 2026-12-09: The snapshot schedule's description AWS accepts

- **Found by Carson's first `tofu plan` on Omen (2026-12-09):** AWS refused the snapshot policy (`aws_dlm_lifecycle_policy.daily`, `infra/aws/compute.tf`) with "invalid value for description". AWS allows only letters, digits, spaces, hyphens and underscores in that field, and the description held `:` and `,`.
- **Fix:** the description reads `"${local.name} daily snapshot of the server disk 7 kept"`. Nothing else in the stack changes; the policy is not yet created anywhere.
- **Guard:** `scripts/infra-check.mjs` now refuses a snapshot policy description outside `[0-9A-Za-z _-]`, and `tests/unit/infra-check.test.ts` has a case that proves it.
- **Not a problem:** the deploy trust on main already names `repo:carson14dy/RooftecDraft1:ref:refs/heads/main` (merged in PR 79, b1f8fc6). A clone at 255ff81 predates it; `git pull` fixes that.
- Tier: infra, handled as a small hotfix by the coordinator (one-line change plus its check), with the checker; no product rule or fixture value changes.
