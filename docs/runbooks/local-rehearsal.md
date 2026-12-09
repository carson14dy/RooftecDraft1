# Local rehearsal on Omen (A53b)

Every rehearsal runs on Carson's desktop (Omen, Windows, Docker Desktop). It costs $0 and needs no AWS account. AWS is used once the stack is final, at go-live (A54).

Your own steps take under 15 minutes. The first image build is measured separately, because it depends on the cache and the network. A session running on Omen follows the same steps.

All data is synthetic. Nothing here touches a real customer.

Run this by hand on Omen, or from a Claude session running on Omen, never from a cloud session.

## 1. Once: set up the PC

1. Install Docker Desktop for Windows. Start it and wait until it says it is running.
2. Clone the repository: `git clone https://github.com/carson14dy/RooftecDraft1`. Open PowerShell in that folder.
3. Allow ports 80 and 443 for private networks in Windows Firewall. Do this by hand (Windows Defender Firewall > Allow an app or feature, or add an inbound rule for TCP 80 and 443, Private profile only). The scripts never change the firewall.
4. Put the phone on the same Wi-Fi as Omen.

## 2. The run

From the repository folder, in PowerShell. The default execution policy blocks scripts, so run this once at the start of the PowerShell session. It applies to that window only:

```
Set-ExecutionPolicy -Scope Process Bypass
```

1. `./scripts/rehearsal.ps1 up`
   - It finds Omen's LAN IP (the adapter with the lowest default-route metric) and prints the IP with its adapter name. If that is the wrong one, for example with a VPN on, run `up` again with `-Ip ADDRESS`. It writes the IP, with fresh random secrets, into `deploy/.env.rehearsal` (git-ignored).
   - It builds the same images as the server, times the build, starts the stack and records the tag (the commit's short hash).
   - The router may hand out a new IP later. Every `up` works the IP out again.
2. `./scripts/rehearsal.ps1 check`
   - It reads `/healthz`, runs `select postgis_full_version()` and reads the app container's peak memory against its 2 GB limit.
3. `./scripts/rehearsal.ps1 seed`
   - It creates the synthetic company "Rehearsal Roofing Co" (`owner@rehearsal.test`) and prints a one-time set-password token. Keep it for the phone step.
4. `./scripts/rehearsal.ps1 ca`
   - It copies Caddy's local root certificate out, so the phone can trust it. The script prints where the file is.

## 3. The phone

Send the root certificate file to the phone (email to yourself, a cable, or a shared folder).

- **iPhone:** open the file and allow the profile. Settings > General > VPN & Device Management > install the profile. Then Settings > General > About > Certificate Trust Settings, and turn on full trust for the Caddy root.
- **Android:** Settings > Security (or Security & privacy) > More security settings > Install from device storage > CA certificate. Pick the file. The menu names differ by phone.

Open `https://<IP>/` in the phone's browser, where `<IP>` is the address `up` printed. To set the password, open the set-password address on that same IP with the token from `seed`. Sign in as `owner@rehearsal.test`.

If the phone cannot install a root certificate, skip the phone step. It goes to the first deploy on the go-live stack.

## 4. Backup and restore check

`./scripts/rehearsal.ps1 backup`

- The real `ops/backup/backup.sh` and `restore-check.sh` need `sh`, `age`, `rclone`, `flock` and the docker CLI. Stock Windows has none of them, so the step runs through WSL: `wsl -d <distribution> bash scripts/rehearsal.sh backup`, using the first WSL distribution that is not Docker Desktop's own (`docker-desktop`). That needs a WSL Linux distribution with `age`, `rclone`, `flock` and the docker CLI (Docker Desktop's WSL integration for that distribution) installed.
- Without WSL the script says the step is skipped. The backup is then checked at the first deploy on the go-live stack.
- Installing WSL is Carson's call (free, but an install). It is not required.
- On Linux and macOS, run `./scripts/rehearsal.sh backup` directly.

## 5. Rollback

1. `./scripts/rehearsal.ps1 up -Tag second` builds the same commit again under a second tag. The build cache makes it quick.
2. `./scripts/rehearsal.ps1 rollback` moves back to the previous tag, using the state file. It works the IP out again, as `up` does; `-Ip ADDRESS` overrides it.
3. `./scripts/rehearsal.ps1 check` again to see it healthy.

## 6. Tear down

`./scripts/rehearsal.ps1 down`

It runs `down -v`, then removes the rehearsal images, the temporary files (`deploy/.rehearsal/`), the state file and `deploy/.env.rehearsal`. The stack, its data and the rehearsal images are removed; Docker's base images and build cache stay (`docker system prune` removes them if wanted).

After `down`, a new `up` makes a new Caddy root, so the phone must trust the new certificate again.

## Troubleshooting

- **Docker is not running:** start Docker Desktop and wait for "running", then repeat the step.
- **The phone cannot reach `https://<IP>/`:** same Wi-Fi? Firewall rule on the Private profile? Is the network marked Private in Windows? Did the IP change? Run `up` again, which rewrites it.
- **The phone says the certificate is not trusted:** on iPhone, full trust in Certificate Trust Settings is a separate switch from installing the profile.
- **Port 80 or 443 is busy:** stop the program using it (IIS, another web server, another stack), then run `up` again.
- **A shell script fails with a strange error:** a Windows checkout may have changed line endings. `.gitattributes` keeps `*.sh` as LF; re-clone or run `git add --renormalize .` and check out again.
- **The app is killed or restarts:** run `check`. If peak memory is near 2 GB, record it in `docs/tasks/A53b.md` and stop. A fix may change the server size and price.
- **`backup` says the repository path contains a space:** the backup scripts split paths on spaces. Clone the repository into a folder whose path has no spaces, then run `backup` again.
- **Something is half-started:** run `down`, then `up`.

## What this can't prove

A desktop cannot show these. Each goes to the first deploy on the go-live stack (A54):

- arm64 on the real instance;
- the database and Caddy sharing the same 2 GB as the app;
- the server's role reaching S3;
- the bucket refusing a wrong size or fingerprint through an upload link (the local disk store has no upload links);
- real DNS and the real certificate;
- the image build's peak memory on the 2 GB server;
- SSM's one command;
- the offsite backup copy;
- the real AWS bill.
