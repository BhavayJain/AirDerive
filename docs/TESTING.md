# AirDrive — Testing Guide

## Automated tests

```bash
npm run build     # optional for the API tests, required before testing the bundled UI
npm test          # runs tests/api.test.ts with tsx + node:test
```

`tests/api.test.ts` boots the real Express server (`server/index.ts` via tsx) against:

- a temporary SQLite database and storage directory (`mkdtemp`), and
- a random local port,

then drives the HTTP API end to end with `fetch`:

1. **Health** — `/api/health` responds `ok`.
2. **Registration & session** — new account register sets the `aird_session` cookie; `/api/auth/me` returns the user.
3. **Upload** — single-file upload stores bytes and returns the file record; listing (`/api/files`) shows it; quota usage reflects it.
4. **Folders & organisation** — create folder, move a file into it, breadcrumbs resolve, star/unstar, `view=starred` and search `q=` work.
5. **Download** — `/api/files/:id/url` returns a signed URL that streams the exact bytes; the URL is short-lived and rejects tampered signatures.
6. **Sharing** — create a password-protected link with expiration; public metadata reports `requiresPassword`; wrong password is rejected; correct password unlocks and issues an access token; the content endpoint redirects to a signed object URL that returns the file bytes; revoking the link makes it unreachable.
7. **Ownership isolation** — a second account cannot list, read, download, rename, share, or trash the first account's files (`404`), and cannot see the first user's folders.
8. **Trash** — deleting moves the file to trash (still counting toward usage), restore brings it back, permanent delete frees quota.
9. **Audit log & sessions** — account activity lists recent actions; sessions endpoint lists the current session.

Unit-style coverage lives alongside the API checks (e.g. validation rejections for bad emails/passwords, upload type rejection, tampered signed URL rejection).

## Manual browser checklist

After `npm run dev` (or against the deployed URL):

| Step | Expected |
| --- | --- |
| Open `/` | Premium landing page with hero, feature sections, pricing and call-to-action buttons. |
| Sign up at `/sign-up` | Account created; verification banner appears with resend option. When mail is disabled, the verification link is shown in the UI. |
| Dashboard | Storage donut, used/available numbers, recent files, starred, categories, quick upload, search — all populated from the API. |
| Drag & drop a file onto **My Files** | Upload panel shows progress, file appears in the table without a manual refresh. |
| Preview a PNG/PDF/TXT | Preview dialog renders content; download works. |
| Create folder, rename, move | Actions update immediately; breadcrumbs navigate nested folders. |
| Star a file | Appears under **Starred**. |
| Share a file with password + expiry | Copy the `/s/<token>` link; open it in a private window: password prompt appears, wrong password shows an error, correct password reveals metadata, preview and download. Download-disabled links hide the download button. |
| Revoke the link | Public URL shows "link no longer available". |
| Trash | Deleted file appears in **Trash**; restore and delete-forever both work. |
| Storage page | Usage breakdown matches uploaded files. |
| Settings → Account / Security | Profile update, password change, session list and revocation, activity log, account delete (with confirmation) all work. |
| Sign out / in | Logout clears session; login works; unauthenticated access to app routes redirects to `/login`. |
| Responsive check | Layout adapts at 390 px width (mobile sidebar drawer). |
