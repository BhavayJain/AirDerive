import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  CloudUpload,
  FolderPlus,
  FolderOpen,
  FolderInput,
  PencilLine,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-react';
import { PageHeader } from '../components/AppShell';
import { FileTable, type FolderActions } from '../components/FileTable';
import { useFileActions } from '../components/FileDialogs';
import { Button, Card, ConfirmDialog, EmptyState, Field, IconButton, Input, Modal, Skeleton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { formatBytes, pluralize } from '../lib/format';
import { notifyChanged, useLibraryChange } from '../lib/sync';
import { useToast } from '../lib/toast';
import { useUploads } from '../lib/uploads';
import type { FileDTO, FileListResponse, FolderDTO, FolderTreeItem } from '../lib/types';

const KIND_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'pdf', label: 'PDF' },
  { value: 'document', label: 'Documents' },
  { value: 'spreadsheet', label: 'Spreadsheets' },
  { value: 'presentation', label: 'Presentations' },
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Videos' },
  { value: 'audio', label: 'Audio' },
  { value: 'archive', label: 'Archives' },
  { value: 'text', label: 'Text' },
  { value: 'other', label: 'Other' }
];

const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'updated', label: 'Last modified' },
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Size' },
  { value: 'opened', label: 'Last opened' }
];

const PAGE_SIZE = 15;

type Mode = 'all' | 'recent' | 'starred';

const MODE_COPY: Record<Mode, { title: string; description: string; emptyTitle: string; emptyBody: string }> = {
  all: {
    title: 'My Files',
    description: 'Every file and folder in your private drive.',
    emptyTitle: 'This folder is empty',
    emptyBody: 'Drag files here or use the upload button to add your first document.'
  },
  recent: {
    title: 'Recent',
    description: 'Files you uploaded or changed most recently.',
    emptyTitle: 'No recent files',
    emptyBody: 'Files you upload or edit will appear here so you can pick up where you left off.'
  },
  starred: {
    title: 'Starred',
    description: 'The files you marked as important — one click away.',
    emptyTitle: 'No starred files yet',
    emptyBody: 'Open the menu on any file and choose Star to keep it here.'
  }
};

