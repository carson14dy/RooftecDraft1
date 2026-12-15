# Hosting on AWS (OpenTofu)

These files set up Rooftec's server on AWS: one small server that runs the app, its database and Caddy (automatic
HTTPS), with photos, backups and the deploy package in three private S3 buckets. They are written for
[OpenTofu](https://opentofu.org), which is free. **You run them, on your own computer.** A session never does,
and merging this folder creates nothing in AWS. The plan behind them is `docs/plan/rooftec-app-plan.md`, section 3.

```
Internet ──► security group (80/tcp, 443/tcp, 443/udp; no port 22)
                │
          EC2 t4g.small, Ubuntu 24.04 arm64 (2 CPU, 2 GB, 40 GB encrypted disk, fixed address)
                │   server role: photos (put, get, list under companies/) · backups (put, get, list) · deploy package (get) · Systems Manager
          Caddy :80/:443  ──►  app container (port 3000)  ──►  db container (PostgreSQL 18 + PostGIS)

GitHub (main branch only) ──► short-lived sign-in ──► deploy role ──► deploy bucket + one command to this one server
```

| File | What it makes |
| --- | --- |
| `versions.tf` | OpenTofu 1.13.x, the AWS provider pinned to one version (`.terraform.lock.hcl` holds its hashes), the default tags |
| `variables.tf`, `terraform.tfvars.example` | The settings, and the three switches (all off): `rehearsal`, `create_dns_records`, `enable_email` |
| `network.tf` | The default network, found by lookup (nothing is created), and the one firewall |
| `compute.tf` | The server, its disk, its fixed address, the daily snapshots (go-live only) |
| `storage.tf` | Three private buckets: photos, backups, deploy package |
| `iam.tf` | The server's role, GitHub's sign-in link and the deploy role, the snapshot service's small role |
| `dns.tf` | `app.rooftecstudio.com` (`rehearsal.` while the rehearsal switch is on), in the zone that already exists |
| `email.tf` | Document emails and their six DNS records, only with `enable_email` |
| `budget.tf` | The $30 monthly budget, alerts at 50, 80 and 100 percent |
| `outputs.tf` | The address, the server's ID, the bucket names and the four GitHub values |
| `cloud-init.yaml` | First boot: Docker, backup tools, updates, swap, folders, the three base images (Node and PostgreSQL by digest, Caddy by tag only: a digest pin could not be checked, so it was left). No secret |

Nothing in these files can grow by itself: no NAT gateway, load balancer, managed database, alarm, container
registry, IAM user or access key. `node scripts/infra-check.mjs` (also `npm run infra:check`) fails on any of them, and
runs in CI on every change to this folder.

## The three switches

| Switch | Off (default) | On |
| --- | --- | --- |
| `rehearsal` | **Go-live.** Termination protection on. The disk is kept if the server is deleted. Buckets refuse to be deleted while they hold anything. Daily snapshots, 7 kept. Name: `app` | **Two-day rehearsal (A53b). Dropped 2026-12-09 and unused; the switch stays documented.** One `tofu destroy` removes everything: no termination protection, the disk goes with the server, buckets are emptied and deleted, and no snapshot schedule exists (a snapshot would outlive the stack). Name: `rehearsal` |
| `create_dns_records` | No DNS record is made and the DNS zone is not even looked at | The A record for the app, and the email records if `enable_email` is also on |
| `enable_email` | No sending identity, no mail right on the server's role | The sending identity for rooftecstudio.com and the server role's right to send from it |

A go-live stack also has a guard, `terraform_data.go_live_guard`, that makes OpenTofu refuse any `tofu destroy` of it (a destroy would
otherwise delete the address, roles, budget and bucket settings even though the server and buckets are protected). A rehearsal has no guard.

Set a switch in `terraform.tfvars` or with `-var`, for example `-var rehearsal=true`. **Never flip `rehearsal` on a stack
that exists:** the names change, so OpenTofu would replace everything. Destroy the rehearsal, then make the go-live stack.

## Cost

About $22.31 a month for the go-live stack (plan 3.2), nothing for OpenTofu, its provider, the roles, the sign-in link,
the metadata service, the browser terminal or the DNS records. The two-day rehearsal ($0.74 a day, $3.00 at most) is dropped (Carson, 2026-12-09) and unused. **The apply step starts the charges.** A price that is higher on the day, or any
charge not in plan 3.3, goes back to Carson first.

---

## Step 1: Check the account (once)

Plan 3.4, items 1 to 3. The account, the domain and its DNS zone already exist.

1. Sign in to AWS as your **admin user with multi-factor sign-in**, never as the root user.
2. Check that the root user has multi-factor sign-in, that **Billing** shows no leftover Lightsail server from 2026-11-08
   (delete it and its static IP yourself if it does), and that there is a cost anomaly alert.
3. Make sure the region menu says **Ohio (us-east-2)**.

## Step 2: Install the tools on your computer

1. OpenTofu 1.13.10 or a later 1.13: <https://opentofu.org/docs/intro/install/> (free; a package manager install works
   on every system). Check it:

   ```bash
   tofu version
   ```

