# Hosting on Oracle Cloud Always Free

This folder sets up one free server on Oracle Cloud that runs both the
**website** (`web/`) and the **app backend** (`api/`), with automatic HTTPS and
auto-deploy from GitHub.

```
Internet ──► Oracle security list (22, 80, 443)
                │
          Ubuntu 24.04 server (Ampere A1: 2 CPU / 12 GB RAM / 100 GB disk)
                │
          Caddy :80/:443  ── automatic HTTPS certificates
           ├── /api/*  ──►  api container (your app backend, port 3000)
           └── /*      ──►  static files from web/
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

## Step 5: Turn on auto-deploy from GitHub

Every push to `main` will upload the code, rebuild the containers and health-check the app.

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

4. Push to `main`, or run it by hand: **Actions → Deploy to Oracle Cloud → Run workflow**.
   Then open `http://YOUR_PUBLIC_IP`. You should see the placeholder page with **API status: online**.

Until `ORACLE_HOST` is set, the workflow skips itself instead of failing.

## Step 6: Use your domain + HTTPS

1. At your domain registrar, add **A records** for `@` and `www` pointing to the public IP.
2. On the server, after the first deploy has copied the files over:

   ```bash
   ssh -i ~/.ssh/oracle_siouxfalls ubuntu@YOUR_PUBLIC_IP
   ```

   ```bash
   cd /opt/siouxfallsapp/deploy && cp .env.example .env && nano .env
   ```

   Set `SITE_ADDRESS=yourdomain.com, www.yourdomain.com`, save, then:

   ```bash
   docker compose up -d
   ```

Caddy gets and renews free Let's Encrypt certificates automatically. `deploy/.env` lives only on the server, and deploys never overwrite it, so put API keys and other secrets there too. Every variable in it is passed to the `api` container.

---

## Putting your real website and app in

- **Website → `web/`.** Anything in `web/` is served as-is. For a React/Vue/Svelte site, build it and put the output in `web/` (for Vite: `build.outDir: "../web"`), or add a build step to the workflow. Unknown paths fall back to `index.html`, so client-side routing works.
- **App backend → `api/`.** Any language works, as long as `api/Dockerfile` builds an image that:
  - listens on port **3000**
  - serves routes under **`/api/...`**
  - answers `GET /api/health` with HTTP 200 (used by the health check and the deploy)

  The server is **ARM64**: build on the server (the workflow already does) and use base images that publish arm64 builds (all official ones do).
- **A mobile app** just calls `https://yourdomain.com/api/...`.
- **Need a database?** Add it to `deploy/docker-compose.yml`, e.g.:

  ```yaml
    db:
      image: postgres:17-alpine
      restart: unless-stopped
      environment:
        POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      volumes:
        - db_data:/var/lib/postgresql/data
  ```

  Add `db_data:` under `volumes:`, put `POSTGRES_PASSWORD` in `deploy/.env`, and connect from the API at host `db`. Back it up regularly (`docker compose exec db pg_dump ...`).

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
