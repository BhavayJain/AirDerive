/**
 * AirDrive API integration tests.
 *
 * Boots the real server (server/index.ts via tsx) against a throwaway SQLite
 * database and local storage directory, then drives the public HTTP API the
 * same way the browser client does.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 44000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;

let server: ChildProcess | undefined;
let tmpDir = '';
let serverLog = '';

async function api(
  pathname: string,
  opts: {
    method?: string;
    cookie?: string;
    body?: unknown;
    rawBody?: string;
    contentType?: string;
  } = {}
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  let body: BodyInit | undefined;
  if (opts.rawBody !== undefined) {
    body = opts.rawBody;
    headers['content-type'] = opts.contentType ?? 'application/octet-stream';
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['content-type'] = 'application/json';
  }
  return fetch(BASE + pathname, { method: opts.method ?? 'GET', headers, body, redirect: 'manual' });
}

function sessionCookie(res: Response): string {
  const list: string[] =
    typeof (res.headers as any).getSetCookie === 'function'
      ? (res.headers as any).getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie') as string]
        : [];
  for (const c of list) {
    const m = /^aird_session=([^;]+)/.exec(c);
    if (m) return `aird_session=${m[1]}`;
  }
  throw new Error('No aird_session cookie in response');
}

async function json(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Expected JSON (status ${res.status}), got: ${text.slice(0, 300)}`);
  }
}

async function register(name: string, email: string, password: string) {
  const res = await api('/api/auth/register', { method: 'POST', body: { name, email, password } });
  const data = await json(res);
  return { res, data, cookie: res.ok ? sessionCookie(res) : '' };
}

test('AirDrive API end-to-end workflow', async (t) => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airdrive-test-'));

  t.before(async () => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    // Force a pristine config: embedded SQLite + local storage + no external providers.
    for (const key of [
      'DATABASE_URL',
      'S3_BUCKET',
      'S3_REGION',
      'S3_ENDPOINT',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
      'RESEND_API_KEY',
      'SMTP_HOST',
      'CLAMAV_HOST'
    ]) {
      delete env[key];
    }
    Object.assign(env, {
      NODE_ENV: 'test',
      PORT: String(PORT),
      APP_URL: BASE,
      APP_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
      DATA_DIR: tmpDir,
      AUTO_MIGRATE: '1',
      TRUST_PROXY: '0'
    });

    server = spawn('tsx', ['server/index.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (d) => {
      serverLog += String(d);
    });
    server.stderr?.on('data', (d) => {
      serverLog += String(d);
    });

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`${BASE}/api/health`);
        if (r.ok) return;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Server did not become healthy.\n${serverLog}`);
  });

  t.after(() => {
    server?.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  let cookieA = '';
  let cookieB = '';
  let fileId = '';
  let folderId = '';
  let shareId = '';
  let shareToken = '';
  let shareAccess = '';
  let batchId = '';
  const fileText = 'Hello AirDrive — integration test payload.\n';

  await t.test('health endpoint responds ok', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    const data = await json(res);
    assert.equal(data.ok, true);
  });

  await t.test('unauthenticated access to protected routes is rejected', async () => {
    const res = await api('/api/files');
    assert.equal(res.status, 401);
  });

  await t.test('registration validates input and creates a session', async () => {
    const bad = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Ada', email: 'not-an-email', password: 'short' }
    });
    assert.equal(bad.status, 400);

    const ada = await register('Ada Lovelace', 'ada@example.com', 'AirDrive#TestPass2026');
    assert.equal(ada.res.status, 201);
    assert.equal(ada.data.user.email, 'ada@example.com');
    cookieA = ada.cookie;

    const dup = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Ada Again', email: 'ada@example.com', password: 'AirDrive#TestPass2026' }
    });
    assert.equal(dup.status, 409);

    const me = await api('/api/auth/me', { cookie: cookieA });
    assert.equal(me.status, 200);
    const meData = await json(me);
    assert.equal(meData.user.email, 'ada@example.com');
  });

  await t.test('folder creation and upload into the folder', async () => {
    const folderRes = await api('/api/folders', {
      method: 'POST',
      cookie: cookieA,
      body: { name: 'Work' }
    });
    assert.equal(folderRes.status, 201);
    folderId = (await json(folderRes)).folder.id;
    assert.ok(folderId);

    const upload = await api(`/api/uploads/single?name=notes.txt&folderId=${folderId}`, {
      method: 'POST',
      cookie: cookieA,
      rawBody: fileText,
      contentType: 'text/plain'
    });
    const uploadData = await json(upload);
    assert.equal(upload.status, 201, JSON.stringify(uploadData));
    fileId = uploadData.file.id;
    assert.equal(uploadData.file.name, 'notes.txt');
    assert.equal(uploadData.file.sizeBytes, Buffer.byteLength(fileText));
    assert.equal(uploadData.file.folderId, folderId);

    const list = await api(`/api/files?folderId=${folderId}`, { cookie: cookieA });
    assert.equal(list.status, 200);
    const listData = await json(list);
    assert.equal(listData.total, 1);
    assert.equal(listData.items[0].id, fileId);
  });

  await t.test('star and search work; moving back to root works', async () => {
    const star = await api(`/api/files/${fileId}`, {
      method: 'PATCH',
      cookie: cookieA,
      body: { isStarred: true }
    });
    assert.equal(star.status, 200);
    assert.equal((await json(star)).file.isStarred, true);

    const starred = await api('/api/files?view=starred', { cookie: cookieA });
    const starredData = await json(starred);
    assert.ok(starredData.items.some((f: any) => f.id === fileId));

    const search = await api('/api/files?view=all&q=notes', { cookie: cookieA });
    const searchData = await json(search);
    assert.ok(searchData.items.some((f: any) => f.id === fileId));

    const missing = await api('/api/files?view=all&q=zzz-no-such-file', { cookie: cookieA });
    assert.equal((await json(missing)).total, 0);

    const moved = await api(`/api/files/${fileId}`, {
      method: 'PATCH',
      cookie: cookieA,
      body: { folderId: null, name: 'renamed-notes.txt' }
    });
    assert.equal(moved.status, 200);
    const movedData = await json(moved);
    assert.equal(movedData.file.folderId, null);
    assert.equal(movedData.file.name, 'renamed-notes.txt');
  });

  await t.test('signed download URL streams the exact bytes and rejects tampering', async () => {
    const urlRes = await api(`/api/files/${fileId}/url?disposition=attachment`, { cookie: cookieA });
    assert.equal(urlRes.status, 200);
    const urlData = await json(urlRes);
    assert.ok(urlData.url);

    const content = await fetch(urlData.url);
    assert.equal(content.status, 200);
    assert.equal(await content.text(), fileText);

    // Tamper with the signed token: it must be rejected.
    const tampered = urlData.url.replace(/token=([^&]+)/, (_: string, tok: string) => {
      const decoded = decodeURIComponent(tok);
      const last = decoded.at(-1) === 'a' ? 'b' : 'a';
      return 'token=' + encodeURIComponent(decoded.slice(0, -1) + last);
    });
    const denied = await fetch(tampered);
    assert.ok([401, 403].includes(denied.status), `tampered URL returned ${denied.status}`);
  });

  await t.test('sharing: password protection, expiry, unlock, signed content, revocation', async () => {
    const createRes = await api('/api/shares', {
      method: 'POST',
      cookie: cookieA,
      body: { fileId, password: 'link-secret-1', expiresIn: '1d', allowDownload: true }
    });
    const createData = await json(createRes);
    assert.equal(createRes.status, 201, JSON.stringify(createData));
    shareId = createData.link.id;
    shareToken = createData.link.token;
    assert.ok(createData.link.expiresAt, 'expiry should be set');
    assert.equal(createData.link.hasPassword, true);

    // Public metadata without password: locked.
    const meta = await api(`/api/public/shares/${shareToken}`);
    assert.equal(meta.status, 200);
    const metaData = await json(meta);
    assert.equal(metaData.requiresPassword, true);
    assert.equal(metaData.unlocked, false);
    assert.equal(metaData.file.name, 'renamed-notes.txt');
    assert.equal(metaData.previewUrl, null);

    // Locked content must be refused.
    const locked = await api(`/api/public/shares/${shareToken}/content`);
    assert.equal(locked.status, 401);

    // Wrong password.
    const wrong = await api(`/api/public/shares/${shareToken}/unlock`, {
      method: 'POST',
      body: { password: 'not-the-password' }
    });
    assert.equal(wrong.status, 401);

    // Correct password unlocks.
    const unlock = await api(`/api/public/shares/${shareToken}/unlock`, {
      method: 'POST',
      body: { password: 'link-secret-1' }
    });
    const unlockData = await json(unlock);
    assert.equal(unlock.status, 200, JSON.stringify(unlockData));
    shareAccess = unlockData.accessToken;
    assert.ok(shareAccess);
    assert.equal(unlockData.unlocked, true);

    // Public preview redirects to a signed object URL that serves the file.
    const preview = await api(`/api/public/shares/${shareToken}/content`, {
      cookie: undefined
    });
    assert.equal(preview.status, 401, 'content without access token must stay locked');

    const previewUnlocked = await api(`/api/public/shares/${shareToken}/content?access=${encodeURIComponent(shareAccess)}`);
    assert.equal(previewUnlocked.status, 302);
    const location = previewUnlocked.headers.get('location');
    assert.ok(location, 'preview must redirect to a signed URL');
    const bytesRes = await fetch(new URL(location!, BASE));
    assert.equal(bytesRes.status, 200);
    assert.equal(await bytesRes.text(), fileText);

    // Download flow.
    const downloadUnlocked = await api(`/api/public/shares/${shareToken}/download?access=${encodeURIComponent(shareAccess)}`);
    assert.equal(downloadUnlocked.status, 302);
    const dlLocation = downloadUnlocked.headers.get('location');
    const dlBytes = await fetch(new URL(dlLocation!, BASE));
    assert.equal(await dlBytes.text(), fileText);

    // Revocation blocks the link immediately.
    const revoke = await api(`/api/shares/${shareId}`, { method: 'DELETE', cookie: cookieA });
    assert.equal(revoke.status, 200);
    const afterRevoke = await api(`/api/public/shares/${shareToken}`);
    assert.ok(afterRevoke.status >= 400 && afterRevoke.status < 500, `expected 4xx, got ${afterRevoke.status}`);
  });

  await t.test('second user cannot access the first user files (ownership isolation)', async () => {
    const bob = await register('Bob Builder', 'bob@example.com', 'AirDrive#BobPass2026');
    assert.equal(bob.res.status, 201);
    cookieB = bob.cookie;

    const bobList = await api('/api/files', { cookie: cookieB });
    const bobListData = await json(bobList);
    assert.equal(bobListData.total, 0);

    const readUrl = await api(`/api/files/${fileId}/url`, { cookie: cookieB });
    assert.equal(readUrl.status, 404);

    const rename = await api(`/api/files/${fileId}`, {
      method: 'PATCH',
      cookie: cookieB,
      body: { name: 'stolen.txt' }
    });
    assert.equal(rename.status, 404);

    const trash = await api(`/api/files/${fileId}`, { method: 'DELETE', cookie: cookieB });
    assert.equal(trash.status, 404);

    const share = await api('/api/shares', {
      method: 'POST',
      cookie: cookieB,
      body: { fileId }
    });
    assert.equal(share.status, 404);

    const uploadIntoOtherFolder = await api('/api/uploads/single?name=x.txt', {
      method: 'POST',
      cookie: cookieB,
      rawBody: 'x',
      contentType: 'text/plain'
    });
    assert.equal(uploadIntoOtherFolder.status, 201);
    // Bob's upload into Ada's folder must fail (server checks folder ownership).
    const stealFolder = await api(`/api/uploads/single?name=y.txt&folderId=${folderId}`, {
      method: 'POST',
      cookie: cookieB,
      rawBody: 'y',
      contentType: 'text/plain'
    });
    assert.equal(stealFolder.status, 404);
  });

  await t.test('dashboard and storage stats reflect real usage', async () => {
    const dash = await api('/api/dashboard', { cookie: cookieA });
    assert.equal(dash.status, 200);
    const dashData = await json(dash);
    assert.ok(dashData.storage, 'storage summary missing');
    assert.ok(Array.isArray(dashData.recentFiles));
    assert.ok(dashData.recentFiles.some((f: any) => f.id === fileId));
    assert.ok(Array.isArray(dashData.starredFiles));
    assert.ok(dashData.starredFiles.some((f: any) => f.id === fileId));

    const storage = await api('/api/storage', { cookie: cookieA });
    assert.equal(storage.status, 200);
  });

  await t.test('trash: delete, restore, delete permanently', async () => {
    const del = await api(`/api/files/${fileId}`, { method: 'DELETE', cookie: cookieA });
    assert.equal(del.status, 200);
    batchId = (await json(del)).batchId;
    assert.ok(batchId);

    const afterDelete = await api('/api/files', { cookie: cookieA });
    assert.ok(!(await json(afterDelete)).items.some((f: any) => f.id === fileId));

    const trash = await api('/api/trash', { cookie: cookieA });
    assert.equal(trash.status, 200);
    const trashData = await json(trash);
    assert.ok(trashData.batches.some((b: any) => b.id === batchId || b.batchId === batchId));

    const restore = await api(`/api/trash/${batchId}/restore`, { method: 'POST', cookie: cookieA });
    assert.equal(restore.status, 200);

    const afterRestore = await api('/api/files', { cookie: cookieA });
    assert.ok((await json(afterRestore)).items.some((f: any) => f.id === fileId));

    const del2 = await api(`/api/files/${fileId}`, { method: 'DELETE', cookie: cookieA });
    const batch2 = (await json(del2)).batchId;
    const purge = await api(`/api/trash/${batch2}`, { method: 'DELETE', cookie: cookieA });
    assert.equal(purge.status, 200);

    const confirm = await api(`/api/files/${fileId}`, { cookie: cookieA });
    assert.equal(confirm.status, 404);
  });

  await t.test('account activity and sessions are exposed; settings update works', async () => {
    const sessions = await api('/api/account/sessions', { cookie: cookieA });
    assert.equal(sessions.status, 200);
    const sessionData = await json(sessions);
    assert.ok(sessionData.sessions.some((s: any) => s.current === true));

    const audit = await api('/api/account/audit?limit=50', { cookie: cookieA });
    assert.equal(audit.status, 200);
    const auditData = await json(audit);
    assert.ok(auditData.entries.some((e: any) => e.action === 'file.uploaded'));

    const profile = await api('/api/account/profile', {
      method: 'PATCH',
      cookie: cookieA,
      body: { name: 'Ada Byron' }
    });
    assert.equal(profile.status, 200);
    assert.equal((await json(profile)).name, 'Ada Byron');
  });
});