2. The AWS command-line tool, version 2: <https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html>.
3. Sign in on your computer with your admin user (IAM Identity Center or your admin user's own sign-in; the page above
   shows both). No access key is ever written into these files. Then confirm who you are:

   ```bash
   aws sts get-caller-identity
   ```

   It prints your account number and your admin user, not "root".

## Step 3: Your settings

```bash
cd infra/aws
```

```bash
cp terraform.tfvars.example terraform.tfvars
```

Edit `terraform.tfvars` and type your alert email. The file is git-ignored on purpose; never commit it. Set the three
switches like this (Carson, 2026-12-09: the go-live stack is created now, with its real name and certificate; email waits
for A54):

```hcl
rehearsal          = false
create_dns_records = true
enable_email       = false
```

## Step 4: Initialise and read the plan (costs $0, creates nothing)

```bash
tofu init -lockfile=readonly
```

It downloads the AWS provider and checks it against the hashes in `.terraform.lock.hcl`. Then:

```bash
tofu plan
```

A plan reads the account and creates nothing. With the switches off, read the list: it should show only things to add:
the server, its disk, one fixed address and its association, the firewall, three buckets with their blocks, rules and
policies, the roles and their policies, GitHub's sign-in link, the deploy role, the snapshot schedule and its role, and
the budget. It must show **no** DNS record, **no** email identity, and nothing to change or destroy. If it shows anything
else, stop and tell Carson.

If your account already has a sign-in link for GitHub (`token.actions.githubusercontent.com`), see "Troubleshooting".

## Step 5: The rehearsal (dropped)

The AWS rehearsal (A53b) is dropped (Carson, 2026-12-09). Rehearsals are local from now on, on Carson's desktop:
[docs/runbooks/local-rehearsal.md](../../docs/runbooks/local-rehearsal.md). Go straight to Step 6 with
`rehearsal` off. The `rehearsal` switch stays in the files, documented above, and is unused.

## Step 6: Create the stack and read the outputs

Carson, 2026-12-09: the stack is created now, with the switches set in Step 3 (`rehearsal` off, `create_dns_records` on, so
Caddy gets a real certificate for `app.rooftecstudio.com`, and `enable_email` off until A54). Create the stack:

```bash
tofu plan -out=stack.tfplan
```

```bash
tofu apply stack.tfplan
```

Applying a saved plan does not ask again: it makes exactly the list you just read, and that is the moment the charges start. Then read the outputs:

```bash
tofu output
```

```bash
tofu output github_values
```

Wait about five minutes for the first boot, then check that the server answers Systems Manager. The command
lists every server in the region with its ID; yours is the `server_id` from the outputs:

