import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Eye,
  FolderInput,
  Link2,
  MoreHorizontal,
  PencilLine,
  Share2,
  Star,
  StarOff,
  Trash2
} from 'lucide-react';
import { Badge, IconButton } from './ui';
import { FileIcon, FolderGlyph } from './FileIcon';
import { formatBytes, formatRelative, pluralize } from '../lib/format';
import type { FileActions } from '../components/FileDialogs';
import type { FileDTO, FolderDTO } from '../lib/types';

interface MenuItem {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  danger?: boolean;
}

function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 0, right: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (btnRef.current) {
            const rect = btnRef.current.getBoundingClientRect();
            const menuHeight = items.length * 34 + 16;
            const top =
              rect.bottom + 6 + menuHeight > window.innerHeight
                ? Math.max(8, rect.top - menuHeight - 6)
                : rect.bottom + 6;
            setPos({ top, right: Math.max(8, window.innerWidth - rect.right) });
          }
          setOpen((value) => !value);
        }}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-ink ${
          open ? 'bg-subtle text-ink' : ''
        }`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ top: pos.top, right: pos.right }}
              className="fixed z-[70] w-48 rounded-xl border border-line bg-surface p-1.5 shadow-lifted animate-scale-in"
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors ${
                    item.danger
                      ? 'text-danger hover:bg-danger-soft'
                      : 'text-ink-soft hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
}

export interface FolderActions {
  open: (folder: FolderDTO) => void;
  rename: (folder: FolderDTO) => void;
  move: (folder: FolderDTO) => void;
  trash: (folder: FolderDTO) => void;
}

export function FileTable({
  files,
  actions,
  folders = [],
  folderActions,
  compact = false,
  extraColumn
}: {
  files: FileDTO[];
  actions: FileActions;
  folders?: FolderDTO[];
  folderActions?: FolderActions;
  compact?: boolean;
  extraColumn?: { header: string; render: (file: FileDTO) => ReactNode };
}) {
  const colCount = 4 + (extraColumn ? 1 : 0);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left">
          <thead>
            <tr className="border-b border-line bg-canvas/60 text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
              <th className="px-4 py-2.5 font-medium sm:px-5">Name</th>
              {extraColumn ? <th className="hidden px-3 py-2.5 font-medium md:table-cell">{extraColumn.header}</th> : null}
              <th className="hidden w-[92px] px-3 py-2.5 font-medium sm:table-cell">Size</th>
              <th className="hidden w-[130px] px-3 py-2.5 font-medium md:table-cell">Modified</th>
              <th className="w-[92px] px-4 py-2.5 text-right font-medium sm:px-5">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/80">
            {folders.map((folder) => {
              const fileCount = folder.fileCount ?? 0;
              const folderCount = folder.folderCount ?? 0;
              const summary = [
                pluralize(fileCount, 'file'),
                folderCount > 0 ? pluralize(folderCount, 'folder') : null
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <tr key={`folder-${folder.id}`} className="group transition-colors hover:bg-canvas/50">
                  <td className={`px-4 sm:px-5 ${compact ? 'py-2.5' : 'py-3'}`}>
                    <button
                      type="button"
                      onClick={() => folderActions?.open(folder)}
                      className="flex min-w-0 max-w-full items-center gap-3 text-left"
                    >
                      <FolderGlyph />
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium text-ink group-hover:text-accent">
                          {folder.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                          {summary}
                          <span className="sm:hidden"> · {formatRelative(folder.updatedAt)}</span>
                        </span>
                      </span>
                    </button>
                  </td>
                  {extraColumn ? (
                    <td className="hidden px-3 py-3 text-[12.5px] text-ink-soft md:table-cell">Folder</td>
                  ) : null}
                  <td className="hidden px-3 py-3 text-[12.5px] text-ink-soft sm:table-cell">—</td>
                  <td className="hidden px-3 py-3 text-[12.5px] text-ink-soft md:table-cell">
                    {formatRelative(folder.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-right sm:px-5">
                    {folderActions ? (
                      <div className="flex items-center justify-end">
                        <RowMenu
                          label={`Actions for ${folder.name}`}
                          items={[
                            {
                              label: 'Open',
                              icon: <Eye className="h-3.5 w-3.5" aria-hidden />,
                              onClick: () => folderActions.open(folder)
                            },
                            {
                              label: 'Rename',
                              icon: <PencilLine className="h-3.5 w-3.5" aria-hidden />,
                              onClick: () => folderActions.rename(folder)
                            },
                            {
                              label: 'Move to…',
                              icon: <FolderInput className="h-3.5 w-3.5" aria-hidden />,
                              onClick: () => folderActions.move(folder)
                            },
                            {
                              label: 'Move to trash',
                              icon: <Trash2 className="h-3.5 w-3.5" aria-hidden />,
                              onClick: () => folderActions.trash(folder),
                              danger: true
                            }
                          ]}
                        />
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}

            {files.map((file) => {
              const blocked = file.scanStatus === 'infected' || file.scanStatus === 'rejected';
              return (
                <tr key={file.id} className="group transition-colors hover:bg-canvas/50">
                  <td className={`px-4 sm:px-5 ${compact ? 'py-2.5' : 'py-3'}`}>
                    <div className="flex min-w-0 max-w-full items-center gap-3">
                      <button
                        type="button"
                        onClick={() => actions.preview(file)}
                        className="flex min-w-0 items-center gap-3 text-left"
                        aria-label={`Preview ${file.name}`}
                      >
                        <FileIcon kind={file.kind} extension={file.extension} />
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => actions.preview(file)}
                          className="block max-w-full truncate text-left text-[13.5px] font-medium text-ink transition-colors group-hover:text-accent"
                          title={file.name}
                        >
                          {file.name}
                        </button>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted">
                          <span className="sm:hidden">
                            {formatBytes(file.sizeBytes)} · {formatRelative(file.updatedAt)}
                          </span>
                          {file.isStarred ? (
                            <Star className="h-3 w-3 fill-[#c79a2b] text-[#c79a2b]" aria-label="Starred" />
                          ) : null}
                          {file.shareCount > 0 ? (
                            <span className="hidden items-center gap-1 sm:inline-flex">
                              <Link2 className="h-3 w-3" aria-hidden /> {file.shareCount}
                            </span>
                          ) : null}
                          {blocked ? <Badge tone="danger">Blocked by scan</Badge> : null}
                          {file.deletedAt ? <Badge tone="warn">In trash</Badge> : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  {extraColumn ? (
                    <td className="hidden px-3 py-3 text-[12.5px] text-ink-soft md:table-cell">
                      {extraColumn.render(file)}
                    </td>
                  ) : null}
                  <td className="hidden whitespace-nowrap px-3 py-3 text-[12.5px] text-ink-soft sm:table-cell">
                    {formatBytes(file.sizeBytes)}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-3 text-[12.5px] text-ink-soft md:table-cell">
                    {formatRelative(file.updatedAt)}
                  </td>
                  <td className="px-4 py-3 sm:px-5">
                    <div className="flex items-center justify-end gap-0.5">
                      <IconButton
                        label={file.isStarred ? `Unstar ${file.name}` : `Star ${file.name}`}
                        onClick={() => actions.toggleStar(file)}
                        className={file.isStarred ? 'text-[#c79a2b] hover:text-[#a8811f]' : ''}
                      >
                        {file.isStarred ? (
                          <Star className="h-4 w-4 fill-current" aria-hidden />
                        ) : (
                          <StarOff className="h-4 w-4" aria-hidden />
                        )}
                      </IconButton>
                      <RowMenu
                        label={`Actions for ${file.name}`}
                        items={[
                          {
                            label: 'Preview',
                            icon: <Eye className="h-3.5 w-3.5" aria-hidden />,
                            onClick: () => actions.preview(file)
                          },
                          {
                            label: 'Download',
                            icon: <Download className="h-3.5 w-3.5" aria-hidden />,
                            onClick: () => actions.download(file)
                          },
                          {
                            label: 'Share link',
                            icon: <Share2 className="h-3.5 w-3.5" aria-hidden />,
                            onClick: () => actions.share(file)
                          },
                          {
                            label: 'Rename',
                            icon: <PencilLine className="h-3.5 w-3.5" aria-hidden />,
                            onClick: () => actions.rename(file)
                          },
                          {
                            label: 'Move to…',
                            icon: <FolderInput className="h-3.5 w-3.5" aria-hidden />,
                            onClick: () => actions.move(file)
                          },
                          {
                            label: 'Move to trash',
                            icon: <Trash2 className="h-3.5 w-3.5" aria-hidden />,
                            onClick: () => actions.trash(file),
                            danger: true
                          }
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {files.length === 0 && folders.length === 0 ? (
        <tr data-empty={colCount} className="hidden" />
      ) : null}
    </div>
  );
}
