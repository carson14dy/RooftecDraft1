# Hosting on Oracle Cloud Always Free

This folder sets up one free server on Oracle Cloud, Rooftec's planned pilot host
(plan §2 row 22). It runs the one Rooftec app with PostgreSQL 18 + PostGIS behind
Caddy (automatic HTTPS). Deploys run only when Carson presses **Run workflow** in
GitHub Actions.

```
Internet ──► Oracle security list (22, 80, 443)
                │
          Ubuntu 24.04 server (Ampere A1: 2 CPU / 12 GB RAM / 100 GB disk)
                │
          Caddy :80/:443  ── automatic HTTPS certificates
           └── /*  ──►  app container (Rooftec, port 3000)  ──►  db container (PostgreSQL 18 + PostGIS)
```

## What's free (and the limits to stay inside)

From Oracle's [Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) page:

| Resource | Free allowance | What this setup uses |
| --- | --- | --- |
| Ampere A1 (Arm) compute | 2 OCPUs + 12 GB RAM total | 1 server, 2 OCPU / 12 GB |
| AMD Micro compute (fallback) | 2 × VM.Standard.E2.1.Micro (1/8 OCPU, 1 GB) | not used unless you switch |
| Block storage | 200 GB total (boot + block volumes) | 100 GB boot volume |
| Outbound data | 10 TB / month | — |
| Load balancer | 1 × 10 Mbps flexible | not needed |

> Oracle halved the A1 allowance in 2026, from 4 OCPU / 24 GB to 2 OCPU / 12 GB.
> Older guides still quote the old numbers. The Terraform here refuses anything above the free limits.

**Things that can cost money or lose your server:**

1. **Home region only.** Always Free resources exist only in the home region you pick at sign-up, and you can't change it later.
2. **Idle reclamation.** Oracle may reclaim an Always Free server if, over 7 days, its 95th-percentile CPU, network, *and* (on A1) memory use are all under 20%. Upgrading to **Pay As You Go** is the reliable way around this. Oracle doesn't charge for Always Free resources after you upgrade.
3. **Going over the limits.** On a Pay As You Go account, anything beyond the free allowance is billed. Set `budget_alert_email` and you'll get an email if Oracle ever bills a single cent.

---

## Step 1: Create the Oracle Cloud account

1. Sign up at <https://www.oracle.com/cloud/free/>. A card is required for identity verification.
2. **Home region:** pick the one closest to your users. For Sioux Falls that's **US Midwest (Chicago)**.
3. *(Recommended)* After the account is active, go to **Billing → Upgrade and Manage Payment** and switch to **Pay As You Go**.
   This avoids idle reclamation, makes it much easier to get Ampere capacity, and still costs $0 inside the free limits.

## Step 2: Make an SSH key (on your computer)

```bash
ssh-keygen -t ed25519 -f ~/.ssh/oracle_siouxfalls -C "siouxfallsapp"
```

```bash
cat ~/.ssh/oracle_siouxfalls.pub
```

You'll paste that `.pub` line in the next step.

## Step 3: Create the server

### Option A: Oracle Resource Manager (nothing to install, recommended)

1. Download this repo (GitHub → **Code → Download ZIP**) and unzip it.
2. In the Oracle Console: **☰ → Developer Services → Resource Manager → Stacks → Create stack**.
3. Choose **My configuration**, then **Folder**, and select the `infra/oracle` folder.
   (Or upload a `.zip` whose top level contains the `.tf` files.)
4. On **Configure variables**, `tenancy_ocid`, `region` and `compartment_ocid` are filled in for you. Set:
   - `ssh_public_key`: paste your `.pub` line
   - `budget_alert_email`: your email (optional, recommended)
5. Tick **Run apply** and click **Create**. When the job finishes, open **Application information / Outputs** to get the `public_ip`.

**"Out of host capacity"?** That's Oracle's free Ampere pool being full, not something you did wrong.
Go to **Stack details → Edit → Edit stack** and change `availability_domain_number` (try 1, 2, 3), then **Apply** again.
Retrying at different times of day usually works within a day or two, and Pay As You Go accounts get capacity much more easily.
As a last resort, set `instance_shape = VM.Standard.E2.1.Micro`. It's always available but tiny (1 GB RAM), fine for a static site plus a small API.

### Option B: Terraform on your computer

1. Install [Terraform](https://developer.hashicorp.com/terraform/install) (or OpenTofu) and the [OCI CLI](https://docs.oracle.com/en-us/iaas/Content/API/SDKDocs/cliinstall.htm).
2. Create an API key and the `~/.oci/config` file:

   ```bash
   oci setup config
   ```

   Then upload the generated public key in the Console under **Profile → My profile → API keys → Add API key → Paste public key**.
3. Fill in your settings:

   ```bash
   cd infra/oracle
   ```

   ```bash
   cp terraform.tfvars.example terraform.tfvars
   ```

   Edit `terraform.tfvars`: `tenancy_ocid` is under **Profile → Tenancy**; `region` is your home region identifier, e.g. `us-chicago-1`.
4. Create it:

   ```bash
   terraform init
   ```

   ```bash
   terraform apply
   ```

   If you hit "Out of host capacity", this script keeps retrying across availability domains until it succeeds:

   ```bash
   ./scripts/apply-until-capacity.sh
   ```

Keep the `terraform.tfstate` file that Terraform creates. It's how Terraform knows the server exists (it's git-ignored on purpose).