```bash
aws ssm describe-instance-information --region us-east-2 --query "InstanceInformationList[].[InstanceId,PingStatus]" --output text
```

It should list the server as `Online`. If it does not after ten minutes, see "Troubleshooting".

**Keep `terraform.tfstate` safe.** It stays on your computer (git-ignored, $0) and records what OpenTofu made. Copy it
beside your backup key. It holds names, IDs and your alert email, no password.

## Step 7: Open a terminal on the server and write its secret file

There is no key pair and port 22 is closed. In the AWS console: **EC2 → Instances → the server → Connect → Session
Manager → Connect.** Then become the app's user:

```bash
sudo -iu ubuntu
```

```bash
cloud-init status --wait
```

It should print `status: done`. Then make the secret file. It lives only on the server and deploys never overwrite it.
Replace `YOUR_PHOTO_BUCKET` with `photo_bucket` from the outputs. The last two lines are names, not secrets; the S3 photo store (A52b) reads them:

```bash
mkdir -p /opt/siouxfallsapp/deploy && cd /opt/siouxfallsapp/deploy && umask 077 && printf "POSTGRES_PASSWORD=%s\nBETTER_AUTH_SECRET=%s\nROOFTEC_DB_LOGIN_SECRET=%s\nSITE_ADDRESS=app.rooftecstudio.com\nBETTER_AUTH_URL=https://app.rooftecstudio.com\nPHOTO_BUCKET=YOUR_PHOTO_BUCKET\nAWS_REGION=us-east-2\n" "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
```

`BETTER_AUTH_URL` must equal the address in the browser exactly, scheme and name: the app refuses every change sent from a
page at any other address. The address never changes once crews use it, because a phone ties its stored photos to it.

**No AWS key goes in this file, ever.** The app and the backup use the server's role. The S3 photo store (A52b) adds two
lines, `PHOTO_BUCKET` and `AWS_REGION`, which are names and not secrets. Later keys (the payment service, A38b) are
typed here the same way.

## Step 8: Give GitHub its four settings, then deploy

After the stack exists, each green merge to main is deployed by "Run workflow" on main, never by a push.

In the repository on GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable.** Make four,
with the values from `tofu output github_values` (none is a password):

| Name | Value |
| --- | --- |
| `AWS_ROLE_ARN` | the deploy role |
| `AWS_REGION` | `us-east-2` |
| `EC2_INSTANCE_ID` | the server's ID |
| `DEPLOY_BUCKET` | the deploy bucket |

Also confirm the Actions spending check in plan 3.3 (no payment method, or an Actions budget of $0).

Then: **Actions → Deploy to AWS → Run workflow**, Branch: `main`, Action: `deploy`. Until the four are set, the workflow says
which are missing and does nothing. A run from any other branch is refused in its first step. The first deploy is also the
first run of the PostGIS image on this arm64 server, and it needs Step 7's secret file first (the deploy stops at once, with
a message, if `deploy/.env` is missing).

What the run does, so you can read its log:

1. Signs in to AWS with GitHub's short-lived token (no key is stored anywhere), packs the code at the merged commit with
   `git archive` and puts it in the deploy bucket under one fixed key; the bucket keeps the earlier versions.
2. Sends the server one command through Systems Manager. The server fetches the package with its own role (rclone), checks
   the SHA-256 the workflow computed, unpacks it into `/opt/siouxfallsapp` without touching `deploy/.env`, and runs
   `deploy/remote-deploy.sh`: it makes the photo and backup folders, installs the nightly backup timer, builds and starts the
   stack with both images tagged with the commit, and runs the smoke test (`/healthz` with `"db":"ok"`).
3. Waits for the command and prints the server's output. The run fails if the command did.

**Rollback.** Run the workflow again with Action: `previous image`. It restarts the last good image already on the server (no
build, no package). If the last deploy never passed its smoke test, that is the image before it; otherwise it is the one
before the current release, and pressing it a second time returns to the release you left. Only the images are rolled back:
database changes only go forward, so bad data is a restore (`ops/backup/README.md`), not a rollback. The server keeps the
current, the last good and the previous image and removes older ones.

