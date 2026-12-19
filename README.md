# AirDrive

A premium, security-focused cloud storage platform. Create an account, upload and organise documents, preview them in the browser, share them with expiring or password-protected links, and manage storage from a polished, responsive interface.

AirDrive is a complete full-stack application: React + TypeScript + Tailwind CSS on the client, an Express API in TypeScript on the server, private object storage (local directory or any S3-compatible bucket), and SQLite (default, zero setup) or PostgreSQL for metadata.

## Features

- **Accounts** — registration, login, logout, email verification, password reset, profile management, account deletion. Argon2id password hashing, server-side sessions stored as hashes in `HttpOnly`, `SameSite` cookies.
- **Dashboard** — live storage usage, quota, recent files, recently opened documents, starred files, file categories, quick upload, search.
- **Files** — drag-and-drop uploads with progress and resumable/multipart uploads for large files; download, preview (images, video, audio, PDF, text), rename, move between folders, star, search, sort and filter, pagination.
- **Folders** — nested folders with breadcrumbs, rename, delete (to trash) and restore.
- **Trash** — soft delete with restore or permanent deletion, grouped by deletion batch.
- **Sharing** — private links with optional expiration, optional password, download permission toggle, view counts and revocation. Files are never publicly reachable; downloads go through short-lived signed URLs.
- **Security** — strict per-user ownership checks on every file, folder, share, upload and trash operation; server-side quota enforcement; rate limiting; input validation with Zod; file type/size validation; audit log; optional malware scanning (ClamAV or built-in heuristic checks).
- **Storage management** — usage breakdown by file type, quota, per-user allowance.
- **Settings** — profile, email verification status, password change, active sessions with per-session revocation, recent account activity, account deletion.

## Stack

| Layer | Technology |
| --- | --- |
| Client | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, lucide-react |
| Server | Node.js 22+, Express 5, TypeScript, Zod, tsx (dev) / esbuild (build) |
| Database | SQLite (built-in `node:sqlite` on Node ≥ 22.5, or `better-sqlite3`) or PostgreSQL (`pg`) |
| Storage | Private local directory (default) or S3-compatible object storage (`@aws-sdk/client-s3`) |
| Auth | Session cookies (`aird_session`), Argon2id (`@node-rs/argon2`), signed HMAC tokens for downloads / resets / verification |
| Mail | Resend API, any SMTP server, or disabled (verification links logged + returned in dev) |
| Malware | Optional ClamAV daemon; heuristic EICAC/executable checks otherwise |

## Quick start (local development)

Requires Node.js ≥ 22.13 (for the built-in SQLite driver; `better-sqlite3` is installed as an optional fallback on older runtimes).

```bash
cp .env.example .env        # adjust if needed; defaults work out of the box
npm install
npm run dev                 # API on :3010 (tsx watch) + Vite dev server on :5173
```

In development open the Vite URL printed in the terminal. Vite proxies `/api` to the API server.

Production-style run from a single process:

```bash
npm run build               # builds dist/client (Vite) and dist/server.js (esbuild)
npm start                   # serves API + client on http://0.0.0.0:$PORT (default 3000)
```

## Configuration

