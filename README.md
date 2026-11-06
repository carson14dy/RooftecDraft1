# SiouxFallsApp

Website and app backend for the Sioux Falls App, hosted for free on Oracle Cloud's Always Free tier.

| Folder | What's in it |
| --- | --- |
| `web/` | The website (static files served at `/`) |
| `api/` | The app backend (Docker container served at `/api/...`) |
| `deploy/` | Production Docker Compose stack + Caddy (automatic HTTPS) |
| `infra/oracle/` | Terraform that creates the free Oracle Cloud server |
| `.github/workflows/deploy.yml` | Auto-deploy to the server on every push to `main` |

**Setting up hosting:** follow [`infra/oracle/README.md`](infra/oracle/README.md).

## Run it locally

You need Docker installed:

```bash
cd deploy && docker compose up --build
```

Then open <http://localhost>. The website calls `/api/health` and should show **API status: online**.