**Never run `docker compose up` by hand in `deploy/` without `ROOFTEC_IMAGE_TAG`** (the image tags are how the rollback
finds its way); use the workflow, or `sudo sh /opt/siouxfallsapp/deploy/remote-deploy.sh previous`.

Then check the app at `https://app.rooftecstudio.com/healthz`. It answers on its name, so this works after Step 6, which now
makes the record. It should
report `"db":"ok"` and a PostGIS version.

## Step 9: The app's address (go-live)

**Skip this step if you set `create_dns_records = true` in Step 3.** Otherwise do it now (recommended from 2026-12-09). In `terraform.tfvars` set `create_dns_records = true`, then:

```bash
tofu plan -out=stack.tfplan
```

If you are running this step, the plan should add one record: `app.rooftecstudio.com`, type A, to the fixed address. If Step 6 made it already, the plan adds nothing. Then:

```bash
tofu apply stack.tfplan
```

Check it from your computer (the answer is the `server_address` output):

```bash
dig +short app.rooftecstudio.com
```

Caddy gets its free certificate by itself on the first visit. The bare domain and `www` are left unused on purpose
(plan 3.7).

## Step 10: Check that customer links stay out of the logs (T13 F-C)

Run this once after the first deploy on the real address, and again after any change to `deploy/Caddyfile`. It uses a
made-up token shaped like a real one, so the app answers 404 `link_unavailable` and no customer is involved.

1. On your computer:

   ```bash
   curl -s -o /dev/null -D - -H 'X-Rooftec-Link: CHECKCHECKCHECKCHECK01' https://app.rooftecstudio.com/api/public/link
   ```

   The headers it prints include `referrer-policy: no-referrer`, `content-security-policy: frame-ancestors 'none'` and
   `x-frame-options: DENY`.

2. If your computer's curl supports HTTP/3 (`curl --version` lists `HTTP3`), run it once more with `--http3` added and check
   the same three headers.
3. In the server's terminal, the made-up token is in no log line. This prints `0`:

   ```bash
   cd /opt/siouxfallsapp/deploy && docker compose logs caddy | grep -c CHECKCHECKCHECKCHECK01
   ```

If a header is missing or the count is not `0`, send no customer links until it is fixed. The fallback recorded with
decision F-C is moving the token into a POST body.

## Step 11: Create your owner account

There is no public sign-up. In the server's terminal, once:

```bash
cd /opt/siouxfallsapp/deploy && docker compose exec app node server/cli.js bootstrap --company "DeYoung Technologies LLC" --email YOUR_EMAIL --name "YOUR NAME"
```

It prints a one-time token, valid for 24 hours. Use it on the app's set-password screen (`/set-password?token=…`).

The app runs in owner-only mode: `ROOFTEC_OWNER_ONLY` is `on` in `deploy/docker-compose.yml` (Carson, 2026-12-14). Only the Owner signs in.
Adding people and adding companies are off, and any other member sees "Access ended". To let the team in later, set
`ROOFTEC_OWNER_ONLY=off` in `deploy/.env` and restart the app (`docker compose up -d app`).

### Forgot the Owner password

There is no email reset, so recovery runs on the server:

```bash
cd /opt/siouxfallsapp/deploy && docker compose exec app node server/cli.js reset-password --email YOUR_EMAIL
```

It prints a new one-time token, valid for 24 hours. Open `https://app.rooftecstudio.com/set-password?token=THE_TOKEN` and choose a new
password. A new token cancels any earlier one. Setting the password signs out every device signed in to that account.

### Two-factor sign-in (optional) and a lost phone

The Owner can turn on a second sign-in step in the app: the **Two-factor sign-in** link below Settings (`/account/two-factor`). It uses an
authenticator app's six-digit code. When it is turned on, the app shows ten one-time backup codes; keep them somewhere safe.
If the phone is lost and no backup code is at hand, turn the second step off on the server:

