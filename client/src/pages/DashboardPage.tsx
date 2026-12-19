import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  CircleAlert,
  Clock3,
  CloudUpload,
  Files as FilesIcon,
  FolderOpen,
  HardDrive,
  History,
  Share2,
  Star,
  Trash2
} from 'lucide-react';
import { PageHeader } from '../components/AppShell';
import { Button, Card, EmptyState, IconButton, Skeleton, StatSkeletonless } from '../components/ui';
import { StorageDonut, kindColor } from '../components/StorageDonut';
import { FileIcon } from '../components/FileIcon';
import { useFileActions, type FileActions } from '../components/FileDialogs';
import { useAuth } from '../lib/auth';
import { api, errorMessage } from '../lib/api';
import { formatBytes, formatRelative, pluralize } from '../lib/format';
import { notifyChanged, useLibraryChange } from '../lib/sync';
import { useToast } from '../lib/toast';
import { useUploads } from '../lib/uploads';
import type { DashboardResponse, FileDTO } from '../lib/types';

function greetingFor(name: string | undefined): string {
  const hour = new Date().getHours();
  const salutation = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${salutation}, ${first}` : salutation;
}

function StatCard({
  icon,
  tint,
  value,
  label,
  hint,
  children
}: {
  icon: ReactNode;
  tint: string;
  value: string;
  label: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <span className={`flex h-9 w-9 items-center justify-center rounded-lg border ${tint}`}>{icon}</span>
      </div>
      <p className="mt-4 text-[22px] font-semibold leading-none tracking-[-0.02em] text-ink">{value}</p>
      <p className="mt-1.5 text-[12.5px] font-medium text-ink-soft">{label}</p>
      {children}
      {hint ? <p className="mt-1.5 text-[12px] text-muted">{hint}</p> : null}
    </Card>
  );
}

function MiniFileList({
  files,
  timeOf,
  actions,
  empty
}: {
  files: FileDTO[];
  timeOf: (file: FileDTO) => string | null;
  actions: FileActions;
  empty: { icon: ReactNode; title: string; description: string };
}) {
  if (files.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-subtle text-ink-soft">
          {empty.icon}
        </span>
        <p className="text-[13.5px] font-medium text-ink">{empty.title}</p>
        <p className="mt-1 max-w-xs text-[12.5px] leading-relaxed text-ink-soft">{empty.description}</p>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-line/80">
      {files.map((file) => {
        const time = timeOf(file);
        return (
          <li key={file.id} className="group flex items-center gap-2 px-3 py-1.5 sm:px-4">
            <button
              type="button"
              onClick={() => actions.preview(file)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-canvas/70"
              aria-label={`Preview ${file.name}`}
            >
              <FileIcon kind={file.kind} extension={file.extension} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-ink group-hover:text-accent">
                  {file.name}
                </span>
                <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                  {formatBytes(file.sizeBytes)}
                  {time ? ` · ${formatRelative(time)}` : ''}
                </span>
              </span>
            </button>
            <IconButton
              label={file.isStarred ? `Unstar ${file.name}` : `Star ${file.name}`}
              onClick={() => actions.toggleStar(file)}
              className={file.isStarred ? 'text-[#c79a2b] hover:text-[#a8811f]' : ''}
            >
              <Star className={`h-4 w-4 ${file.isStarred ? 'fill-current' : ''}`} aria-hidden />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { enqueue, setTargetFolderId, version } = useUploads();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const reqRef = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const id = ++reqRef.current;
    try {
      const result = await api.dashboard();
      if (id !== reqRef.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (id === reqRef.current) setError(errorMessage(err, 'We could not load your dashboard.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  useLibraryChange(load);

  const { actions, dialogs } = useFileActions({ onChanged: () => void load() });

  const onPickFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setTargetFolderId(null);
    enqueue(files, null);
    setUploading(false);
    toast.info(
      `Uploading ${pluralize(files.length, 'file')}`,
      'Progress is shown at the bottom of the screen.'
    );
  };

  const title = greetingFor(user?.name);

  if (error && !data) {
    return (
      <>
        <PageHeader title={title} description="Here's what's happening in your drive today." />
        <Card>
          <EmptyState
            icon={<CircleAlert className="h-5 w-5" aria-hidden />}
            title="We couldn't load your dashboard"
            description={error}
            action={
              <Button variant="secondary" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <PageHeader title={title} description="Here's what's happening in your drive today." />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((key) => (
            <Card key={key} className="p-5">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <Skeleton className="mt-4 h-6 w-24" />
              <Skeleton className="mt-2 h-3.5 w-28" />
            </Card>
          ))}
        </div>
        <div className="mt-5 grid gap-5 lg:grid-cols-5">
          <Card className="p-6 lg:col-span-2">
            <Skeleton className="h-4 w-24" />
            <div className="mt-6 flex justify-center">
              <Skeleton className="h-[152px] w-[152px] rounded-full" />
            </div>
          </Card>
          <Card className="p-6 lg:col-span-3">
            <Skeleton className="h-4 w-32" />
            <div className="mt-5 space-y-4">
              {[0, 1, 2, 3].map((key) => (
                <div key={key} className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 rounded-lg" />
                  <div className="flex-1">
                    <Skeleton className="h-3.5 w-40" />
                    <Skeleton className="mt-1.5 h-3 w-20" />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </>
    );
  }

  const storage = data.storage;
  const topCategories = storage.categories.filter((bucket) => bucket.bytes > 0).slice(0, 5);
  const recentFiles = data.recentFiles.slice(0, 5);
  const recentlyOpened = data.recentlyOpened.slice(0, 4);
  const starredFiles = data.starredFiles.slice(0, 4);

  return (
    <>
      <PageHeader
        title={title}
        description="Here's what's happening in your drive today."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<FolderOpen className="h-4 w-4" aria-hidden />}
              onClick={() => navigate('/app/files')}
            >
              Open My Files
            </Button>
            <Button
              icon={<CloudUpload className="h-4 w-4" aria-hidden />}
              loading={uploading}
              onClick={() => fileInput.current?.click()}
            >
              Upload files
            </Button>
          </>
        }
      />
      <input ref={fileInput} type="file" multiple className="hidden" onChange={onPickFiles} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<HardDrive className="h-4.5 w-4.5" aria-hidden />}
          tint="bg-accent-soft text-accent border-accent-ring/60"
          value={formatBytes(storage.usedBytes)}
          label={`of ${formatBytes(storage.quotaBytes)} used`}
          hint={`${formatBytes(storage.availableBytes)} available`}
        />
        <StatCard
          icon={<FilesIcon className="h-4.5 w-4.5" aria-hidden />}
          tint="bg-[#eaf0f7] text-[#3f6b9a] border-[#d6e2ef]"
          value={String(storage.fileCount)}
          label={storage.fileCount === 1 ? 'File stored' : 'Files stored'}
          hint={pluralize(storage.folderCount, 'folder')}
        />
        <StatCard
          icon={<Share2 className="h-4.5 w-4.5" aria-hidden />}
          tint="bg-[#fbf3e4] text-[#8a5a12] border-[#f0dfc0]"
          value={String(storage.activeShareCount)}
          label={storage.activeShareCount === 1 ? 'Active share link' : 'Active share links'}
          hint={
            storage.activeShareCount > 0
              ? 'Links expire or can be revoked anytime'
              : 'Share a file to create a secure link'
          }
        />
        <StatCard
          icon={<Trash2 className="h-4.5 w-4.5" aria-hidden />}
          tint="bg-subtle text-ink-soft border-line"
          value={String(storage.trashCount)}
          label={storage.trashCount === 1 ? 'File in trash' : 'Files in trash'}
          hint={storage.trashBytes > 0 ? `${formatBytes(storage.trashBytes)} restorable` : 'Nothing waiting to be restored'}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <Card className="flex flex-col p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[14px] font-semibold text-ink">Storage</h2>
            <Link
              to="/app/storage"
              className="inline-flex items-center gap-1 rounded text-[12.5px] font-medium text-accent transition-colors hover:text-accent-hover"
            >
              Details
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
          <div className="mt-5 flex flex-1 flex-col items-center gap-6 sm:flex-row sm:items-center">
            <StorageDonut
              categories={storage.categories}
              percent={storage.percentUsed}
              totalBytes={storage.usedBytes}
            />
            <div className="w-full min-w-0 flex-1">
              <p className="text-[13px] text-ink-soft">
                <span className="text-[16px] font-semibold text-ink">{formatBytes(storage.usedBytes)}</span>{' '}
                of {formatBytes(storage.quotaBytes)} used
              </p>
              <p className="mt-0.5 text-[12px] text-muted">{formatBytes(storage.availableBytes)} available</p>
              {topCategories.length > 0 ? (
                <ul className="mt-4 space-y-2">
                  {topCategories.map((bucket) => (
                    <li key={bucket.kind} className="flex items-center gap-2 text-[12.5px]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: kindColor(bucket.kind) }}
                        aria-hidden
                      />
                      <span className="truncate text-ink-soft">{bucket.label}</span>
                      <span className="ml-auto shrink-0 font-medium tabular-nums text-ink">
                        {formatBytes(bucket.bytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
                  Upload files to see how your storage is used by file type.
                </p>
              )}
            </div>
          </div>
        </Card>

        <Card className="flex flex-col lg:col-span-3">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <Clock3 className="h-4 w-4 text-muted" aria-hidden />
              Recent files
            </h2>
            <Link
              to="/app/recent"
              className="inline-flex items-center gap-1 rounded text-[12.5px] font-medium text-accent transition-colors hover:text-accent-hover"
            >
              View all
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
          <div className="flex flex-1 flex-col justify-center py-1.5">
            <MiniFileList
              files={recentFiles}
              timeOf={(file) => file.updatedAt}
              actions={actions}
              empty={{
                icon: <Clock3 className="h-4.5 w-4.5" aria-hidden />,
                title: 'No files yet',
                description: 'Upload your first file and it will appear here right away.'
              }}
            />
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card className="flex flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <History className="h-4 w-4 text-muted" aria-hidden />
              Recently opened
            </h2>
            <Link
              to="/app/recent"
              className="inline-flex items-center gap-1 rounded text-[12.5px] font-medium text-accent transition-colors hover:text-accent-hover"
            >
              View all
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
          <div className="flex flex-1 flex-col justify-center py-1.5">
            <MiniFileList
              files={recentlyOpened}
              timeOf={(file) => file.openedAt ?? file.updatedAt}
              actions={actions}
              empty={{
                icon: <History className="h-4.5 w-4.5" aria-hidden />,
                title: 'Nothing opened yet',
                description: 'Preview a document and it will show up here for quick access.'
              }}
            />
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <Star className="h-4 w-4 text-muted" aria-hidden />
              Starred
            </h2>
            <Link
              to="/app/starred"
              className="inline-flex items-center gap-1 rounded text-[12.5px] font-medium text-accent transition-colors hover:text-accent-hover"
            >
              View all
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
          <div className="flex flex-1 flex-col justify-center py-1.5">
            <MiniFileList
              files={starredFiles}
              timeOf={(file) => file.updatedAt}
              actions={actions}
              empty={{
                icon: <Star className="h-4.5 w-4.5" aria-hidden />,
                title: 'No starred files',
                description: 'Star the files you use most and they will stay close at hand.'
              }}
            />
          </div>
        </Card>
      </div>
      {dialogs}
    </>
  );
}
