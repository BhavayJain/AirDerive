import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  RefreshCw,
  Share2,
  ShieldOff,
  Trash2,
  Download
} from 'lucide-react';
import { PageHeader, errorToToast } from '../components/AppShell';
import { Badge, Button, Card, ConfirmDialog, EmptyState, IconButton, Skeleton } from '../components/ui';
import { FileIcon } from '../components/FileIcon';
import { shareUrlFor } from '../components/FileDialogs';
import { api, errorMessage } from '../lib/api';
import { useToast } from '../lib/toast';
import { formatBytes, formatDateTime, formatRelative, formatUntil, pluralize } from '../lib/format';
import type { ShareLink } from '../lib/types';

const STATE_TONE: Record<ShareLink['state'], 'accent' | 'neutral' | 'danger' | 'warn'> = {
  active: 'accent',
  expired: 'warn',
  revoked: 'danger'
};

const STATE_LABEL: Record<ShareLink['state'], string> = {
  active: 'Active',
  expired: 'Expired',
  revoked: 'Revoked'
};

export function SharedPage() {
  const toast = useToast();
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ShareLink['state']>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ action: 'revoke' | 'delete'; link: ShareLink } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.shares();
      setLinks(res.links);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your shared links.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const base = { all: 0, active: 0, expired: 0, revoked: 0 };
    (links ?? []).forEach((link) => {
      base.all += 1;
      base[link.state] += 1;
    });
    return base;
  }, [links]);

  const visible = useMemo(
    () => (links ?? []).filter((link) => filter === 'all' || link.state === filter),
    [links, filter]
  );

  const copy = async (link: ShareLink) => {
    const url = shareUrlFor(link);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(link.id);
      toast.success('Link copied', 'Anyone with this link can open the shared file.');
      window.setTimeout(() => setCopiedId((id) => (id === link.id ? null : id)), 2000);
    } catch {
      toast.error('Copy failed', 'Select the link and copy it manually.');
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.action === 'revoke') {
        await api.revokeShare(confirm.link.id);
        toast.success('Link revoked', 'Anyone opening the old link will lose access.');
      } else {
        await api.deleteShare(confirm.link.id);
        toast.success('Link deleted', 'The sharing link was permanently removed.');
      }
      setConfirm(null);
      await load();
    } catch (err) {
      toast.error('Action failed', errorToToast(err, 'Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Shared links"
        description="Manage every link you have created. Private files stay protected unless a link grants access."
        actions={
          <>
            <Button variant="outline" icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />} onClick={() => void load()}>
              Refresh
            </Button>
            <Link to="/app/files">
              <Button icon={<Share2 className="h-3.5 w-3.5" aria-hidden />}>Share a file</Button>
            </Link>
          </>
        }
      />

      {links && links.length > 0 ? (
        <div className="mb-5 flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'expired', label: 'Expired' },
              { id: 'revoked', label: 'Revoked' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                filter === tab.id
                  ? 'border-ink bg-ink text-white'
                  : 'border-line bg-surface text-ink-soft hover:bg-subtle'
              }`}
            >
              {tab.label}
              <span className={`ml-1.5 ${filter === tab.id ? 'text-white/60' : 'text-muted'}`}>
                {counts[tab.id]}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <Card className="p-6">
          <EmptyState
            icon={<ShieldOff className="h-5 w-5" aria-hidden />}
            title="Could not load shared links"
            description={error}
            action={<Button onClick={() => void load()}>Try again</Button>}
          />
        </Card>
      ) : !links ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="flex items-center gap-4 p-4">
              <Skeleton className="h-10 w-10 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-72" />
              </div>
              <Skeleton className="h-8 w-20 rounded-lg" />
            </Card>
          ))}
        </div>
      ) : links.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Link2 className="h-5 w-5" aria-hidden />}
            title="No shared links yet"
            description="Open any file and choose Share to create a private link with an optional password and expiry date."
            action={
              <Link to="/app/files">
                <Button variant="outline">Go to My Files</Button>
              </Link>
            }
          />
        </Card>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Link2 className="h-5 w-5" aria-hidden />}
            title="Nothing matches this filter"
            description="Choose another filter to see your sharing links."
          />
        </Card>
      ) : (
        <ul className="space-y-3">
          {visible.map((link) => {
            const url = shareUrlFor(link);
            const active = link.state === 'active';
            return (
              <li key={link.id}>
                <Card className="p-4 transition-shadow hover:shadow-lifted sm:p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <FileIcon kind={link.file.kind} extension={link.file.extension} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-[14.5px] font-semibold text-ink">{link.file.name}</p>
                          <Badge tone={STATE_TONE[link.state]}>{STATE_LABEL[link.state]}</Badge>
                          {link.hasPassword ? (
                            <Badge tone="neutral">
                              <Lock className="mr-1 h-3 w-3" aria-hidden />
                              Password
                            </Badge>
                          ) : null}
                          {!link.allowDownload ? <Badge tone="neutral">View only</Badge> : null}
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted">
                          <span>{formatBytes(link.file.sizeBytes)}</span>
                          <span aria-hidden>·</span>
                          <span>Created {formatRelative(link.createdAt)}</span>
                          {link.expiresAt ? (
                            <>
                              <span aria-hidden>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" aria-hidden />
                                {active ? `Expires ${formatDateTime(link.expiresAt)}` : formatUntil(link.expiresAt)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden>·</span>
                              <span>No expiry</span>
                            </>
                          )}
                        </p>
                        <div className="mt-3 flex items-center gap-2">
                          <code
                            className={`min-w-0 flex-1 truncate rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-[11.5px] ${
                              active ? 'text-ink-soft' : 'text-muted line-through'
                            }`}
                          >
                            {url}
                          </code>
                          <IconButton label="Copy link" onClick={() => void copy(link)} disabled={!active}>
                            {copiedId === link.id ? (
                              <Check className="h-4 w-4 text-accent" aria-hidden />
                            ) : (
                              <Copy className="h-4 w-4" aria-hidden />
                            )}
                          </IconButton>
                          <a
                            href={active ? url : undefined}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Open link in a new tab"
                            aria-disabled={!active}
                            tabIndex={active ? 0 : -1}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                              active ? 'text-ink-soft hover:bg-subtle hover:text-ink' : 'pointer-events-none text-muted/50'
                            }`}
                          >
                            <ExternalLink className="h-4 w-4" aria-hidden />
                          </a>
                        </div>
                        <p className="mt-2 text-[11.5px] text-muted">
                          {pluralize(link.viewCount, 'view')} · {pluralize(link.downloadCount, 'download')}
                          {link.lastAccessedAt ? ` · Last opened ${formatRelative(link.lastAccessedAt)}` : ''}
                          {link.revokedAt ? ` · Revoked ${formatDateTime(link.revokedAt)}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-stretch sm:pl-2">
                      {active ? (
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<ShieldOff className="h-3.5 w-3.5" aria-hidden />}
                          onClick={() => setConfirm({ action: 'revoke', link })}
                        >
                          Revoke
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger hover:bg-danger/10 hover:text-danger"
                        icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />}
                        onClick={() => setConfirm({ action: 'delete', link })}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                  {active && link.allowDownload ? (
                    <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-3 text-[12px] text-muted">
                      <Download className="h-3 w-3" aria-hidden />
                      Visitors with access can download this file.
                    </p>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.action === 'revoke' ? 'Revoke this sharing link?' : 'Delete this sharing link?'}
        description={
          confirm?.action === 'revoke'
            ? 'The link stops working immediately. The file itself stays in your drive and you can create a new link later.'
            : 'The link is permanently removed along with its password and access history. The file itself is not affected.'
        }
        confirmLabel={confirm?.action === 'revoke' ? 'Revoke link' : 'Delete permanently'}
        danger
        loading={busy}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
