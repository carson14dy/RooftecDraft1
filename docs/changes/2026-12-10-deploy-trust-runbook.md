## 2026-12-10: The runbook's sign-in entry names the ID-form subject

- **Why:** after PR 99 (`docs/changes/2026-12-10-deploy-trust-id-sub.md`), the troubleshooting entry for a refused deploy sign-in in `infra/aws/README.md` still said the role trusts the repository's name and expected one `tofu plan` change for the rename.
- **Change:** that entry now names the trusted ID-form subject `repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main` (`StringEquals`), says that a rename or transfer of the repository or its owner changes the subject, and gives the fix: read the refused subject from CloudTrail, change `iam.tf`, `GITHUB_SUB` and the tests, merge on green, then `tofu plan` (one in-place trust change) and `tofu apply`. It never widens the trust.
- **Open item:** the ID form still holds both names, so a rename or transfer breaks deploy sign-in until the trust is changed again. That is read from the subject string; it has not been tested.
- **Not done here:** no `tofu` command, AWS call or deploy. Documentation only; tier S.
