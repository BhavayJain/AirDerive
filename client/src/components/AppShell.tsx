import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Clock,
  CloudUpload,
  Database,
  FolderOpen,
  HardDrive,
  History,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  Star,
  Share2,
  Trash2,
  UserRound,
  X
} from 'lucide-react';
import { Logo } from './Logo';
import { UploadPanel } from './UploadPanel';
import { Button, ProgressBar } from './ui';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useUploads } from '../lib/uploads';
import { useToast } from '../lib/toast';
import { formatBytes, initials } from '../lib/format';
import { useLibraryChange } from '../lib/sync';
import type { StorageSummary } from '../lib/types';

const NAV_PRIMARY = [
  { to: '/app/files', label: 'All files', icon: FolderOpen },
  { to: '/app/recent', label: 'Recent', icon: Clock },
  { to: '/app/starred', label: 'Starred', icon: Star },
  { to: '/app/shared', label: 'Shared links', icon: Share2 },
  { to: '/app/trash', label: 'Trash', icon: Trash2 }
];

const NAV_SECONDARY = [
  { to: '/app/storage', label: 'Storage', icon: HardDrive },
  { to: '/app/settings/account', label: 'Account', icon: UserRound },
  { to: '/app/settings/security', label: 'Security', icon: ShieldCheck }
];

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const { enqueue, setTargetFolderId } = useUploads();
  const toast = useToast();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const [storage, setStorage] = useState<StorageSummary | null>(null);

  const loadStorage = useCallback(() => {
    api
      .storage()
      .then((summary) => setStorage(summary))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadStorage();
  }, [loadStorage]);
  useLibraryChange(loadStorage);

  const emailUnverified = user && !user.emailVerifiedAt;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-5 pb-5 pt-5">
        <Link to="/" onClick={onNavigate} aria-label="AirDrive home">
          <Logo />
        </Link>
      </div>

      <div className="px-4">
        <input
          ref={fileInput}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length === 0) return;
            if (window.location.pathname.startsWith('/app/files')) {
              setTargetFolderId(null);
              enqueue(files);
            } else {
              setTargetFolderId(null);
              enqueue(files, null);
              toast.info('Uploading to your drive home');
            }
          }}
        />
        <Button className="w-full justify-center" onClick={() => fileInput.current?.click()}>
          <CloudUpload className="h-4 w-4" aria-hidden />
          Upload files
        </Button>
      </div>

      <nav className="mt-6 flex-1 overflow-y-auto px-3 pb-4" aria-label="Drive navigation">
        <div className="space-y-0.5">
          {NAV_PRIMARY.map((item) => (
            <NavItem key={item.to} {...item} onNavigate={onNavigate} />
          ))}
        </div>
        <p className="mb-2 mt-6 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
          Manage
        </p>
        <div className="space-y-0.5">
          {NAV_SECONDARY.map((item) => (
            <NavItem key={item.to} {...item} onNavigate={onNavigate} />
          ))}
        </div>
      </nav>

      {storage ? (
        <div className="mx-4 rounded-xl border border-line bg-canvas/70 px-3.5 py-3">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-ink">Storage</span>
            <span className="text-muted">
              {formatBytes(storage.usedBytes)} / {formatBytes(storage.quotaBytes)}
            </span>
          </div>
          <ProgressBar value={storage.percentUsed} className="mt-2" />
          <Link
            to="/app/storage"
            onClick={onNavigate}
            className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:text-accent-hover"
          >
            <Database className="h-3 w-3" aria-hidden />
            {storage.percentUsed >= 90 ? 'Storage almost full' : 'View breakdown'}
          </Link>
        </div>
      ) : null}

      {user ? (
        <div className="mt-3 flex items-center gap-3 border-t border-line px-4 py-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-[11.5px] font-semibold uppercase text-white">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-ink">{user.name}</p>
            <p className="truncate text-[11.5px] text-muted">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-ink"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : null}

      {emailUnverified ? (
        <Link
          to="/app/settings/account"
          onClick={onNavigate}
          className="mx-4 mb-4 flex items-center gap-2 rounded-lg border border-accent-ring bg-accent-soft px-3 py-2 text-[12px] font-medium text-accent"
        >
          <History className="h-3.5 w-3.5" aria-hidden /> Verify your email address
        </Link>
      ) : null}
    </div>
  );
}

