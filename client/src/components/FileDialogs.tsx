import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderInput,
  Eye,
  Lock,
  PencilLine,
  Share2,
  ShieldCheck,
  Star,
  StarOff,
  Trash2,
  Link2
} from 'lucide-react';
import { Badge, Button, ConfirmDialog, Field, Input, Modal, Spinner, Switch } from './ui';
import { FileIcon } from './FileIcon';
import { api, errorMessage } from '../lib/api';
import { useToast } from '../lib/toast';
import { formatBytes, formatDateTime, formatUntil } from '../lib/format';
import { notifyChanged } from '../lib/sync';
import type { FileDTO, FolderTreeItem, ShareLink } from '../lib/types';

type Expiry = '1h' | '1d' | '7d' | '30d' | 'never';

const EXPIRY_OPTIONS: Array<{ value: Expiry; label: string }> = [
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'never', label: 'Never expires' }
];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function triggerBrowserDownload(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function shareUrlFor(link: Pick<ShareLink, 'token'>): string {
  return `${window.location.origin}/s/${link.token}`;
}

// ── Preview ─────────────────────────────────────────────────────────────────

function PreviewDialog({
  file,
  onClose,
  onDownload
}: {
  file: FileDTO;
  onClose: () => void;
  onDownload: (file: FileDTO) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(file.previewKind !== 'none');
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    if (file.previewKind === 'none') return;
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .fileUrl(file.id, 'inline')
      .then(async (result) => {
        if (cancelled) return;
        setUrl(result.url);
        if (file.previewKind === 'text') {
          try {
            const response = await fetch(result.url, { credentials: 'omit' });
            if (!response.ok) throw new Error('Could not load preview');
            const raw = await response.text();
            const limit = 200_000;
            if (!cancelled) {
              setText(raw.length > limit ? raw.slice(0, limit) : raw);
              setTruncated(raw.length > limit);
            }
          } catch {
            if (!cancelled) setError('Preview is unavailable for this file. Download it to view the contents.');
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, 'Preview is unavailable right now.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.id, file.previewKind]);

  let body: ReactNode;
  if (file.previewKind === 'none') {
    body = (
      <div className="flex flex-col items-center px-6 py-12 text-center">
        <FileIcon kind={file.kind} extension={file.extension} size="lg" />
        <p className="mt-4 text-sm font-medium text-ink">No inline preview for .{file.extension || 'file'} files</p>
        <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-ink-soft">
          Download the file to open it with an app on your device.
        </p>
      </div>
    );
  } else if (loading) {
    body = (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <Spinner className="h-6 w-6" />
        <p className="text-[13px] text-muted">Preparing secure preview…</p>
      </div>
    );
  } else if (error) {
    body = (
      <div className="flex flex-col items-center px-6 py-12 text-center">
        <p className="text-sm text-ink-soft">{error}</p>
      </div>
    );
  } else if (file.previewKind === 'image' && url) {
    body = (
      <div className="flex items-center justify-center rounded-xl bg-canvas p-3">
        <img src={url} alt={file.name} className="max-h-[62vh] w-auto max-w-full rounded-lg object-contain" />
      </div>
    );
  } else if (file.previewKind === 'pdf' && url) {
    body = <iframe src={url} title={file.name} className="h-[66vh] w-full rounded-lg border border-line bg-canvas" />;
  } else if (file.previewKind === 'video' && url) {
    body = (
      <div className="overflow-hidden rounded-xl bg-black">
        <video src={url} controls className="max-h-[62vh] w-full" preload="metadata" />
      </div>
    );
  } else if (file.previewKind === 'audio' && url) {
    body = (
      <div className="flex flex-col items-center rounded-xl border border-line bg-canvas px-6 py-10">
        <FileIcon kind="audio" extension={file.extension} size="lg" />
        <p className="mt-3 max-w-full truncate text-sm font-medium text-ink">{file.name}</p>
        <audio src={url} controls className="mt-5 w-full max-w-md" preload="metadata" />
      </div>
    );
  } else if (file.previewKind === 'text') {
    body = (
      <div>
        <pre className="scrollbar-slim max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-canvas p-4 font-mono text-[12.5px] leading-relaxed text-ink">
          {text || '(empty file)'}
        </pre>
        {truncated ? (
          <p className="mt-2 text-[12px] text-muted">Showing the first 200 KB. Download the file for the full contents.</p>
        ) : null}
      </div>
    );
  } else {
    body = null;
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={file.name}
      description={`${formatBytes(file.sizeBytes)} · ${file.mimeType || 'Unknown type'} · Updated ${formatDateTime(file.updatedAt)}`}
      footer={
        <>
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9.5 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              <ExternalLink className="h-4 w-4" aria-hidden /> Open in new tab
            </a>
          ) : null}
          <Button variant="outline" icon={<Download className="h-4 w-4" aria-hidden />} onClick={() => onDownload(file)}>
            Download
          </Button>
        </>
      }
    >
      {body}
    </Modal>
  );
}

// ── Share ───────────────────────────────────────────────────────────────────

function ShareRow({
  link,
  onChanged,
  onError
}: {
  link: ShareLink;
  onChanged: (link: ShareLink) => void;
  onError: (message: string) => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = shareUrlFor(link);
  const active = link.state === 'active';

  async function toggleDownload(next: boolean) {
    setBusy(true);
    try {
      const result = await api.updateShare(link.id, { allowDownload: next });
      onChanged(result.link);
      toast.success(next ? 'Downloads enabled' : 'Downloads disabled');
    } catch (error) {
      onError(errorMessage(error, 'Could not update the link.'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      const result = await api.revokeShare(link.id);
      onChanged(result.link);
      toast.success('Link revoked');
    } catch (error) {
      onError(errorMessage(error, 'Could not revoke the link.'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.deleteShare(link.id);
      onChanged({ ...link, state: 'revoked', revokedAt: link.revokedAt ?? new Date().toISOString() });
      toast.success('Link removed');
    } catch (error) {
      onError(errorMessage(error, 'Could not remove the link.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-line bg-canvas/50 p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={active ? 'accent' : link.state === 'expired' ? 'warn' : 'danger'}>
          {link.state === 'active' ? 'Active' : link.state === 'expired' ? 'Expired' : 'Revoked'}
        </Badge>
        {link.hasPassword ? (
          <Badge tone="neutral">
            <Lock className="h-3 w-3" aria-hidden /> Password
          </Badge>
        ) : null}
        <span className="text-[12px] text-muted">
          {link.expiresAt ? `Expires ${formatUntil(link.expiresAt)}` : 'No expiry'}
        </span>
      </div>

      <div className="mt-2.5 flex items-center gap-1.5">
        <input
          readOnly
          value={url}
          aria-label="Share link"
          onFocus={(event) => event.currentTarget.select()}
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-[12px] text-ink-soft focus:border-accent focus:outline-none"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            const ok = await copyText(url);
            if (ok) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            } else {
              toast.error('Could not access the clipboard.');
            }
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3.5 w-3.5" aria-hidden /> {link.viewCount} {link.viewCount === 1 ? 'view' : 'views'}
          </span>
          <span className="inline-flex items-center gap-1">
            <Download className="h-3.5 w-3.5" aria-hidden /> {link.downloadCount}
          </span>
          {link.lastAccessedAt ? <span>Last opened {formatUntil(link.lastAccessedAt) === 'Expired' ? formatDateTime(link.lastAccessedAt) : formatDateTime(link.lastAccessedAt)}</span> : null}
        </div>
        <div className="flex items-center gap-3">
          {active ? (
            <label className="flex items-center gap-2 text-[12px] font-medium text-ink-soft">
              Allow download
              <Switch checked={link.allowDownload} onChange={toggleDownload} label="Allow download" disabled={busy} />
            </label>
          ) : null}
          {active ? (
            <Button variant="outline" size="sm" onClick={revoke} disabled={busy}>
              Revoke
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={remove} disabled={busy}>
              Remove
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function ShareDialog({ file, onClose, onChanged }: { file: FileDTO; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [expiresIn, setExpiresIn] = useState<Expiry>('7d');
  const [password, setPassword] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [newLink, setNewLink] = useState<ShareLink | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .shares()
      .then((result) => {
        if (!cancelled) setLinks(result.links.filter((link) => link.file.id === file.id));
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, 'Could not load existing links.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.id]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setCreating(true);
    try {
      const trimmed = password.trim();
      const result = await api.createShare({
        fileId: file.id,
        expiresIn,
        password: trimmed ? trimmed : null,
        allowDownload
      });
      setLinks((current) => [result.link, ...current]);
      setNewLink(result.link);
      setPassword('');
      onChanged();
      const ok = await copyText(shareUrlFor(result.link));
      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
      toast.success('Share link created');
    } catch (err) {
      setError(errorMessage(err, 'Could not create a share link.'));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Share link"
      description={file.name}
      footer={
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-3 rounded-xl border border-line bg-canvas/60 p-3">
          <FileIcon kind={file.kind} extension={file.extension} />
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-medium text-ink">{file.name}</p>
            <p className="text-[12px] text-muted">{formatBytes(file.sizeBytes)}</p>
          </div>
        </div>

        <form onSubmit={create} className="space-y-4 rounded-xl border border-line p-4">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-accent" aria-hidden />
            <h3 className="text-[13.5px] font-semibold text-ink">Create a new secure link</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Link expires">
              {(id) => (
                <select
                  id={id}
                  value={expiresIn}
                  onChange={(event) => setExpiresIn(event.target.value as Expiry)}
                  className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/12"
                >
                  {EXPIRY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Password (optional)" hint="Visitors must enter it before viewing.">
              {(id) => (
                <Input
                  id={id}
                  type="text"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Leave blank for no password"
                  autoComplete="off"
                />
              )}
            </Field>
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium text-ink">Allow downloads</p>
              <p className="text-[12px] text-muted">When off, the file can only be previewed.</p>
            </div>
            <Switch checked={allowDownload} onChange={setAllowDownload} label="Allow downloads" />
          </div>
          {error ? (
            <p className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[12.5px] text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" loading={creating} icon={<Share2 className="h-4 w-4" aria-hidden />}>
            Create link
          </Button>
          <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
            Links use a random unguessable token. The file stays private in your drive and can be revoked at any time.
          </p>
        </form>

        {newLink ? (
          <div className="rounded-xl border border-accent-ring bg-accent-soft/50 p-3.5">
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-accent">
              <Check className="h-4 w-4" aria-hidden /> Link ready{copied ? ' — copied to clipboard' : ''}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <input
                readOnly
                value={shareUrlFor(newLink)}
                aria-label="New share link"
                onFocus={(event) => event.currentTarget.select()}
                className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-[12px] text-ink focus:border-accent focus:outline-none"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  if (await copyText(shareUrlFor(newLink))) {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  } else {
                    toast.error('Could not access the clipboard.');
                  }
                }}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                Copy
              </Button>
              <a
                href={shareUrlFor(newLink)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-soft hover:bg-subtle"
                aria-label="Open share link"
                title="Open share link"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            </div>
          </div>
        ) : null}

        <div>
          <h3 className="mb-2.5 text-[13.5px] font-semibold text-ink">Links for this file</h3>
          {loading ? (
            <div className="flex items-center justify-center py-6">
              <Spinner />
            </div>
          ) : links.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-muted">
              No share links yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {links.map((link) => (
                <ShareRow
                  key={link.id}
                  link={link}
                  onChanged={(updated) => {
                    setLinks((current) => current.map((item) => (item.id === updated.id ? updated : item)));
                    onChanged();
                  }}
                  onError={(message) => toast.error(message)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ── Rename ──────────────────────────────────────────────────────────────────

function RenameDialog({
  file,
  onClose,
  onRenamed
}: {
  file: FileDTO;
  onClose: () => void;
  onRenamed: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(file.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a file name.');
      return;
    }
    if (trimmed === file.name) {
      onClose();
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.updateFile(file.id, { name: trimmed });
      toast.success('File renamed');
      onRenamed();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not rename the file.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Rename file"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="rename-file-form" loading={busy}>
            Save name
          </Button>
        </>
      }
    >
      <form id="rename-file-form" onSubmit={submit}>
        <Field label="File name" error={error || undefined}>
          {(id) => (
            <Input
              id={id}
              value={name}
              onChange={(event) => setName(event.target.value)}
              invalid={Boolean(error)}
              autoFocus
              maxLength={200}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}

// ── Move ────────────────────────────────────────────────────────────────────

function MoveDialog({
  file,
  onClose,
  onMoved
}: {
  file: FileDTO;
  onClose: () => void;
  onMoved: () => void;
}) {
  const toast = useToast();
  const [folders, setFolders] = useState<FolderTreeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<string>(file.folderId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .folderTree()
      .then((result) => setFolders(result.folders))
      .catch((err) => setError(errorMessage(err, 'Could not load folders.')))
      .finally(() => setLoading(false));
  }, []);

  const tree = useMemo(() => {
    const byParent = new Map<string | null, FolderTreeItem[]>();
    for (const folder of folders) {
      const key = folder.parentId ?? null;
      const list = byParent.get(key) ?? [];
      list.push(folder);
      byParent.set(key, list);
    }
    const ordered: Array<{ id: string; label: string }> = [];
    const walk = (parent: string | null, depth: number) => {
      for (const child of byParent.get(parent) ?? []) {
        ordered.push({ id: child.id, label: `${'— '.repeat(depth)}${child.name}` });
        walk(child.id, depth + 1);
      }
    };
    walk(null, 0);
    return ordered;
  }, [folders]);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await api.updateFile(file.id, { folderId: target || null });
      toast.success('File moved');
      onMoved();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not move the file.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Move file"
      description={file.name}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} onClick={submit} disabled={loading || target === (file.folderId ?? '')}>
            Move here
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      ) : (
        <Field label="Destination folder" error={error || undefined}>
          {(id) => (
            <select
              id={id}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/12"
            >
              <option value="">My drive (top level)</option>
              {tree
                .filter((item) => item.id !== file.id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
            </select>
          )}
        </Field>
      )}
      <p className="mt-3 text-[12px] leading-relaxed text-muted">Moving keeps sharing links working — they always point to the file.</p>
    </Modal>
  );
}

// ── Hook ────────────────────────────────────────────────────────────────────

type DialogState =
  | { type: 'preview'; file: FileDTO }
  | { type: 'share'; file: FileDTO }
  | { type: 'rename'; file: FileDTO }
  | { type: 'move'; file: FileDTO }
  | { type: 'trash'; file: FileDTO }
  | null;

export interface FileActions {
  preview: (file: FileDTO) => void;
  share: (file: FileDTO) => void;
  rename: (file: FileDTO) => void;
  move: (file: FileDTO) => void;
  trash: (file: FileDTO) => void;
  download: (file: FileDTO) => void;
  toggleStar: (file: FileDTO) => void;
}

export function useFileActions(callbacks: {
  onChanged?: () => void;
  onRemoved?: (file: FileDTO) => void;
}): { actions: FileActions; dialogs: ReactNode } {
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [trashing, setTrashing] = useState(false);
  const [starBusy, setStarBusy] = useState<Set<string>>(new Set());
  const { onChanged, onRemoved } = callbacks;

  const close = useCallback(() => setDialog(null), []);

  const download = useCallback(
    async (file: FileDTO) => {
      try {
        const result = await api.downloadUrl(file.id);
        triggerBrowserDownload(result.url);
      } catch (err) {
        toast.error(errorMessage(err, 'Could not start the download.'));
      }
    },
    [toast]
  );

  const preview = useCallback(
    (file: FileDTO) => {
      setDialog({ type: 'preview', file });
      api
        .openFile(file.id)
        .then(() => notifyChanged())
        .catch(() => undefined);
    },
    []
  );

  const toggleStar = useCallback(
    async (file: FileDTO) => {
      setStarBusy((current) => new Set(current).add(file.id));
      try {
        await api.updateFile(file.id, { isStarred: !file.isStarred });
        toast.success(file.isStarred ? 'Removed from starred' : 'Added to starred');
        onChanged?.();
        notifyChanged();
      } catch (err) {
        toast.error(errorMessage(err, 'Could not update the file.'));
      } finally {
        setStarBusy((current) => {
          const next = new Set(current);
          next.delete(file.id);
          return next;
        });
      }
    },
    [onChanged, toast]
  );

  const actions: FileActions = useMemo(
    () => ({
      preview,
      share: (file) => setDialog({ type: 'share', file }),
      rename: (file) => setDialog({ type: 'rename', file }),
      move: (file) => setDialog({ type: 'move', file }),
      trash: (file) => setDialog({ type: 'trash', file }),
      download,
      toggleStar: (file) => {
        if (!starBusy.has(file.id)) void toggleStar(file);
      }
    }),
    [preview, download, toggleStar, starBusy]
  );

  let dialogs: ReactNode = null;
  if (dialog?.type === 'preview') {
    dialogs = <PreviewDialog file={dialog.file} onClose={close} onDownload={download} />;
  } else if (dialog?.type === 'share') {
    dialogs = (
      <ShareDialog
        file={dialog.file}
        onClose={close}
        onChanged={() => {
          onChanged?.();
          notifyChanged();
        }}
      />
    );
  } else if (dialog?.type === 'rename') {
    dialogs = <RenameDialog file={dialog.file} onClose={close} onRenamed={() => onChanged?.()} />;
  } else if (dialog?.type === 'move') {
    dialogs = <MoveDialog file={dialog.file} onClose={close} onMoved={() => onChanged?.()} />;
  } else if (dialog?.type === 'trash') {
    const file = dialog.file;
    dialogs = (
      <ConfirmDialog
        open
        title="Move to trash?"
        description={`“${file.name}” will be moved to trash. You can restore it for ${30} days before it is permanently deleted.`}
        confirmLabel="Move to trash"
        danger
        loading={trashing}
        onCancel={close}
        onConfirm={async () => {
          setTrashing(true);
          try {
            await api.trashFile(file.id);
            toast.success('Moved to trash');
            onRemoved?.(file);
            onChanged?.();
            notifyChanged();
            close();
          } catch (err) {
            toast.error(errorMessage(err, 'Could not move the file to trash.'));
          } finally {
            setTrashing(false);
          }
        }}
      />
    );
  }

  return { actions, dialogs };
}

export { PencilLine, FolderInput, Star, StarOff, Trash2 };
