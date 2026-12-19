# AirDrive API Reference

All endpoints are JSON under `/api` unless noted. Authentication uses the `aird_session` cookie set on registration/login (`HttpOnly`, `SameSite=Lax`, `Secure` in production).

Errors are returned as `{ "error": { "code": "machine_code", "message": "Human readable message", "details": [...]? } }` with an appropriate `4xx/5xx` status. Unauthorised requests return `401 { code: "unauthorized" }`; resources owned by another user return `404` (not `403`) so their existence is not revealed.

## Health

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Liveness probe → `{ ok: true }` |

## Authentication — `/api/auth`

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| POST | `/register` | `{ name, email, password }` | `201` `{ user, session, emailDelivery, emailVerification }` + session cookie. `409` if email taken. When mail is disabled, `emailVerification.verificationUrl` is returned for the registering client only. |
| POST | `/login` | `{ email, password }` | `200` `{ user, session }` + cookie; `401` invalid credentials (rate limited). |
| POST | `/logout` | — | `200 { ok: true }`, clears cookie and revokes session. |
| GET | `/me` | — | `200` `{ user, userAgent, metadata }`. |
| POST | `/verify-email` | `{ token }` | `200 { verified: true }`; `400` invalid/expired token. |
| POST | `/resend-verification` | — | `200` same shape as register (rate limited). |
| POST | `/forgot-password` | `{ email }` | Always `200 { ok: true }` (does not reveal whether the account exists). |
| POST | `/reset-password` | `{ token, newPassword }` | `200 { ok: true }`; revokes other sessions. |

## Account — `/api/account` *(auth)*

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| PATCH | `/profile` | `{ name }` | `200 { name }` |
| POST | `/password` | `{ currentPassword, newPassword }` | `200 { ok: true }`; revokes other sessions. |
| GET | `/sessions` | — | `200 { sessions: SessionInfo[] }` with `{ id, current, ip, userAgent, createdAt, expiresAt }` |
| DELETE | `/sessions/:id` | — | `200 { ok, currentRevoked }` |
| DELETE | `/sessions` | — | `200 { ok, revoked }` — revoke all other sessions. |
| GET | `/audit?limit=50` | — | `200 { entries: AuditRecord[] }` — recent activity for the user. |
| DELETE | `/` | `{ password, confirmEmail }` | `200 { ok: true }` — deletes the account, all files, objects and sessions. |

## Dashboard & storage — `/api/dashboard`, `/api/storage` *(auth)*

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/dashboard` | `200 { storage, recentFiles, recentlyOpened, starredFiles }` — all computed from the database. |
| GET | `/api/storage` | `200` storage summary: used/available bytes, quota, breakdown by file category. |
| GET | `/api/storage/limits` (under `/api/account` or storage) | Effective limits (`maxUploadBytes`, `chunkBytes`). |

## Folders — `/api/folders` *(auth)*

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| POST | `/` | `{ name, parentId? }` | `201 { folder }`; validates ownership of parent and sibling name uniqueness. |
| GET | `/` | — | `200 { folders }` — the user's folder tree. |
| PATCH | `/:id` | `{ name?, parentId? }` | `200 { folder }`; rejects cycles and non-owned parents. |
| DELETE | `/:id` | — | `200 { ok, batchId }` — moves folder and descendants to trash. |

## Files — `/api/files` *(auth)*

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/?view=all\|recent\|starred&folderId=&kind=&q=&sort=updated\|name\|size\|opened&order=asc\|desc&page=&pageSize=` | `{ items, view, folderId, breadcrumbs, page, pageSize, total, totalPages, totalBytes }` |
| GET | `/:id` | `{ file }` (includes active `shareCount`). |
| PATCH | `/:id` | `{ name?, folderId?, isStarred? }` → `{ file }`. |
| POST | `/:id/open` | Records recently opened → `{ ok, openedAt }`. |
| DELETE | `/:id` | Soft-delete → `{ ok, batchId }`. |
| POST | `/:id/restore` | Restore a single file → `{ ok, file }`. |
| GET | `/:id/url?disposition=inline\|attachment` | `{ url, expiresAt, provider, file }` — short-lived signed URL. |
| GET | `/:id/download` | `302` to a signed attachment URL (audited). |

## Uploads — `/api/uploads` *(auth)*

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/single?name=&folderId=` | Raw request body is the file. Streams to storage with size/type checks and quota enforcement → `201 { file }`. |
| POST | `/init` | `{ name, sizeBytes, folderId?, mimeType? }` → `201` upload session `{ uploadId, chunkSize, partsTotal, ... }`. |
| GET | `/:id` | Session state incl. uploaded parts (for resume). |
| PUT | `/:id/parts/:partNumber` | Raw chunk body (≤ chunk size) → `{ partNumber, size }`. |
| POST | `/:id/complete` | Assembles the object, scans, creates the file → `{ file }` (idempotent). |
| DELETE | `/:id` | Aborts the session and deletes temporary data. |

## Shares — `/api/shares` *(auth)*

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/` | `{ links: ShareLink[] }` for the user, with state (`active`, `expired`, `revoked`), counts and file summary. |
| POST | `/` | `{ fileId, expiresIn?: '1h'\|'1d'\|'7d'\|'30d'\|'never', expiresAt?, password?, allowDownload? }` → `201 { link }` with `url: <APP_URL>/s/<token>`. Max 25 active links per file. |
| PATCH | `/:id` | `{ expiresAt?, password?, allowDownload? }` → `200 { link }`. |
| DELETE | `/:id` | Revoke → `200 { ok: true }`. |

## Public sharing — `/api/public` *(no auth, rate limited)*

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/shares/:token?access=` | Metadata `{ token, requiresPassword, unlocked, allowDownload, expiresAt, file, previewUrl, downloadUrl }`. URLs are `null` until unlocked when a password is required. |
| POST | `/shares/:token/unlock` | `{ password }` → `200 { ...metadata, accessToken, accessExpiresAt }`; `401 invalid_password` on mismatch (10 attempts / 15 min). |
| GET | `/shares/:token/content?access=` | `302` to a short-lived signed URL for inline preview; `401 password_required` if locked. |
| GET | `/shares/:token/download?access=` | `302` to a short-lived signed attachment URL; `403 download_disabled` when the owner disabled downloads. |

Revoked or expired links return `404/410`. Every view/download is audited and counted.

## Signed object access — `/api/objects/:token` *(no auth, signed)*

Validates the HMAC-signed, short-lived token (bound to storage key, filename, content type, disposition and expiry), checks the file is not trashed, and streams bytes. Supports `Range` requests (`206 Partial Content`, `416` on unsatisfiable ranges). S3 storage returns genuine presigned S3 URLs instead of hitting this route.