```bash
cd /opt/siouxfallsapp/deploy && docker compose exec app node server/cli.js two-factor-off --email YOUR_EMAIL
```

It also forgets every device trusted for 30 days and signs out every device signed in to the account, the lost phone
included. Then sign in with the password alone and turn it on again with the new phone. If the password is also forgotten, run
`reset-password` above as well: the two commands together restore access.

### Locked out by wrong passwords

After 5 wrong passwords for one email, or 10 from one address, sign-in for it pauses for a minute, then two, four and so on up to 15 minutes
(a right password is refused while it is paused). The Owner can clear every lock in the app, at the **Sign-in locks** link below Settings, or on the server
when locked out:

```bash
cd /opt/siouxfallsapp/deploy && docker compose exec app node server/cli.js clear-sign-in-locks --email YOUR_EMAIL
```

With `--email` it clears that email's lock and every address lock; without it, every lock.

## Step 12: Backups

The deploy installs the nightly backup timer. The first offsite copy is the S3 backup bucket (`backup_bucket` in the
outputs), reached through the server's role with no key in any file; the second is the storage account outside AWS that
you create. The full steps, including the backup key made on your own computer, are in
[ops/backup/README.md](../../ops/backup/README.md). Until they are done the backup runs local-only and the app says so.

## Step 13: Document emails (A54)

Set `enable_email = true` (and `create_dns_records = true`) and plan and apply as in Step 9. The plan adds the sending identity
and six DNS records: three DKIM, two for `bounce.rooftecstudio.com` (the mail route and SPF) and one DMARC at report-only. With
`create_dns_records` off, the identity is made and you add the six records by hand from its screen in the AWS console
(Amazon SES, Identities). AWS starts a new sender in a sandbox: ask for sending access in the same console, and confirm
the sending address (the plan proposes `no-reply@rooftecstudio.com`). The ceiling is $5 a month.

---

## Day to day

In the server's browser terminal, as `ubuntu`, from `/opt/siouxfallsapp/deploy`:

| Task | Command |
| --- | --- |
| See what is running | `docker compose ps` |
| Follow logs | `docker compose logs -f --tail 100` |
| Restart everything | `docker compose restart` |
| Disk use | `df -h / && docker system df` |

Ubuntu installs security updates by itself. A new kernel waits for a manual reboot (`sudo reboot`; everything comes back on
its own), so reboot now and then. Changes to `cloud-init.yaml` never reach a running server: its first-boot file, its image and
its subnet are ignored after creation, so the server is never replaced for them. To change a running server, run the command by
hand in the browser terminal (or send it with Systems Manager); a new server gets the new file.

## Lost state: finding what OpenTofu made, and adopting it again

If `terraform.tfstate` is lost, OpenTofu no longer knows what exists, and a plain `tofu apply` would try to make
everything again and fail on the names that are taken. Nothing is lost in AWS. Every taggable item carries
`Project = rooftec` and `Stack = rehearsal` or `live`. List them:

```bash
aws resourcegroupstaggingapi get-resources --region us-east-2 --tag-filters Key=Project,Values=rooftec --query "ResourceTagMappingList[].ResourceARN" --output text
```