function NavItem({
  to,
  label,
  icon: Icon,
  onNavigate
}: {
  to: string;
  label: string;
  icon: typeof FolderOpen;
  onNavigate?: () => void;
}) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        `group relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors ${
          isActive
            ? 'bg-surface font-medium text-ink shadow-hairline'
            : 'text-ink-soft hover:bg-surface/70 hover:text-ink'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={`h-[17px] w-[17px] ${isActive ? 'text-accent' : 'text-muted group-hover:text-ink-soft'}`}
            strokeWidth={1.75}
            aria-hidden
          />
          {label}
        </>
      )}
    </NavLink>
  );
}

export function AppShell() {
  const { user } = useAuth();
  const { setTargetFolderId } = useUploads();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const onFilesRoute = location.pathname === '/app/files';

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Global drag & drop
  useEffect(() => {
    const hasFiles = (event: DragEvent | globalThis.DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth.current += 1;
      setDragging(true);
    };
    const onOver = (event: globalThis.DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onLeave = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const onDrop = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      // Defer so the Files page can pick a destination folder first if it wants to.
      window.dispatchEvent(
        new CustomEvent('airdrive:drop-files', { detail: { files } })
      );
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const dropFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      if (!onFilesRoute) setTargetFolderId(null);
      window.dispatchEvent(new CustomEvent('airdrive:enqueue-drop', { detail: { files } }));
    },
    [onFilesRoute, setTargetFolderId]
  );

  return (
    <div ref={rootRef} className="min-h-dvh bg-canvas text-ink">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface/90 px-4 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-soft hover:bg-subtle"
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>
        <Link to="/app" aria-label="AirDrive dashboard">
          <Logo compact />
        </Link>
        <span className="w-9" />
      </header>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[248px] border-r border-line bg-sidebar lg:block">
        <SidebarBody />
      </aside>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-ink/25 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation"
          />
          <div className="absolute inset-y-0 left-0 w-[280px] animate-slide-in border-r border-line bg-sidebar shadow-lifted">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-soft hover:bg-subtle"
              aria-label="Close navigation"
            >
              <X className="h-4.5 w-4.5" aria-hidden />
            </button>
            <SidebarBody onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      ) : null}

      <main className="lg:pl-[248px]">
        <div className="mx-auto w-full max-w-[1200px] px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pt-9">
          <Outlet />
        </div>
      </main>

      {/* Drag overlay */}
      {dragging ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-canvas/80 p-6 backdrop-blur-sm"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
            dragDepth.current = 0;
            setDragging(false);
            const files = Array.from(event.dataTransfer.files ?? []);
            if (files.length > 0) {
              setTargetFolderId(null);
              enqueueDropGlobal(files);
            }
          }}
        >
          <div className="flex w-full max-w-md flex-col items-center rounded-2xl border-2 border-dashed border-accent-ring bg-surface px-8 py-12 text-center shadow-lifted">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <CloudUpload className="h-7 w-7" aria-hidden strokeWidth={1.6} />
            </span>
            <p className="mt-4 text-[17px] font-semibold text-ink">Drop to upload</p>
            <p className="mt-1 text-[13px] text-ink-soft">
              {user ? 'Files are stored privately in your drive.' : 'Sign in to upload.'}
            </p>
          </div>
        </div>
      ) : null}

      <UploadPanel />
    </div>
  );
}

// Dispatched through a helper component below so the overlay can upload into the current folder on the Files page.
let enqueueDropGlobal: (files: File[]) => void = () => {};

function DropBridge() {
  const { enqueue, setTargetFolderId } = useUploads();
  const location = useLocation();
  const onFiles = location.pathname === '/app/files';
  useEffect(() => {
    enqueueDropGlobal = (files: File[]) => {
      if (!onFiles) setTargetFolderId(null);
      window.dispatchEvent(new CustomEvent('airdrive:enqueue-drop', { detail: { files } }));
    };
  }, [enqueue, onFiles, setTargetFolderId]);
  return null;
}

export function AppShellWithBridge() {
  return (
    <>
      <DropBridge />
      <AppShell />
    </>
  );
}

export function SettingsTabs() {
  return (
    <div className="mb-6 flex gap-1.5 border-b border-line">
      {[
        { to: '/app/settings/account', label: 'Account' },
        { to: '/app/settings/security', label: 'Security' }
      ].map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          className={({ isActive }) =>
            `-mb-px border-b-2 px-3 pb-2.5 pt-1 text-[13.5px] font-medium transition-colors ${
              isActive
                ? 'border-accent text-ink'
                : 'border-transparent text-muted hover:text-ink'
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </div>
  );
}

export function SettingsIcon() {
  return <Settings2 className="h-4 w-4" aria-hidden />;
}

export function PageHeader({
  title,
  description,
  actions,
  children
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {children}
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">{title}</h1>
        {description ? <p className="mt-1 text-[13.5px] text-ink-soft">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function errorToToast(error: unknown, fallback: string) {
  return errorMessage(error, fallback);
}

export function useSignOut() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return useCallback(async () => {
    await logout();
    navigate('/login');
  }, [logout, navigate]);
}

export function useUnusedMemo() {
  return useMemo(() => null, []);
}
