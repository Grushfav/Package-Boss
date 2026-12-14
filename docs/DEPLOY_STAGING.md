# Staging deploy

Staging is two pieces:

- **API** — the Express server in `server/`, as a Docker image on Render (`package-boss-api-staging`).
- **Frontend** — the Vite app as a Cloudflare Worker with static assets (`package-boss-frontend-staging`).

`main` and `render.yaml` are production. Do not push this work to `main`, do not sync `render.staging.yaml` over the production Blueprint, and do not change live Cloudflare, Neon, or Render resources from a script. Apply the steps below in the dashboards when you are ready.

The Workers API (`server/wrangler.jsonc`, `server/src/worker.ts`, Hyperdrive, Durable Objects) stays in the repo. It is an alternative, not this staging path.

## 1. Render service

`render.staging.yaml` defines one web service:

| Setting | Value |
| --- | --- |
| Name | `package-boss-api-staging` |
| Runtime | Docker |
| Branch | `staging` |
| Dockerfile | `./server/Dockerfile` |
| Docker build context | `./server` |
| Health check | `/api/health` |
| Plan | `starter` |

**Blueprint:** Render Dashboard → New → Blueprint. Choose this repo, branch `staging`, and Blueprint file `render.staging.yaml` (not `render.yaml`).

**Manual:** New Web Service → this repo → branch `staging` → runtime Docker. Set the Dockerfile path to `./server/Dockerfile`, the Docker context to `./server`, and the health check path to `/api/health`.

The image listens on `0.0.0.0:$PORT` and starts with `node dist/index.js`. `PORT` defaults to `5001`.

### Render environment variables

Set these on `package-boss-api-staging`. Values marked “you provide” are `sync: false` in the Blueprint. Paste them in the dashboard. Do not commit them.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | `5001` |
| `EMAIL_PROVIDER` | `console` |
| `WHATSAPP_PROVIDER` | `console` |
| `DATABASE_URL` | Staging Postgres URL (you provide). Not the production database. |
| `SECRET_KEY` | Long random string (you provide). Must not be `dev-secret-change-me` or `change-me-in-production`. |
| `JWT_SECRET_KEY` | Different long random string (you provide). |
| `FRONTEND_URL` | Frontend Worker origin, no trailing slash (you provide). See step 5. |
| `CORS_ORIGINS` | Same origin, or a comma-separated list (you provide). See step 5. |
| `GOOGLE_CLIENT_ID` | Google OAuth client id (you provide). |
| `FACEBOOK_APP_ID` | Facebook app id (you provide). |
| `FACEBOOK_APP_SECRET` | Facebook app secret (you provide). Server only. |

`SECRET_KEY` and `JWT_SECRET_KEY` must differ. The process rejects a missing `DATABASE_URL`, a SQLite URL, and those two insecure placeholder secrets when `NODE_ENV=production`.

You can leave `FRONTEND_URL` and `CORS_ORIGINS` as `http://localhost:5173` until the Worker URL exists, then set them in step 5. An env change restarts the service.

On boot the process still runs the in-process startup hooks (rate tiers, unidentified holder, admin/clerk promotion) against `DATABASE_URL`. A database error is logged and does not stop `/api/health`.

There is no Hyperdrive binding and no Durable Object in this container. Rate limits use an in-process map. Email broadcasts run in-process. `EMAIL_PROVIDER=console` logs messages instead of sending them.

## 2. Migrate the staging database

Express does not own the schema and does not run migrations. DDL stays in `backend/` (Flask-Migrate / Alembic). Point `flask db upgrade` at the **staging** `DATABASE_URL` only.

`load_dotenv` does not override variables already exported, so export `DATABASE_URL` in the shell before the command. A repo-root `.env` must not be allowed to win.

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

export DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE"
export FLASK_APP=wsgi:app
flask db upgrade
```

`backend/.flaskenv` already sets `FLASK_APP=wsgi:app`. `flask db current` shows the revision. Do not add a second migration tool for Express.

## 3. Render URL

After the first deploy, the service URL looks like:

`https://package-boss-api-staging.onrender.com`

Check `GET https://<render-host>/api/health`. Expect:

```json
{"status":"ok","service":"package-boss-api"}
```

The API base the frontend needs is that host plus `/api`:

`https://<render-host>/api`

## 4. Frontend Worker

`frontend/wrangler.jsonc` publishes the Vite build (`frontend/dist`) as static assets. `assets.not_found_handling` is `single-page-application`, so unknown paths serve `index.html`. The Worker name is `package-boss-frontend-staging`.

`npm run build` (`tsc -b && vite build`) reads `VITE_*` at build time. Vite loads env files from the **repo root** (`frontend/vite.config.ts` sets `envDir` to the parent directory). A variable already set in the shell wins over a root `.env`. Do not use `npm run build:render` for this deploy; that script is the Render static-site fallback, and the Worker does not need it.

| Build variable | Value |
| --- | --- |
| `VITE_API_URL` | Render API base, including `/api`. Example: `https://<render-host>/api` |
| `VITE_GOOGLE_CLIENT_ID` | Same public client id as Render `GOOGLE_CLIENT_ID` |
| `VITE_FACEBOOK_APP_ID` | Same public app id as Render `FACEBOOK_APP_ID` |

Do not put `FACEBOOK_APP_SECRET`, `SECRET_KEY`, or `JWT_SECRET_KEY` in a `VITE_` variable. Vite inlines those into the client bundle.

From a machine logged into the Cloudflare account that should own the staging Worker:

```bash
cd frontend
npm ci
export VITE_API_URL="https://<render-host>/api"
export VITE_GOOGLE_CLIENT_ID="your-google-oauth-client-id"
export VITE_FACEBOOK_APP_ID="your-facebook-app-id"
npm run build
npx wrangler deploy
```

Wrangler prints the workers.dev URL:

`https://package-boss-frontend-staging.<account-subdomain>.workers.dev`

Open a client route such as `/login` once to confirm the SPA fallback.

## 5. CORS

The API allows browser origins from `CORS_ORIGINS` (comma-separated) and always adds `FRONTEND_URL`. Trailing slashes are stripped. Nothing is hardcoded.

After `wrangler deploy`, set both on the Render service to the Worker origin (no path, no trailing slash):

```text
FRONTEND_URL=https://package-boss-frontend-staging.<account-subdomain>.workers.dev
CORS_ORIGINS=https://package-boss-frontend-staging.<account-subdomain>.workers.dev
```

Add another origin in `CORS_ORIGINS` with a comma if you also serve a custom hostname. Save the env vars so Render restarts the API. The browser `Origin` header must match one of those values exactly.

## Workers API (alternative, not this staging path)

`server/` can still run on Cloudflare Workers: `server/src/worker.ts`, Hyperdrive, and the `RateLimiterDO` / `BroadcastRunnerDO` classes. From `server/`, `npx wrangler deploy` publishes `package-boss-api` using `server/wrangler.jsonc`. That deploy expects the Hyperdrive binding and the Durable Object migrations already in that file, plus Worker secrets for `SECRET_KEY`, `JWT_SECRET_KEY`, and the OAuth values.

Do not use that path for this staging environment. The container above uses a normal `DATABASE_URL` and does not attach those bindings. On Node, rate limits and announcement email broadcasts fall back to in-process implementations. On Workers, those same in-process implementations are also used inside a request that has already talked to Hyperdrive, because a Durable Object call and a Hyperdrive query cannot share one request. The Durable Object classes stay in the Worker bundle.
