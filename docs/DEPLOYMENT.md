# AirDrive — Deployment Guide

AirDrive builds to a single Node.js process that serves both the API (`/api/*`) and the built React client, listening on `0.0.0.0:$PORT`.

## 1. Prerequisites

- Node.js **22.13+** (the built-in `node:sqlite` driver is used; Node 24 LTS is recommended and used by the Docker image).
- Optional for production scale: PostgreSQL 14+ and an S3-compatible bucket (AWS S3, MinIO, Cloudflare R2, Backblaze B2, …).

## 2. Build and run without Docker

```bash
npm ci
npm run build
NODE_ENV=production PORT=3000 APP_SECRET="$(openssl rand -hex 32)" \
APP_URL="https://drive.example.com" npm start
```

`npm start` runs `node dist/server.js`, which serves `dist/client` for non-API GET routes with SPA fallback and returns JSON `404` for unknown API paths.

## 3. Docker

The image is multi-stage, based on `node:24-alpine`, runs as a non-root user, and requires no native toolchain at runtime.

```bash
docker build -t airdrive .

docker run -d --name airdrive -p 3000:3000 \
  -e NODE_ENV=production \
  -e APP_SECRET="$(openssl rand -hex 32)" \
  -e APP_URL="https://drive.example.com" \
  -e DATA_DIR=/data \
  -v airdrive-data:/data \
  airdrive
```

- `/data` holds the SQLite database and local file storage; mount a volume so data survives restarts.
- Behind a reverse proxy also set `TRUST_PROXY=1`.

## 4. Environment variables

See `.env.example` for the annotated list. The most important ones for production:

| Variable | Production guidance |
| --- | --- |
| `NODE_ENV` | `production` — enables `Secure` cookies, HSTS, and hides internals in errors |
| `APP_SECRET` | Random 32-byte hex string. Required: signs download/verify/reset/share tokens |
| `APP_URL` | Public HTTPS origin, used in emails and share links |
| `PORT` | Port the process binds (default `3000`) |
| `TRUST_PROXY` | `1` when behind a TLS-terminating proxy |
| `DATABASE_URL` | PostgreSQL URL; leave empty for SQLite |
| `STORAGE_DRIVER` | `local` (default) or `s3` (auto-selected when `S3_BUCKET` is set) |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Private S3-compatible bucket. Keep the bucket private (no public policy); AirDrive accesses it only with signed URLs |
| `QUOTA_DEFAULT_BYTES` | Per-user storage allowance (default 5 GiB) |
| `MAX_UPLOAD_BYTES`, `UPLOAD_CHUNK_BYTES` | File-size cap and resumable chunk size (≥ 5 MiB for S3) |
| `RESEND_API_KEY` or `SMTP_*` | Email delivery for verification and password reset |
| `CLAMAV_HOST`, `CLAMAV_PORT` | Optional ClamAV daemon for malware scanning |

## 5. Database

- **SQLite** — zero configuration; file at `SQLITE_PATH` (default `$DATA_DIR/airdrive.sqlite`). Schema migrations run on boot unless `AUTO_MIGRATE=0`. Good for single-instance self-hosting.
- **PostgreSQL** — set `DATABASE_URL` (`postgres://user:pass@host:5432/airdrive`). Migrations run automatically on boot. Use this for multiple instances or larger scale.

Migrations are defined in `server/schema.ts` and are idempotent (create tables/indexes if missing).

## 6. HTTPS

AirDrive expects TLS to be terminated in front of it:

- **Platform load balancers / PaaS** — provide TLS automatically; enable forwarded headers and set `TRUST_PROXY=1`.
- **Nginx** example:

```nginx
server {
  listen 443 ssl http2;
  server_name drive.example.com;
  ssl_certificate     /etc/letsencrypt/live/drive.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/drive.example.com/privkey.pem;

  client_max_body_size 2g;          # match MAX_UPLOAD_BYTES

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_request_buffering off;    # streaming uploads
    proxy_read_timeout 3600s;
  }
}
```

With `TRUST_PROXY=1` the app reads `X-Forwarded-*` for client IPs (used in rate limits and audit logs) and origin generation.

## 7. Storage backends

**Local (`STORAGE_DRIVER=local`)** — objects are written under `$DATA_DIR/storage/objects/<random-key>`. Nothing is served directly from that directory; reads go through `/api/objects/:token` signed URLs. Use a persistent volume.

**S3-compatible (`S3_BUCKET=…`)** — store objects privately; the app requests presigned GET URLs (short TTL) and uses multipart uploads for resumable chunks. Configure CORS on the bucket only if you want the browser to PUT directly to S3 (the default flow proxies uploads through the API, so no bucket CORS is required).

## 8. Mail

Set `RESEND_API_KEY` (with `MAIL_FROM`) or `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS` to deliver verification and password-reset emails. Without any provider, AirDrive logs verification links and returns them in the registration response so a fresh self-hosted install can be verified.

## 9. Health check and operations

- `GET /api/health` returns `{ "ok": true }` — use for liveness/readiness probes.
- Expired upload sessions and abandoned multipart uploads are cleaned up by a periodic background task on boot.
- Logs go to stdout/stderr; no access to storage credentials is exposed in responses.

## 10. Scaling notes

- Run multiple stateless app instances behind a load balancer with **PostgreSQL** + **S3** storage. Move rate limiting to a shared store if you need global limits (current limiter is in-process).
- `QUOTA_DEFAULT_BYTES` can be adjusted per environment; existing users keep their stored quota unless updated.

## 11. Local development

```bash
npm install
npm run dev   # API on :3010 + Vite on :5173 with /api proxy
```

Demo/sample data is not seeded; create an account through the sign-up page.
