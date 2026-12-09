## 2026-12-09: AWS deploy trust and stack order

### Deploy trust

The deploy role trusts `repo:carson14dy/RooftecDraft1` on main only, by exact match (`StringEquals`). Files: `infra/aws/iam.tf`, `scripts/infra-check.mjs`, `tests/unit/infra-check.test.ts`, the comment in `.github/workflows/deploy.yml`, and the README troubleshooting. The CHANGELOG's open item about the old trust name is done in code, pending Carson's `tofu apply`.

### Carson's decision, 2026-12-09

"lets create it now with ability to consistently update it"

- The go-live AWS stack is created now, with `rehearsal` off. The AWS rehearsal (A53b) is dropped; rehearsals are local.
- Main's mix of new and old screens is deployed for Carson only, with synthetic data. No customer and no real use until A54's conditions (A51 done; first real job after A55).
- After each green merge the coordinator session presses "Run workflow" on main. A push never deploys by itself.
- `create_dns_records = true` is recommended now, so Caddy gets a real certificate for `app.rooftecstudio.com`. `enable_email` stays off until A54.
- Carson runs `tofu` himself on his desktop (Omen). No session runs plan or apply.

### Open items

- A token subject built on the repository's number would survive a rename. It needs a GitHub setting; not built, for Carson.
- Deploys fail closed (at sign-in) until Carson applies the new trust, and there is no role at all before the stack exists.