All configuration is via environment variables; see [`.env.example`](.env.example) for the full annotated template.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | HTTP port the server binds on `0.0.0.0` | `3000` |
| `APP_URL` | Public base URL used in emails and absolute links | `http://localhost:$PORT` |
| `APP_SECRET` | HMAC secret for signed download / reset / verification tokens. **Set in production.** | random per boot |
| `TRUST_PROXY` | Set to `1` when behind a reverse proxy | off |
| `DATABASE_URL` | PostgreSQL connection string. Empty = embedded SQLite | empty |
| `SQLITE_PATH` | SQLite file path when using SQLite | `$DATA_DIR/airdrive.sqlite` |
| `AUTO_MIGRATE` | Run schema migrations on boot (`0` disables) | `1` |
| `STORAGE_DRIVER` | `local` or `s3`. Setting `S3_BUCKET` switches to S3 automatically | `local` |
| `DATA_DIR` | Directory for local storage + SQLite | `./data` |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | S3-compatible private bucket settings | — |
| `SESSION_TTL_DAYS` | Session lifetime | `30` |
| `SIGNED_URL_TTL_SECONDS` | Lifetime of signed download/preview URLs | `300` |
| `QUOTA_DEFAULT_BYTES` | Default per-user quota | `5368709120` (5 GiB) |
| `MAX_UPLOAD_BYTES` | Maximum single file size | `2147483648` (2 GiB) |
| `UPLOAD_CHUNK_BYTES` | Resumable upload chunk size (min 5 MiB for S3) | `8388608` (8 MiB) |
| `RESEND_API_KEY` / `SMTP_*` / `MAIL_FROM` | Email delivery for verification and password reset | disabled |
| `CLAMAV_HOST`, `CLAMAV_PORT` | ClamAV daemon (INSTREAM protocol) | heuristic scanning only |

When no mail provider is configured, accounts still work: verification links are written to the server log and returned in the registration/resend response so self-hosted installs remain usable. Once a provider is configured, links are only sent by email.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | API + Vite dev server together |
| `npm run build` | Build the client bundle and the server bundle |
| `npm start` | Start the production server (serves API and client) |
| `npm run typecheck` | TypeScript check of the whole project |
| `npm test` | API integration tests (`tests/api.test.ts`) |

## Testing

```bash
npm run build
npm test
```

`tests/api.test.ts` boots a real server against a throwaway SQLite database and temporary storage directory, then exercises the API end to end: registration, upload, folders, star/move, search, sharing with password and expiration, the public viewer flow (including signed download redirects), cross-user isolation (another account cannot list, download, or address someone else's file), trash/restore, and dashboard/storage stats. See [docs/TESTING.md](docs/TESTING.md) for the full checklist including manual browser verification steps.

## Deployment

The repository ships with a multi-stage `Dockerfile` (Node 24 Alpine, non-root user, no native build dependencies needed because Node ships `node:sqlite`).

```bash
docker build -t airdrive .
docker run -p 3000:3000 \
  -e NODE_ENV=production \
  -e APP_SECRET=$(openssl rand -hex 32) \
  -e APP_URL=https://your-domain.example \
  -e DATA_DIR=/data \
  -v airdrive-data:/data \
  airdrive
```

The server binds `0.0.0.0:$PORT` and serves both the API and the built client. For durability across restarts/instances, set `DATABASE_URL` (PostgreSQL) and S3 settings (or mount a persistent volume for `/data`).

Step-by-step instructions, including reverse-proxy and HTTPS notes, are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

- [API reference](docs/API.md) — every endpoint, payloads, responses and error codes
- [Security notes](docs/SECURITY.md) — threat model, what is implemented, what is not claimed
- [Deployment guide](docs/DEPLOYMENT.md) — Docker, environment tuning, TLS, scaling
- [Testing guide](docs/TESTING.md) — automated tests and manual verification checklist

## Project structure

```
client/                 React SPA (Vite + Tailwind)
  src/lib/              API client, auth context, upload/keyboard helpers, types
  src/components/       AppShell, FileTable, FileDialogs, UploadPanel, UI kit
  src/pages/            Landing, auth pages, Dashboard, Files, Starred, Recent,
                        Shared, Trash, Storage, Settings, public share viewer
server/
  index.ts              Express app bootstrap, security headers, static SPA serving
  config.ts             Environment parsing
  db.ts / schema.ts     Database adapter (SQLite + PostgreSQL) and migrations
  middleware/auth.ts    Session resolution and ownership helpers
  routes/               auth, account, dashboard, storage, folders, files,
                        uploads, shares, public, objects, trash
  services/             storage drivers (local/S3), mail, malware scan, cleanup
  lib/                  security (hashing, signing, validation), rate limiting, http
tests/api.test.ts       End-to-end API integration tests
docs/                   API, security, deployment and testing documentation
```
