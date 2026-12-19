# AirDrive — Security Notes

This document describes what AirDrive actually implements, how to configure it safely, and what it does **not** claim.

## Encryption — what is and is not implemented

| Aspect | Status |
| — | — |
| **Encryption in transit** | The server is designed to run behind TLS (HTTPS). It sets HSTS, `Secure` cookies in production, and never sends credentials in URLs. TLS termination is a deployment concern (see [DEPLOYMENT.md](DEPLOYMENT.md)). |
| **Encryption at rest** | Provided by the underlying infrastructure: disk/volume encryption on the host, or S3 server-side encryption (SSE-S3 / SSE-KMS) configured on the bucket. AirDrive stores files in private object storage and does not add application-layer encryption on top. |
| **Client-side / end-to-end encryption** | **Not implemented.** The server can read file contents (it performs server-side malware scanning and generates previews). AirDrive does not claim end-to-end encryption. |

## Authentication and sessions

- Passwords are hashed with **Argon2id** (`@node-rs/argon2`, memory ≥ 19 MiB, time ≥ 2, parallelism 1). Password hashes never leave the server.
- Passwords must be at least 10 characters and are validated server-side with Zod on every endpoint.
- Sessions are random 256-bit tokens. Only an **HMAC-SHA256 hash** of the token is stored in the `sessions` table; the raw token lives in an `HttpOnly`, `SameSite=Lax` cookie (`aird_session`), marked `Secure` in production.
- Sessions expire after `SESSION_TTL_DAYS` (default 30) and can be listed and revoked individually or all-at-once from **Settings → Security**. Changing a password revokes every other session.
- Email verification tokens and password-reset tokens are single-use, time-limited, and stored as hashes. Requesting a reset never reveals whether an email exists.
- Reset requests invalidate all existing sessions for the account once the password is changed.
- Login, registration, verification resend and password reset are rate limited per IP and per email.
- If no mail provider is configured, verification links are shown inside the app for the requesting user only (never returned when a provider is configured). This keeps self-hosted installs usable without weakening accounts that use email delivery.

## Authorization and ownership

- Every file, folder, upload session, share link and trash operation resolves the resource **together with `user_id = currentUser.id`** server-side. A resource owned by another user is indistinguishable from a missing one (`404`).
- Folder moves reject cycles and cross-user parent folders.
- Upload sessions are bound to the authenticated user; completion checks ownership and quota again before inserting the file record.
- Trash restore verifies that the parent folder still exists and still belongs to the user; otherwise the file is restored to the root.
- Share links are addressed by a 144-bit random token. The public endpoints validate expiration, revocation and password state on every request; revoked links become unreachable immediately.

## Private storage and signed URLs

- Objects are stored under random keys (never derived from user-controlled filenames) inside a private bucket or a private directory that is **never** served directly.
- The only way to read file bytes is through short-lived signed URLs (`SIGNED_URL_TTL_SECONDS`, default 300 s) that are HMAC-signed and bound to the storage key, filename, content type, disposition and expiry.
- The S3 driver issues genuine presigned URLs; the local driver issues server-signed URLs pointing at `/api/objects/:token`, which validates the signature, checks the file is not trashed, supports `Range` requests, and streams bytes with `Content-Disposition` and `Cache-Control: private, no-store`.
- Password-protected share links require unlocking first; the unlock exchanges the password for a short-lived signed access token that is required on content/download URLs.
- Downloads through share links are refused with `403` when the owner disabled download permission.
- No permanent public object URLs and no storage credentials are ever sent to the browser.

## Quota enforcement

- Used storage is computed **from the database** (`SUM(size_bytes)` of non-deleted files) — values from the client are never trusted.
- Quota is checked before an upload begins and re-checked atomically when the file record is created (single uploads check the byte budget; multipart uploads enforce `MAX_UPLOAD_BYTES` and remaining quota on each chunk).
- Deleting a file to trash still counts toward usage (it can be restored); permanent deletion frees the quota.

## Input validation

- Every endpoint parses its body/query with Zod schemas (lengths, formats, enums). Invalid input returns `400 { error: { code, message } }`.
- File names are sanitised (control characters and path separators stripped, trimmed, 1–255 chars). Extensions are validated; MIME types are derived from an allow-list for previews.
- Path handling never joins user input into filesystem paths; storage keys are server-generated.

## File upload safety

- Allowed-size and allowed-type checks are performed on the server during the stream, not only in the browser.
- Optional **ClamAV** integration (`CLAMAV_HOST`) scans each stored object via INSTREAM. Without ClamAV, a lightweight heuristic scanner flags executables (MZ/ELF/Mach-O, scripts) and embedded EICAR test signatures.
- Infected or unscannable objects are deleted before any file record is created; the attempt is written to the audit log.

## Web hardening

- Security headers on every response: `Content-Security-Policy` (self-only scripts, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy`, and HSTS in production.
- API responses are `Cache-Control: no-store`; no CORS wildcard is enabled (same-origin SPA).
- Cookies are `HttpOnly` and `SameSite=Lax`. State-changing requests are JSON or raw-body to same-origin endpoints, requiring preflight for any cross-origin browser request.
- Uploads and public endpoints are rate limited per IP; auth endpoints also per account identifier.
- Errors never include stack traces or SQL details in production.

## Audit log

Important events are recorded with user, action, target, IP, user agent, timestamp and small metadata: registration, login, failed login, logout, password change, password reset, email verification, profile update, session revocation, account deletion, file upload/download/rename/move/star/trash/restore/delete, folder create/rename/delete, share create/update/revoke, share unlock/view/download. Users can review their own recent activity in **Settings → Security**.

## Secrets

- `APP_SECRET` should be a long random value supplied via environment variables; never commit `.env`.
- S3 credentials, mail provider keys and ClamAV host come from the environment only.
- `.env.example` contains placeholders, never real values.

## Operational recommendations

1. Set `NODE_ENV=production` and a strong `APP_SECRET`.
2. Terminate TLS at a reverse proxy or platform load balancer (the server sets `Secure` cookies in production; set `TRUST_PROXY=1` behind a proxy so IPs and rate limits are accurate).
3. Use PostgreSQL (`DATABASE_URL`) and S3-compatible storage for multi-instance deployments.
4. Enable ClamAV (`CLAMAV_HOST`) in environments where untrusted files are expected.
5. Back up the database and object storage; include the `.env` secret in your secrets manager.

## Known limitations

- End-to-end encryption is not implemented and is not claimed.
- Virus scanning without ClamAV is heuristic and cannot guarantee detection.
- Rate limiting is in-process memory; with multiple instances, a shared store (e.g. Redis) would be needed for global limits.
- Local disk storage is tied to a single instance; use S3 for horizontal scaling.