## Step 4: Check the server

The first boot takes about 5 minutes: it installs Docker, opens the firewall, and adds swap and fail2ban.

```bash
ssh -i ~/.ssh/oracle_siouxfalls ubuntu@YOUR_PUBLIC_IP 'cloud-init status --wait'
```

It should print `status: done`.

## Step 5: Connect the deploy workflow

A deploy uploads the code, rebuilds the containers and health-checks the app. It runs only when you press **Run workflow**; a merge or push never deploys by itself (Carson's decision, 2026-11-06).

1. Make a **separate deploy key** so your personal key never leaves your computer:

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/siouxfalls_deploy -N "" -C "github-deploy"
   ```

   ```bash
   ssh-copy-id -i ~/.ssh/siouxfalls_deploy.pub -o IdentityFile=~/.ssh/oracle_siouxfalls ubuntu@YOUR_PUBLIC_IP
   ```

2. Get the server's host fingerprint:

   ```bash
   ssh-keyscan -H YOUR_PUBLIC_IP
   ```

3. In GitHub: **repo → Settings → Secrets and variables → Actions → New repository secret**:

   | Secret | Value |
   | --- | --- |
   | `ORACLE_HOST` | the server's public IP (or your domain) |
   | `ORACLE_SSH_PRIVATE_KEY` | the whole contents of `~/.ssh/siouxfalls_deploy` (the file *without* `.pub`) |
   | `ORACLE_SSH_KNOWN_HOSTS` | the output of the `ssh-keyscan` command |

4. Create the server's secrets on the server, where they stay: the database password, the sign-in secret, the secret the app's two database logins come from, and the address people use to reach the app. Replace YOUR_PUBLIC_IP in both places:

   ```bash
   ssh -i ~/.ssh/oracle_siouxfalls ubuntu@YOUR_PUBLIC_IP 'mkdir -p /opt/siouxfallsapp/deploy && umask 077 && printf "POSTGRES_PASSWORD=%s\nBETTER_AUTH_SECRET=%s\nROOFTEC_DB_LOGIN_SECRET=%s\nBETTER_AUTH_URL=http://YOUR_PUBLIC_IP\n" "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > /opt/siouxfallsapp/deploy/.env'
   ```

   `BETTER_AUTH_URL` must be exactly the address people type into the browser, scheme and host (`http://YOUR_PUBLIC_IP` now, `https://app.rooftecstudio.com` after Step 6). The app refuses every change request from a page at any other address (403 `cross_origin`, T13), so a mismatch shows up as nothing saving.

   If `deploy/.env` already exists from an earlier setup, add only the login secret (the app refuses to start without it):

   ```bash
   ssh -i ~/.ssh/oracle_siouxfalls ubuntu@YOUR_PUBLIC_IP 'umask 077 && printf "ROOFTEC_DB_LOGIN_SECRET=%s\n" "$(openssl rand -hex 32)" >> /opt/siouxfallsapp/deploy/.env'
   ```

5. Run it: **Actions → Deploy to Oracle Cloud → Run workflow**.
   Then open `http://YOUR_PUBLIC_IP/healthz`. It should report `"db":"ok"` and a PostGIS version.
   The first deploy on this arm64 server is also the first arm64 build of the PostGIS image (checked in T10).

Until `ORACLE_HOST` is set, the workflow skips itself instead of failing.

## Step 6: Use your domain + HTTPS

1. At your domain registrar, add an **A record** for `app` (app.rooftecstudio.com, decided 2026-11-18) pointing to the public IP.
2. On the server, after the first deploy has copied the files over:

   ```bash
   ssh -i ~/.ssh/oracle_siouxfalls ubuntu@YOUR_PUBLIC_IP
   ```

   ```bash
   cd /opt/siouxfallsapp/deploy && nano .env
   ```

   Add `SITE_ADDRESS=app.rooftecstudio.com`, change `BETTER_AUTH_URL` to `https://app.rooftecstudio.com`, save, then:

   ```bash
   docker compose up -d
   ```

Caddy gets and renews free Let's Encrypt certificates automatically. `deploy/.env` lives only on the server, and deploys never overwrite it; keep every server secret there.

### Check that customer links stay out of the logs (T13 F-C; run at T10)

Run this once after the first deploy on your domain, and again after any change to `deploy/Caddyfile`. It uses a made-up token shaped like a real one, so the app answers 404 `link_unavailable` and no customer is involved.

1. On your computer:

   ```bash
   curl -s -o /dev/null -D - -H 'X-Rooftec-Link: CHECKCHECKCHECKCHECK01' https://app.rooftecstudio.com/api/public/link
   ```

   The headers it prints include `referrer-policy: no-referrer`, `content-security-policy: frame-ancestors 'none'` and `x-frame-options: DENY`.

2. If your computer's curl supports HTTP/3 (`curl --version` lists `HTTP3`), run the same command once more with `--http3` added and check the same three headers.

3. On the server, the made-up token is in no log line. This prints `0`:

   ```bash
   cd /opt/siouxfallsapp/deploy && docker compose logs caddy | grep -c CHECKCHECKCHECKCHECK01
   ```

If a header is missing or the count is not `0`, send no customer links until it is fixed. The fallback recorded with decision F-C is moving the token into a POST body.

## Step 7: Create your owner account

There is no public sign-up. On the server, create the company and your Owner/Admin account once:

```bash
cd /opt/siouxfallsapp/deploy && docker compose exec app node server/cli.js bootstrap --company "DeYoung Roofing" --email YOUR_EMAIL --name "YOUR NAME"
```

It prints a one-time token, valid for 24 hours. The sign-in screens arrive with T6; until then, set your password with:

```bash
curl -X POST https://app.rooftecstudio.com/api/auth/reset-password -H 'content-type: application/json' -H 'origin: https://app.rooftecstudio.com' -d '{"token":"THE_TOKEN","newPassword":"YOUR_NEW_PASSWORD"}'
```

Everyone else is invited from inside the app by an Owner/Admin.

## Step 8: Turn on encrypted, offsite backups

The deploy already installs the nightly backup (03:17 Sioux Falls time). Until you finish these steps it runs local-only, and the app tells you so. Full steps are in [ops/backup/README.md](../../ops/backup/README.md), "One-time setup":

1. **Make the backup key on your own computer** with `age-keygen`. Keep the private key offline, and put only its public key (`age1…`) in `/var/lib/rooftec/backups/recipients.txt` on the server.
2. **Once you create the R2 and B2 accounts,** add them with `rclone config` on the server and list them in `/var/lib/rooftec/backups/backup.env`.

Then run `sudo systemctl start rooftec-backup` once. It should end `backup ok`. From then on, photos leave the crew phones only after an offsite copy holds them.

---

## The app

- **One app (G1).** The root `Dockerfile` builds the single Rooftec process: React Router served by Express, plus the pg-boss workers. It listens on port 3000 and answers `GET /healthz` with the database and PostGIS state.
- **Database.** `deploy/docker-compose.yml` runs PostgreSQL 18 with PostGIS, built from `ops/postgis/` on the multi-arch official PostgreSQL image, with its password from `deploy/.env`. Backups follow `docs/spec/backup-restore.md` (built in T9). The app uses three logins:
  - `rooftec`, the owner (`POSTGRES_PASSWORD`), for migrations, jobs, backups and the CLI;
  - `rooftec_web`, which owns nothing, for every request;
  - `rooftec_auth`, which may use only the sign-in tables, for sign-in.

  The app sets the last two passwords at each start from `ROOFTEC_DB_LOGIN_SECRET` and refuses to start if either login holds more than it should (T12 review F12).
- **arm64.** The A1 server is arm64. The workflow builds on the server, and both base images (Node and PostgreSQL) publish arm64 builds.

## Day-to-day

Run these on the server, from `/opt/siouxfallsapp/deploy`:

| Task | Command |
| --- | --- |
| See what's running | `docker compose ps` |
| Follow logs | `docker compose logs -f --tail 100` |
| Restart everything | `docker compose restart` |
| Rebuild by hand | `docker compose up -d --build` |
| Disk usage | `df -h / && docker system df` |

Ubuntu installs security updates automatically (`unattended-upgrades`). Reboot now and then, after `sudo apt full-upgrade`; everything comes back on its own.

## Good to know

- The public IP stays the same through stop/start and reboots. It only changes if the server is **destroyed and recreated**. In that case, update your DNS A records and the `ORACLE_HOST` secret.
- Changes to `cloud-init.yaml` only apply to newly created servers. Terraform deliberately won't rebuild a running server for it, or for new Ubuntu image releases.
- To lock SSH down to your own IP, set `ssh_allowed_cidr = "YOUR.IP/32"`. If you do this, the GitHub deploy (which connects from GitHub's IPs) will stop working.
- Oracle's Ubuntu images block ports 80/443 inside the server's own firewall (iptables) even when the cloud firewall allows them. `cloud-init.yaml` fixes that, live and across reboots, so you don't hit the classic "works on SSH but the site times out" problem.
- To delete everything: Resource Manager **Destroy**, or `terraform destroy`.
