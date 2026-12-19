import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  CloudUpload,
  Database,
  FileText,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import { PageHeader } from '../components/AppShell';
import { Badge, Button, Card, EmptyState, ProgressBar, Skeleton } from '../components/ui';
import { FileIcon } from '../components/FileIcon';
import { StorageDonut, kindColor } from '../components/StorageDonut';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLibraryChange } from '../lib/sync';
import { formatBytes, pluralize } from '../lib/format';
import type { StorageSummary } from '../lib/types';

function UsageStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3.5">
      <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">{label}</p>
      <p className="mt-1 text-[20px] font-semibold tracking-[-0.01em] text-ink">{value}</p>
      {sub ? <p className="mt-0.5 text-[12px] text-muted">{sub}</p> : null}
    </div>
  );
}

export function StoragePage() {
  const { user, config } = useAuth();
  const [summary, setSummary] = useState<StorageSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await api.storage();
      setSummary(res);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load storage usage.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  useLibraryChange(() => {
    setRefreshTick((t) => t + 1);
  });

  const activeCategories = (summary?.categories ?? []).filter((bucket) => bucket.bytes > 0);
  const percent = summary?.percentUsed ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Storage"
        description="See exactly what is using space in your private drive and how much room is left."
        actions={
          <>
            <Button
              variant="outline"
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />}
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              Refresh
            </Button>
            <Link to="/app/files">
              <Button icon={<CloudUpload className="h-3.5 w-3.5" aria-hidden />}>Upload files</Button>
            </Link>
          </>
        }
      />

      {error ? (
        <Card className="p-6">
          <EmptyState
            icon={<Database className="h-5 w-5" aria-hidden />}
            title="Could not load storage"
            description={error}
            action={<Button onClick={() => setRefreshTick((t) => t + 1)}>Try again</Button>}
          />
        </Card>
      ) : !summary ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <Card className="space-y-4 p-6">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-40 w-full rounded-xl" />
            <Skeleton className="h-3 w-48" />
          </Card>
          <Card className="space-y-4 p-6">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </Card>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <Card className="p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-muted">
                    Storage used
                  </p>
                  <p className="mt-1.5 text-[30px] font-semibold tracking-[-0.02em] text-ink">
                    {formatBytes(summary.usedBytes)}
                    <span className="ml-2 text-[15px] font-medium tracking-normal text-muted">
                      of {formatBytes(summary.quotaBytes)}
                    </span>
                  </p>
                </div>
                <Badge tone={percent >= 90 ? 'danger' : percent >= 75 ? 'warn' : 'accent'}>
                  {percent.toFixed(percent < 1 && percent > 0 ? 1 : 0)}% used
                </Badge>
              </div>

              <div className="mt-6 flex flex-col items-center gap-6 sm:flex-row sm:items-center">
                <div className="shrink-0">
                  <StorageDonut
                    categories={summary.categories}
                    percent={percent}
                    totalBytes={summary.usedBytes}
                    size={184}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-2.5">
                  {activeCategories.length === 0 ? (
                    <p className="text-sm text-ink-soft">No files stored yet. Upload something to get started.</p>
                  ) : (
                    activeCategories.map((bucket) => (
                      <div key={bucket.kind} className="flex items-center gap-2.5 text-[12.5px]">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: kindColor(bucket.kind) }}
                          aria-hidden
                        />
                        <span className="w-24 shrink-0 font-medium text-ink">{bucket.label}</span>
                        <div className="min-w-0 flex-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(2, Math.min(100, bucket.percentOfUsed))}%`,
                                backgroundColor: kindColor(bucket.kind)
                              }}
                            />
                          </div>
                        </div>
                        <span className="w-20 shrink-0 text-right tabular-nums text-ink-soft">
                          {formatBytes(bucket.bytes)}
                        </span>
                        <span className="w-10 shrink-0 text-right tabular-nums text-muted">
                          {bucket.count}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="mt-6 border-t border-line pt-4">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-medium text-ink">Quota utilisation</span>
                  <span className="text-muted">
                    {formatBytes(summary.availableBytes)} available
                  </span>
                </div>
                <ProgressBar value={percent} className="mt-2" />
                {percent >= 90 ? (
                  <p className="mt-2.5 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[12.5px] text-danger">
                    Your drive is almost full. Delete files or empty your trash to free up space.
                  </p>
                ) : null}
              </div>
            </Card>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
              <UsageStat
                label="Available"
                value={formatBytes(summary.availableBytes)}
                sub={`${formatBytes(summary.usedBytes)} used`}
              />
              <UsageStat
                label="Files"
                value={String(summary.fileCount)}
                sub={`${pluralize(summary.folderCount, 'folder')} organised`}
              />
              <UsageStat
                label="In trash"
                value={formatBytes(summary.trashBytes)}
                sub={`${pluralize(summary.trashCount, 'item')} restorable`}
              />
              <UsageStat
                label="Active links"
                value={String(summary.activeShareCount)}
                sub="Private sharing links"
              />
              <div className="col-span-2 rounded-xl border border-line bg-canvas/60 px-4 py-3.5">
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden />
                  How your storage is protected
                </p>
                <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
                  <li className="flex gap-2">
                    <Lock className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden />
                    Files are stored privately and never exposed through permanent public URLs.
                  </li>
                  <li className="flex gap-2">
                    <Lock className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden />
                    Downloads use short-lived signed URLs issued only after server-side ownership checks.
                  </li>
                  <li className="flex gap-2">
                    <Lock className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden />
                    Traffic is encrypted in transit with HTTPS. Encryption at rest depends on your configured
                    storage provider ({config?.storageDriver === 's3' ? 'S3-compatible object storage' : 'server disk'}).
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <div>
                  <h2 className="text-[14px] font-semibold text-ink">Largest files</h2>
                  <p className="text-[12.5px] text-muted">The files taking up the most space.</p>
                </div>
                <FileText className="h-4 w-4 text-muted" aria-hidden />
              </div>
              {summary.largestFiles.length === 0 ? (
                <EmptyState
                  icon={<HardDrive className="h-5 w-5" aria-hidden />}
                  title="Nothing stored yet"
                  description="Upload your first file to see how your storage is distributed."
                  action={
                    <Link to="/app/files">
                      <Button variant="outline" size="sm">
                        Go to My Files
                      </Button>
                    </Link>
                  }
                />
              ) : (
                <ul className="divide-y divide-line">
                  {summary.largestFiles.map((file) => (
                    <li key={file.id} className="flex items-center gap-3.5 px-5 py-3">
                      <FileIcon kind={file.kind} extension={file.extension} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium text-ink">{file.name}</p>
                        <p className="text-[12px] text-muted">
                          {formatBytes(file.sizeBytes)} ·{' '}
                          {summary.usedBytes > 0
                            ? `${((file.sizeBytes / summary.usedBytes) * 100).toFixed(1)}% of used space`
                            : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <div className="space-y-5">
              <Card className="p-5">
                <h2 className="text-[14px] font-semibold text-ink">Plan &amp; limits</h2>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  {user ? `Signed in as ${user.email}` : 'Your account limits'}
                </p>
                <dl className="mt-4 space-y-3 text-[13px]">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Storage quota</dt>
                    <dd className="font-medium tabular-nums text-ink">{formatBytes(summary.quotaBytes)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Maximum single file</dt>
                    <dd className="font-medium tabular-nums text-ink">
                      {config ? formatBytes(config.maxUploadBytes) : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Multipart chunk size</dt>
                    <dd className="font-medium tabular-nums text-ink">
                      {config ? formatBytes(config.chunkBytes) : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Trash retention</dt>
                    <dd className="font-medium tabular-nums text-ink">
                      {config ? `${config.trashRetentionDays} days` : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Malware scanning</dt>
                    <dd className="font-medium text-ink">
                      {config?.malwareScanning === 'clamav'
                        ? 'ClamAV'
                        : config?.malwareScanning === 'heuristic'
                          ? 'Heuristic checks'
                          : '—'}
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-[12px] leading-relaxed text-muted">
                  Quotas are enforced on the server for every upload. Contact your administrator to raise the
                  quota for your account.
                </p>
              </Card>

              <Card className="flex items-center justify-between gap-4 p-5">
                <div>
                  <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                    <Trash2 className="h-4 w-4 text-muted" aria-hidden />
                    Reclaim space
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-soft">
                    {summary.trashCount > 0
                      ? `${pluralize(summary.trashCount, 'item')} in trash can be purged to free ${formatBytes(summary.trashBytes)}.`
                      : 'Your trash is empty.'}
                  </p>
                </div>
                <Link to="/app/trash">
                  <Button variant="outline" size="sm" icon={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}>
                    Open trash
                  </Button>
                </Link>
              </Card>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