function FolderNameDialog({
  mode,
  folder,
  title,
  parentId,
  onClose,
  onDone
}: {
  mode: 'rename' | 'move';
  folder: FolderDTO;
  title: string;
  parentId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(folder.name);
  const [targetParent, setTargetParent] = useState<string | null>(parentId);
  const [tree, setTree] = useState<FolderTreeItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mode !== 'move') return;
    let cancelled = false;
    api
      .folderTree()
      .then((result) => {
        if (!cancelled) setTree(result.folders);
      })
      .catch((err) => {
        if (!cancelled) {
          setTree([]);
          setError(errorMessage(err, 'Could not load your folders.'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (mode === 'rename') {
        const trimmed = name.trim();
        if (!trimmed) {
          setError('Enter a folder name.');
          return;
        }
        await api.updateFolder(folder.id, { name: trimmed });
        toast.success('Folder renamed');
      } else {
        if (targetParent === folder.id) {
          setError('A folder cannot be moved into itself.');
          return;
        }
        const body: { parentId: string | null } = { parentId: targetParent };
        if (targetParent === parentId) {
          onClose();
          return;
        }
        await api.updateFolder(folder.id, body);
        toast.success('Folder moved');
      }
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not update the folder.'));
    } finally {
      setSaving(false);
    }
  };

  const options = (tree ?? []).filter((item) => item.id !== folder.id);

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="folder-dialog-form" loading={saving}>
            {mode === 'rename' ? 'Save name' : 'Move folder'}
          </Button>
        </>
      }
    >
      <form id="folder-dialog-form" onSubmit={submit} className="space-y-4">
        {mode === 'rename' ? (
          <Field label="Folder name" error={error ?? undefined} hint="Use a short, descriptive name.">
            {(id) => (
              <Input
                id={id}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                autoFocus
                invalid={Boolean(error)}
              />
            )}
          </Field>
        ) : (
          <Field label="Destination" error={error ?? undefined} hint="Choose where this folder should live.">
            {(id) => (
              <select
                id={id}
                value={targetParent ?? ''}
                onChange={(event) => setTargetParent(event.target.value || null)}
                className="h-9.5 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/12"
              >
                <option value="">My Drive (top level)</option>
                {options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      </form>
    </Modal>
  );
}

export function FilesPage({ mode }: { mode: Mode }) {
  const { folderId: folderParam } = useParams<{ folderId: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { enqueue, setTargetFolderId, version } = useUploads();
  const folderId = mode === 'all' ? folderParam ?? null : null;

  const [data, setData] = useState<FileListResponse | null>(null);
  const [folders, setFolders] = useState<FolderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('updated');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderError, setNewFolderError] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderDialog, setFolderDialog] = useState<{ mode: 'rename' | 'move'; folder: FolderDTO } | null>(null);
  const [folderToTrash, setFolderToTrash] = useState<FolderDTO | null>(null);
  const [trashingFolder, setTrashingFolder] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const reqRef = useRef(0);

  const copy = MODE_COPY[mode];

  // Debounce the search field so we don't fire a request per keystroke.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, 260);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
    setSearchInput('');
    setQuery('');
    setKind('');
  }, [mode, folderId]);

  useEffect(() => {
    setTargetFolderId(mode === 'all' ? folderId : null);
  }, [mode, folderId, setTargetFolderId]);

  const load = useCallback(async () => {
    const id = ++reqRef.current;
    setLoading(true);
    try {
      const result = await api.files({
        view: mode,
        folderId: folderId ?? undefined,
        kind: kind || undefined,
        q: query || undefined,
        sort,
        order,
        page,
        pageSize: PAGE_SIZE
      });
      if (id !== reqRef.current) return;
      setData(result);
      setError(null);
      if (mode === 'all') {
        const listing = await api.listFolders(folderId);
        if (id === reqRef.current) setFolders(listing.folders);
      } else {
        setFolders([]);
      }
      setLoading(false);
    } catch (err) {
      if (id !== reqRef.current) return;
      setError(errorMessage(err, 'We could not load your files.'));
      setLoading(false);
    }
  }, [mode, folderId, kind, query, sort, order, page]);

  useEffect(() => {
    void load();
  }, [load, version]);

  useLibraryChange(load);

  // Global drop bridge: upload into the folder currently in view.
  useEffect(() => {
    const handler = (event: Event) => {
      const files = (event as CustomEvent<{ files?: File[] }>).detail?.files ?? [];
      if (files.length === 0) return;
      enqueue(files, mode === 'all' ? folderId : null);
      toast.info(`Uploading ${pluralize(files.length, 'file')}`, 'Progress is shown at the bottom of the screen.');
    };
    window.addEventListener('airdrive:enqueue-drop', handler);
    return () => window.removeEventListener('airdrive:enqueue-drop', handler);
  }, [enqueue, folderId, mode, toast]);

  const { actions, dialogs } = useFileActions({ onChanged: () => void load() });

  const folderActions: FolderActions = useMemo(
    () => ({
      open: (folder) => navigate(`/app/files/folder/${folder.id}`),
      rename: (folder) => setFolderDialog({ mode: 'rename', folder }),
      move: (folder) => setFolderDialog({ mode: 'move', folder }),
      trash: (folder) => setFolderToTrash(folder)
    }),
    [navigate]
  );

  const onPickFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setUploading(true);
    enqueue(files, mode === 'all' ? folderId : null);
    setUploading(false);
    toast.info(`Uploading ${pluralize(files.length, 'file')}`, 'Progress is shown at the bottom of the screen.');
    void load();
  };

  const createFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) {
      setNewFolderError('Enter a folder name.');
      return;
    }
    setCreatingFolder(true);
    setNewFolderError(null);
    try {
      await api.createFolder({ name, parentId: mode === 'all' ? folderId : null });
      toast.success('Folder created', `“${name}” is ready.`);
      setNewFolderOpen(false);
      setNewFolderName('');
      notifyChanged();
      void load();
    } catch (err) {
      setNewFolderError(errorMessage(err, 'Could not create the folder.'));
    } finally {
      setCreatingFolder(false);
    }
  };

  const confirmTrashFolder = async () => {
    if (!folderToTrash) return;
    setTrashingFolder(true);
    try {
      await api.trashFolder(folderToTrash.id);
      toast.success('Folder moved to trash', `“${folderToTrash.name}” can be restored from Trash.`);
      setFolderToTrash(null);
      notifyChanged();
      void load();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not move the folder to trash.'));
    } finally {
      setTrashingFolder(false);
    }
  };

  const items = data?.items ?? [];
  const breadcrumbs = data?.breadcrumbs ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const showFolders = mode === 'all' && folders.length > 0;
  const isEmpty = !loading && !error && items.length === 0 && !showFolders;
  const filtered = Boolean(query) || Boolean(kind);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <>
            {mode === 'all' ? (
              <Button
                variant="secondary"
                icon={<FolderPlus className="h-4 w-4" aria-hidden />}
                onClick={() => {
                  setNewFolderName('');
                  setNewFolderError(null);
                  setNewFolderOpen(true);
                }}
              >
                New folder
              </Button>
            ) : null}
            <Button
              icon={<CloudUpload className="h-4 w-4" aria-hidden />}
              loading={uploading}
              onClick={() => fileInput.current?.click()}
            >
              Upload files
            </Button>
          </>
        }
      >
        {mode === 'all' ? (
          <nav aria-label="Breadcrumbs" className="mb-1.5 flex flex-wrap items-center gap-1 text-[12.5px] text-muted">
            <Link to="/app/files" className="rounded transition-colors hover:text-ink">
              My Files
            </Link>
            {breadcrumbs.map((crumb, index) => (
              <span key={crumb.id} className="flex items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                {index === breadcrumbs.length - 1 ? (
                  <span className="font-medium text-ink-soft">{crumb.name}</span>
                ) : (
                  <Link
                    to={`/app/files/folder/${crumb.id}`}
                    className="rounded transition-colors hover:text-ink"
                  >
                    {crumb.name}
                  </Link>
                )}
              </span>
            ))}
          </nav>
        ) : null}
      </PageHeader>

      <input ref={fileInput} type="file" multiple className="hidden" onChange={onPickFiles} />

      <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={mode === 'all' ? 'Search all files by name…' : 'Search by filename…'}
            className="pl-9 pr-9"
            aria-label="Search files by name"
          />
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors hover:bg-subtle hover:text-ink"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setPage(1);
            }}
            className="h-9.5 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/12 sm:flex-none"
            aria-label="Filter by file type"
          >
            {KIND_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              setPage(1);
            }}
            className="h-9.5 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/12 sm:flex-none"
            aria-label="Sort files"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <IconButton
            label={order === 'desc' ? 'Sort ascending' : 'Sort descending'}
            onClick={() => {
              setOrder((current) => (current === 'desc' ? 'asc' : 'desc'));
              setPage(1);
            }}
            className="border border-line-strong bg-surface"
          >
            <ArrowDownUp className={`h-3.5 w-3.5 transition-transform ${order === 'asc' ? 'rotate-180' : ''}`} aria-hidden />
          </IconButton>
        </div>
      </div>

      {error ? (
        <Card>
          <EmptyState
            icon={<CircleAlert className="h-5 w-5" aria-hidden />}
            title="We couldn't load your files"
            description={error}
            action={
              <Button variant="secondary" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : loading && !data ? (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div className="border-b border-line bg-canvas/60 px-5 py-3">
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="divide-y divide-line/80">
            {[0, 1, 2, 3, 4, 5].map((key) => (
              <div key={key} className="flex items-center gap-3 px-5 py-3.5">
                <Skeleton className="h-9 w-9 rounded-lg" />
                <div className="flex-1">
                  <Skeleton className="h-3.5 w-48 max-w-[50%]" />
                  <Skeleton className="mt-1.5 h-3 w-24" />
                </div>
                <Skeleton className="hidden h-3 w-14 sm:block" />
              </div>
            ))}
          </div>
        </div>
      ) : isEmpty ? (
        <Card>
          {filtered ? (
            <EmptyState
              icon={<Search className="h-5 w-5" aria-hidden />}
              title="No files match your filters"
              description="Try a different search term or clear the filters to see everything again."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearchInput('');
                    setQuery('');
                    setKind('');
                    setPage(1);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={
                mode === 'starred' ? (
                  <Star className="h-5 w-5" aria-hidden />
                ) : mode === 'recent' ? (
                  <Clock className="h-5 w-5" aria-hidden />
                ) : (
                  <FolderOpen className="h-5 w-5" aria-hidden />
                )
              }
              title={copy.emptyTitle}
              description={copy.emptyBody}
              action={
                <Button
                  icon={<CloudUpload className="h-4 w-4" aria-hidden />}
                  onClick={() => fileInput.current?.click()}
                >
                  Upload files
                </Button>
              }
            />
          )}
        </Card>
      ) : (
        <>
          <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <FileTable
              files={items}
              actions={actions}
              folders={showFolders ? folders : []}
              folderActions={showFolders ? folderActions : undefined}
              compact={mode !== 'all'}
              extraColumn={
                mode === 'recent'
                  ? {
                      header: 'Last opened',
                      render: (file) => (
                        <span className="text-[12.5px] text-ink-soft">
                          {file.openedAt ? new Date(file.openedAt).toLocaleDateString() : '—'}
                        </span>
                      )
                    }
                  : undefined
              }
            />
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-soft">
            <span>
              {total > 0
                ? `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${pluralize(total, 'file')}${data?.totalBytes ? ` · ${formatBytes(data.totalBytes)}` : ''}`
                : 'No files'}
            </span>
            {totalPages > 1 ? (
              <div className="flex items-center gap-1.5">
                <IconButton
                  label="Previous page"
                  disabled={!hasPrev}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="border border-line bg-surface"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </IconButton>
                <span className="px-1 tabular-nums">
                  Page {page} of {totalPages}
                </span>
                <IconButton
                  label="Next page"
                  disabled={!hasNext}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  className="border border-line bg-surface"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </IconButton>
              </div>
            ) : null}
          </div>
        </>
      )}

      <Modal
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        title="New folder"
        description={mode === 'all' && folderId ? 'It will be created inside the folder you are viewing.' : 'It will be created in your drive.'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewFolderOpen(false)} disabled={creatingFolder}>
              Cancel
            </Button>
            <Button type="submit" form="new-folder-form" loading={creatingFolder}>
              Create folder
            </Button>
          </>
        }
      >
        <form id="new-folder-form" onSubmit={createFolder}>
          <Field label="Folder name" error={newFolderError ?? undefined}>
            {(id) => (
              <Input
                id={id}
                value={newFolderName}
                onChange={(event) => setNewFolderName(event.target.value)}
                placeholder="e.g. Client contracts"
                maxLength={120}
                autoFocus
                invalid={Boolean(newFolderError)}
              />
            )}
          </Field>
        </form>
      </Modal>

      {folderDialog ? (
        <FolderNameDialog
          mode={folderDialog.mode}
          folder={folderDialog.folder}
          title={folderDialog.mode === 'rename' ? 'Rename folder' : 'Move folder'}
          parentId={folderId}
          onClose={() => setFolderDialog(null)}
          onDone={() => {
            notifyChanged();
            void load();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(folderToTrash)}
        title="Move folder to trash?"
        description={
          folderToTrash
            ? `“${folderToTrash.name}” and everything inside it will move to trash. You can restore it from Trash before it is permanently deleted.`
            : ''
        }
        confirmLabel="Move to trash"
        danger
        loading={trashingFolder}
        onCancel={() => setFolderToTrash(null)}
        onConfirm={() => void confirmTrashFolder()}
      />

      {dialogs}
    </>
  );
}
