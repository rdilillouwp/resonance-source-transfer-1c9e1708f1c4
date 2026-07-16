# RESONANCE — Migration Guide
**How to run RESONANCE outside of Replit**

Generated: 2026-07-15

---

## Table of Contents
1. [Prerequisites](#1-prerequisites)
2. [Install & Build](#2-install--build)
3. [Database Restore](#3-database-restore)
4. [Environment Variables](#4-environment-variables)
5. [Start the Application](#5-start-the-application)
6. [Process Manager](#6-process-manager)
7. [TLS & Reverse Proxy](#7-tls--reverse-proxy)
8. [Replacing the Replit OpenAI Integration](#8-replacing-the-replit-openai-integration)
9. [Health Checks](#9-health-checks)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Prerequisites

| Tool | Minimum Version | Notes |
|------|----------------|-------|
| Node.js | 20 LTS | The codebase targets `@types/node` 20 |
| npm | 10+ | Bundled with Node 20 |
| PostgreSQL | 14+ | 16 recommended to match the dump |
| pg_restore / psql | matching Postgres version | |
| Git | any | Optional; only needed if you clone rather than use the archive |

---

## 2. Install & Build

```bash
# 1. Unzip the source archive
unzip resonance-export-2026-07-15.zip -d resonance
cd resonance

# 2. Install dependencies
npm install

# 3. Build the production bundle
#    This compiles the React frontend (Vite) and bundles the Express server (esbuild).
npm run build
```

The build output is placed in `dist/`:
- `dist/index.cjs` — the Express server bundle
- `dist/public/` — the compiled frontend assets

---

## 3. Database Restore

The dump (`resonance-db-2026-07-15.sql`) is a plain-SQL `pg_dump` export.

### 3a. Create the target database

```bash
# Connect as a superuser (e.g. postgres)
psql -U postgres -c "CREATE USER resonance WITH PASSWORD 'your-password';"
psql -U postgres -c "CREATE DATABASE resonancedb OWNER resonance;"
psql -U postgres -c "GRANT ALL PRIVILEGES ON DATABASE resonancedb TO resonance;"
```

### 3b. Restore the dump

```bash
psql -U resonance -d resonancedb -f resonance-db-2026-07-15.sql
```

For very large dumps, prefer piping through `pv` to monitor progress:

```bash
pv resonance-db-2026-07-15.sql | psql -U resonance -d resonancedb
```

### 3c. Set DATABASE_URL

```bash
export DATABASE_URL="postgresql://resonance:your-password@localhost:5432/resonancedb"
```

### 3d. Run pending migrations (if any)

The app runs migrations automatically on startup via Drizzle ORM. If you want
to run them manually before starting:

```bash
npm run db:migrate
```

> **Note:** Migrations are idempotent. Running them multiple times is safe.

---

## 4. Environment Variables

See `env-vars-manifest.txt` (in this same directory) for the full list of every
environment variable, its purpose, and whether it is required or optional.

### Minimal required set for production

```bash
# Database
export DATABASE_URL="postgresql://resonance:pass@localhost:5432/resonancedb"

# Server
export NODE_ENV="production"
export SESSION_SECRET="<64-char random string>"  # e.g. openssl rand -hex 32

# OpenAI (see section 8 for Replit integration replacement)
export OPENAI_API_KEY="sk-..."

# Cryptographic secrets — generate each independently
export PROOF_HMAC_SECRET="$(openssl rand -hex 32)"
export API_KEY_HMAC_SECRET="$(openssl rand -hex 32)"
export NDA_HMAC_SECRET="$(openssl rand -hex 32)"
export RECORD_HMAC_SECRET="$(openssl rand -hex 32)"

# TOTP encryption — must be a 32-byte base64-encoded AES key
export TOTP_ENCRYPTION_KEY="$(openssl rand -base64 32)"

# PayPal (required in production for billing)
export PAYPAL_CLIENT_ID="..."
export PAYPAL_CLIENT_SECRET="..."
export PAYPAL_WEBHOOK_ID="..."
export PAYPAL_MODE="live"   # or "sandbox" for testing

# Email
export SMTP_HOST="smtp.sendgrid.net"
export SMTP_PORT="587"
export SMTP_USER="apikey"
export SMTP_PASS="SG...."
export SMTP_FROM="noreply@yourdomain.com"
```

### Optional but recommended

```bash
# OAuth — GitHub login
export GITHUB_CLIENT_ID="..."
export GITHUB_CLIENT_SECRET="..."

# OAuth — Google login
export GOOGLE_CLIENT_ID="..."
export GOOGLE_CLIENT_SECRET="..."

# Exa (web grounding / evidence retrieval)
export EXA_API_KEY="..."

# Ops alerts
export OPS_ALERT_EMAIL="ops@yourdomain.com"
```

---

## 5. Start the Application

```bash
# Production start (after npm run build)
NODE_ENV=production node dist/index.cjs

# The server binds to PORT (default: 5000).
# All API routes and the React frontend are served from the same process.
```

The server will:
1. Apply any pending database migrations automatically.
2. Run schema health checks; it will refuse to start if the schema is inconsistent.
3. Seed reference data (protocol tiers, subscription plans, etc.).
4. Bind to the configured PORT and begin serving traffic.

Look for `[BIND]` and `[BOOT]` log lines to confirm successful startup.

---

## 6. Process Manager

Use **PM2** for production deployments. It handles auto-restart, log rotation,
and startup-on-boot registration.

### Install PM2

```bash
npm install -g pm2
```

### Create `ecosystem.config.cjs`

```js
module.exports = {
  apps: [
    {
      name: "resonance",
      script: "dist/index.cjs",
      instances: 1,           // Single instance — session state is in-process
      exec_mode: "fork",      // NOT cluster — the runtime has in-memory session state
      env: {
        NODE_ENV: "production",
        PORT: 5000,
        // ... all other env vars here, or load from a .env file
      },
      max_memory_restart: "2G",
      error_file: "logs/resonance-error.log",
      out_file: "logs/resonance-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
    },
  ],
};
```

> **Important:** Run in `fork` mode (single instance), NOT `cluster` mode.
> The RESONANCE runtime holds per-session state in memory during execution.
> Running multiple clustered instances without a shared session store will
> cause routing inconsistencies where requests for a session land on the
> wrong instance.

### Start with PM2

```bash
pm2 start ecosystem.config.cjs
pm2 save          # persist across reboots
pm2 startup       # register as a system service
```

### Useful PM2 commands

```bash
pm2 logs resonance        # tail logs
pm2 status                # show process status
pm2 restart resonance     # zero-downtime restart
pm2 stop resonance        # stop the process
```

---

## 7. TLS & Reverse Proxy

RESONANCE's Express server serves plain HTTP. TLS termination must be handled
by a reverse proxy in front of it.

### Nginx (recommended)

Install Nginx and Certbot:

```bash
# Ubuntu / Debian
sudo apt install nginx certbot python3-certbot-nginx

# Obtain a certificate
sudo certbot --nginx -d yourdomain.com
```

Example Nginx site config (`/etc/nginx/sites-available/resonance`):

```nginx
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    include             /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam         /etc/letsencrypt/ssl-dhparams.pem;

    # Increase timeouts for long-running AI sessions (up to 10 minutes)
    proxy_read_timeout    600s;
    proxy_connect_timeout  60s;
    proxy_send_timeout    600s;

    # Required for SSE (server-sent events) streaming
    proxy_buffering       off;
    proxy_cache           off;
    proxy_http_version    1.1;

    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # WebSocket upgrade support
    proxy_set_header Upgrade    $http_upgrade;
    proxy_set_header Connection "upgrade";

    location / {
        proxy_pass http://127.0.0.1:5000;
    }
}
```

Enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/resonance /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### Caddy (alternative — auto-TLS)

```
yourdomain.com {
    reverse_proxy localhost:5000 {
        flush_interval -1       # disable buffering for SSE
        transport http {
            read_timeout  600s
            write_timeout 600s
        }
    }
}
```

### Trust proxy setting

The Express app is configured with `app.set("trust proxy", 1)`. This is correct
when exactly one reverse proxy sits in front. If you have additional load
balancers or CDN layers, increase the trust level accordingly.

---

## 8. Replacing the Replit OpenAI Integration

On Replit, OpenAI calls are routed through Replit's AI integration proxy, which
injects its own API key and base URL. Outside Replit, you use a direct OpenAI
API key.

### What to change

**On Replit**, the runtime receives:
```
AI_INTEGRATIONS_OPENAI_API_KEY=<injected by Replit>
AI_INTEGRATIONS_OPENAI_BASE_URL=http://localhost:1106/modelfarm/openai
```

**Outside Replit**, set instead:
```bash
export OPENAI_API_KEY="sk-..."   # your direct OpenAI API key
# Do NOT set AI_INTEGRATIONS_OPENAI_BASE_URL — it will default to api.openai.com
```

The server code (in `server/lib/runtime/providers/`) checks for
`AI_INTEGRATIONS_OPENAI_API_KEY` first, then falls back to `OPENAI_API_KEY`.
As long as `AI_INTEGRATIONS_OPENAI_API_KEY` is not set, `OPENAI_API_KEY`
is used with the standard OpenAI base URL.

### Model names

The default model constants live in `server/lib/runtime/model-defaults.ts`.
Override them with environment variables if needed:

```bash
export OPENAI_DEFAULT_MODEL="gpt-4o"          # primary synthesis model
export OPENAI_MINI_MODEL="gpt-4o-mini"        # lighter tasks
```

### Anthropic (optional failover)

```bash
export ANTHROPIC_API_KEY="sk-ant-..."
export ANTHROPIC_DEFAULT_MODEL="claude-sonnet-4-5"
```

### Exa (web grounding)

On Replit this is injected as `AI_INTEGRATIONS_EXA_API_KEY`. Outside Replit:

```bash
export EXA_API_KEY="<your Exa API key>"
```

---

## 9. Health Checks

The server exposes three health endpoints:

| Endpoint | Purpose | Returns |
|----------|---------|---------|
| `GET /healthz/live` | Liveness — is the process up? | 200 always |
| `GET /healthz/ready` | Readiness — is the DB reachable and boot complete? | 200 ready / 503 not ready |
| `GET /healthz` | Alias for `/healthz/ready` | same as above |

Use `/healthz/ready` for load balancer health probes. It returns 503 until
all startup seeds have completed and the database is reachable.

---

## 10. Troubleshooting

### Server refuses to start

Check these first (in order):
1. **`DATABASE_URL`** — is it set and reachable? Test with `psql "$DATABASE_URL" -c "SELECT 1"`.
2. **`PROOF_HMAC_SECRET`** — must be set and distinct from `API_KEY_HMAC_SECRET`.
3. **`TOTP_ENCRYPTION_KEY`** — must be set in all environments.
4. **Schema health** — look for `[SCHEMA-HEALTH]` lines in the startup log.
   If tables are missing, the migration may not have applied. Run `npm run db:migrate`.
5. **`NODE_ENV=production`** — in production mode, `PAYPAL_WEBHOOK_ID` is also required.

### SSE / streaming sessions stall

- Ensure `proxy_buffering off` is set in Nginx (or equivalent in your proxy).
- Ensure `proxy_read_timeout` is at least 600s (AI sessions can run for minutes).

### Sessions stuck as `in_progress` after restart

The server can auto-resume interrupted sessions on startup:
```bash
export AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP=true
export AUTO_RESUME_STARTUP_CONCURRENCY=3
export AUTO_RESUME_STARTUP_MAX_SESSIONS=20
```

### Port already in use

```bash
export PORT=3001  # or any available port
```

### Build fails with Vite errors

Ensure the build runs with `NODE_ENV=production` unset (Vite needs dev plugins available during build):
```bash
# Build without NODE_ENV=production (the build script sets it correctly internally)
npm run build
```
