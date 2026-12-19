import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock3, RotateCcw, ShieldOff, Trash2 } from 'lucide-react';
import { PageHeader, errorToToast } from '../components/AppShell';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Skeleton } from '../components/ui';
import { FileIcon, FolderGlyph } from '../components/FileIcon';
import { api, errorMessage } from '../lib/api';
import { useToast } from '../lib/toast';
import { formatBytes, formatDateTime, formatRelative, pluralize } from '../lib/format';
import { notifyChanged } from '../lib/sync';
import type { TrashBatch, TrashResponse } from '../lib/types';

export function TrashPage() {
  const toast = useToast();
  const [data, setData] = useState<TrashResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ action: 'restore' | 'purge'; batch: TrashBatch } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.trash();
      setData(res);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your trash.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.action === 'restore') {
        const res = await api.restoreBatch(confirm.batch.batchId);
        toast.success(
          'Restored',
          `Returned ${pluralize(res.restoredFiles, 'file')}${
            res.restoredFolders ? ` and ${pluralize(res.restoredFolders, 'folder')}` : ''
          } to your drive.`
        );
      } else {
        const res = await api.purgeBatch(confirm.batch.batchId);
        toast.success(
          'Deleted forever',
          `Removed ${pluralize(res.deletedFiles, 'file')}${
            res.deletedFolders ? ` and ${pluralize(res.deletedFolders, 'folder')}` : ''
          }.`
        );
      }
      setConfirm(null);
      notifyChanged();
      await load();
    } catch (err) {
      toast.error('Action failed', errorToToast(err, 'Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const totalItems = (data?.totalFiles ?? 0) + (data?.totalFolders ?? 0);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Trash"
        description={
          data
            ? `Deleted items stay here for ${data.retentionDays} days, then they are removed permanently.`
            : 'Deleted items are kept temporarily before being removed permanently.'
        }
      />

      {error ? (
        <Card className="p-6">
          <EmptyState
            icon={<ShieldOff className="h-5 w-5" aria-hidden />}
            title="Could not load trash"
            description={error}
            action={<Button onClick={() => void load()}>Try again</Button>}
          />
        </Card>
      ) : !data ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Card key={i} className="space-y-3 p-5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-64" />
              <Skeleton className="h-10 w-full" />
            </Card>
          ))}
        </div>
      ) : data.batches.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Trash2 className="h-5 w-5" aria-hidden />}
            title="Trash is empty"
            description="When you delete files or folders they land here first, so you can restore them if you change your mind."
            action={
              <Link to="/app/files">
                <Button variant="outline">Back to My Files</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
            <Badge tone="neutral">{pluralize(data.totalFiles, 'file')}</Badge>
            <Badge tone="neutral">{pluralize(data.totalFolders, 'folder')}</Badge>
            <span className="inline-flex items-center gap-1.5">
              <Clock3 className="h-3.5 w-3.5" aria-hidden />
              Items older than {data.retentionDays} days are purged automatically.
            </span>
          </div>
          <ul className="space-y-4">
            {data.batches.map((batch) => (
              <li key={batch.batchId}>
                <Card className="overflow-hidden">
                  <div className="flex flex-col gap-3 border-b border-line bg-canvas/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-[13.5px] font-semibold text-ink">
                        Deleted {formatRelative(batch.deletedAt)}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {formatDateTime(batch.deletedAt)} · {pluralize(batch.fileCount, 'file')}
                        {batch.folderCount ? `, ${pluralize(batch.folderCount, 'folder')}` : ''} ·{' '}
                        {formatBytes(batch.totalBytes)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />}
                        onClick={() => setConfirm({ action: 'restore', batch })}
                      >
                        Restore all
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger hover:bg-danger/10 hover:text-danger"
                        icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />}
                        onClick={() => setConfirm({ action: 'purge', batch })}
                      >
                        Delete forever
                      </Button>
                    </div>
                  </div>
                  <ul className="divide-y divide-line">
                    {batch.items.map((item) =>
                      item.type === 'file' && item.file ? (
                        <li key={`f-${item.file.id}`} className="flex items-center gap-3.5 px-5 py-3">
                          <FileIcon kind={item.file.kind} extension={item.file.extension} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-medium text-ink">{item.file.name}</p>
                            <p className="text-[12px] text-muted">
                              {formatBytes(item.file.sizeBytes)} · {item.file.extension.toUpperCase() || 'FILE'}
                            </p>
                          </div>
                        </li>
                      ) : item.folder ? (
                        <li key={`d-${item.folder.id}`} className="flex items-center gap-3.5 px-5 py-3">
                          <FolderGlyph size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-medium text-ink">{item.folder.name}</p>
                            <p className="text-[12px] text-muted">
                              Folder{item.fileCount ? ` · ${pluralize(item.fileCount, 'file')}` : ''}
                            </p>
                          </div>
                        </li>
                      ) : null
                    )}
                  </ul>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={
          confirm?.action === 'restore'
            ? 'Restore these items?'
            : 'Delete these items forever?'
        }
        description={
          confirm?.action === 'restore'
            ? 'Files and folders return to their previous location. Anything whose parent folder no longer exists is restored to the top level.'
            : 'This cannot be undone. File contents, links and versions are permanently erased from storage.'
        }
        confirmLabel={confirm?.action === 'restore' ? 'Restore' : 'Delete forever'}
        danger={confirm?.action === 'purge'}
        loading={busy}
        onConfirm={() => void run()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