Then adopt each into a fresh state, `tofu import <address> <id>`, and finish with `tofu plan`, which must show no change.
Items without tags (the roles' policies, the bucket settings, the snapshot role) come with their parent.

| Address | Import ID |
| --- | --- |
| `aws_instance.app` | the instance ID |
| `aws_eip.app` | the allocation ID (`eipalloc-...`) |
| `aws_eip_association.app` | the association ID (`eipassoc-...`) |
| `aws_security_group.web` | the group ID (`sg-...`) |
| `aws_s3_bucket.this["photos"]`, `["backups"]`, `["deploy"]` | the bucket name; also import the matching `aws_s3_bucket_public_access_block`, `..._server_side_encryption_configuration`, `..._versioning`, `..._policy` and `..._lifecycle_configuration` entries (same key, same bucket name), and `aws_s3_bucket_cors_configuration.photos` |
| `aws_iam_role.server`, `.deploy`, `.dlm[0]` | the role name |
| `aws_iam_instance_profile.server` | the profile name |
| `aws_iam_role_policy.server`, `.deploy`, `.dlm[0]` | `<role name>:<policy name>` |
| `aws_iam_role_policy_attachment.server_ssm` | `<role name>/arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore` |
| `aws_iam_openid_connect_provider.github` | its ARN |
| `aws_dlm_lifecycle_policy.daily[0]` | the policy ID |
| `aws_budgets_budget.monthly` | `<account number>:<budget name>` |
| `aws_route53_record.app[0]` | `<zone ID>_<name>_A` |
| `aws_sesv2_email_identity.domain[0]` | the domain name (`rooftecstudio.com`) |
| `aws_sesv2_email_identity_mail_from_attributes.bounce[0]` | the domain name |
| `aws_route53_record.dkim[0]`, `[1]`, `[2]` | `<zone ID>_<token>._domainkey.<domain>_CNAME` |
| `aws_route53_record.bounce_mx[0]`, `bounce_spf[0]` | `<zone ID>_bounce.<domain>_MX`, `<zone ID>_bounce.<domain>_TXT` |
| `aws_route53_record.dmarc[0]` | `<zone ID>__dmarc.<domain>_TXT` |
| `aws_iam_role_policy.server_email[0]` | `<role name>:<policy name>` |
| `terraform_data.go_live_guard[0]` | nothing to import: `tofu apply` makes it again (go-live only) |

Settings that were on (switches, email) go back in `terraform.tfvars` before the plan.

## Troubleshooting

- **"EntityAlreadyExists" on the GitHub sign-in link.** An account holds one per address. If one exists already, put its ARN
  (`arn:aws:iam::<account number>:oidc-provider/token.actions.githubusercontent.com`) in `terraform.tfvars` as
  `existing_github_oidc_arn` and plan again: none is made, and a destroy never touches the one that was there.
- **The server never shows as Online.** The Ubuntu image runs the Systems Manager agent by itself. Check that the server
  has its role (EC2 → the server → Security → IAM role) and a public address, then wait five minutes. If it still fails,
  tell Carson: the fix is one more package in `cloud-init.yaml`, at $0 (plan A53; proven at the first deploy on the go-live stack, after Carson applies; the A53b rehearsal is dropped, superseded 2026-12-09).
- **A deploy fails at the fetch (`rclone` cannot read the package).** The deploy command reads the server's role through the
  metadata service, which is version 2 only. Not yet tried on a real server (the first deploy on the go-live stack, after Carson applies, does; the A53b rehearsal is dropped, superseded 2026-12-09): if `rclone` cannot read the role, the
  fix is one more package in `cloud-init.yaml`, at $0. The same first deploy is the first test of arm64 with 2 GB, the role at hop limit 2 and the bucket refusing wrong bytes. The local desktop rehearsal covers the app, the backup and the rollback, but not these. A server-size change is a stop and start of the instance, not a replacement; a role or bucket fix is an apply.
- **A deploy fails at sign-in with "Not authorized to perform sts:AssumeRoleWithWebIdentity".** The token's subject does not
  match the one the deploy role trusts. The role trusts exactly (`StringEquals`, `iam.tf`)
  `repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main`: GitHub's ID form, with the owner and the
  repository each followed by `@` and their GitHub number (Carson applied it live on 2026-12-10). The subject still holds
  both names, so renaming the repository or its owner, or moving it to another owner, changes it and breaks sign-in again. To fix:
  1. Find the subject AWS refused: the failed `AssumeRoleWithWebIdentity` event in CloudTrail shows it.
  2. Put that exact value in `iam.tf` (the `sub` condition) and in `GITHUB_SUB` in `scripts/infra-check.mjs`, update the
     tests in `tests/unit/infra-check.test.ts`, and merge on green.
  3. Run `tofu plan`. It should show exactly one change, an in-place update to `aws_iam_role.deploy` (its trust policy), and
     nothing else.
  4. Run `tofu apply`, then run the deploy workflow again.

  Until then a deploy is refused, which is safe. Never widen the trust to `StringLike` or a wildcard to get past it. If the
  stack does not exist yet, Step 6 creates the role with the subject in `iam.tf`.
- **"InvalidParameterValue ... not supported in your requested Availability Zone".** Plan 3.6: the choice is a different
  zone of the same region, which needs Carson's word.
- **`tofu destroy` on a go-live stack stops with "Instance cannot be destroyed" (`terraform_data.go_live_guard`).** That is the
  guard working: a go-live stack is never destroyed by one command, and the guard refuses the whole plan before anything is
  deleted. If you really mean it, follow the go-live tear-down list below, whose first step removes the guard.
- **`tofu destroy` stops with "BucketNotEmpty" or "disable_api_termination" after the guard is gone.** Those are the second line:
  empty the buckets and turn termination protection off first (steps 2 and 3 of the go-live list). A destroy that stops there
  has already deleted what comes before it in the plan, so do not start it before those two steps.
- **A package or provider cannot be downloaded.** Run `tofu init -lockfile=readonly` again; if it says a checksum does not match,
  stop: the provider's file is not the one this folder was checked with.

## Tear-down

Nothing here deletes by itself. Each list ends with a check, and a day or two later you look at the bill.

### The rehearsal stack (`rehearsal = true`): one command

**Unused since 2026-12-09** (the AWS rehearsal is dropped). Kept because the `rehearsal` switch is still documented.

```bash
tofu destroy
```

Type `yes`. It removes the server and its disk, the fixed address, the firewall, the three buckets with everything in them, both
roles and the GitHub sign-in link, the budget and the `rehearsal.` DNS record. Then check, with each command printing nothing:

```bash
aws ec2 describe-volumes --region us-east-2 --filters Name=tag:Project,Values=rooftec --query "Volumes[].VolumeId" --output text
```

```bash
aws ec2 describe-addresses --region us-east-2 --filters Name=tag:Project,Values=rooftec --query "Addresses[].AllocationId" --output text
```

```bash
aws resourcegroupstaggingapi get-resources --region us-east-2 --tag-filters Key=Project,Values=rooftec --query "ResourceTagMappingList[].ResourceARN" --output text
```

### The go-live stack (`rehearsal` off): the list, in this order

Only after the last backup is copied out and you are sure. The go-live stack keeps its disk, its snapshots and its
buckets on purpose, so a wrong command cannot lose data.

1. **The guard.** Without it, a plain `tofu destroy` of a go-live stack is refused before it deletes anything. Remove it from
   the state, on purpose, only when you mean to tear the stack down:

   ```bash
   tofu state rm 'terraform_data.go_live_guard[0]'
   ```

2. **Server.** In the console, EC2 → the server → Actions → Instance settings → Change termination protection → off.
3. **Buckets.** Empty each bucket, old versions included: in the console, S3 → the bucket → **Empty**. (Photos and backups cannot
   be recovered after this.)
4. **Destroy.** `tofu destroy`, then type `yes`. It removes the server, the fixed address, the firewall, the buckets, the roles,
   the GitHub sign-in link, the snapshot schedule, the budget and the DNS records it made.
5. **The disk.** It was kept. EC2 → Volumes → find it by the tag `Project = rooftec` (state: available) → Delete.
6. **The snapshots.** EC2 → Snapshots → owned by you, tag `Project = rooftec` → delete each one.
7. **Check** with the three commands above: each prints nothing.
8. The domain registration and its DNS zone are not touched: they were there before and stay.
