import { useEffect, useState } from 'react';
import { ChevronDown, CircleAlert, CloudUpload, RotateCcw, X } from 'lucide-react';
import { Button, ProgressBar } from './ui';
import { formatBytes } from '../lib/format';
import { useUploads, type UploadTask } from '../lib/uploads';

function statusLabel(task: UploadTask): string {
  switch (task.status) {
    case 'queued':
      return 'Waiting';
    case 'uploading':
      return task.multipart && task.partsTotal
        ? `Uploading part ${Math.min((task.partsDone ?? 0) + 1, task.partsTotal)} of ${task.partsTotal}`
        : 'Uploading';
    case 'verifying':
      return 'Verifying';
    case 'paused':
      return 'Paused';
    case 'error':
      return task.error ?? 'Upload failed';
    case 'done':
      return 'Uploaded';
    case 'canceled':
      return 'Canceled';
    default:
      return '';
  }
}

export function UploadPanel() {
  const { tasks, retry, cancel, clearFinished, dismiss } = useUploads();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (tasks.length > 0) setCollapsed(false);
  }, [tasks.length]);

  if (tasks.length === 0) return null;

  const active = tasks.filter((task) => !['done', 'canceled', 'error'].includes(task.status));
  const ended = tasks.filter((task) => ['done', 'canceled', 'error'].includes(task.status));

  return (
    <div className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-sm animate-fade-up sm:inset-x-auto sm:left-5 sm:mx-0 sm:w-[360px]">
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-lifted">
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <CloudUpload className="h-4 w-4 text-accent" aria-hidden />
            <span className="text-[13px] font-semibold text-ink">
              {active.length > 0 ? `Uploading ${active.length} ${active.length === 1 ? 'file' : 'files'}` : 'Uploads finished'}
            </span>
          </span>
          <ChevronDown
            className={`h-4 w-4 text-muted transition-transform ${collapsed ? '' : 'rotate-180'}`}
            aria-hidden
          />
        </button>

        {!collapsed ? (
          <div className="scrollbar-slim max-h-72 overflow-y-auto border-t border-line">
            {[...active, ...ended].map((task) => (
              <div key={task.id} className="border-b border-line/70 px-4 py-3 last:border-b-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-ink">{task.name}</p>
                    <p
                      className={`mt-0.5 text-[11.5px] ${
                        task.status === 'error' ? 'text-danger' : task.status === 'done' ? 'text-accent' : 'text-muted'
                      }`}
                    >
                      {formatBytes(task.sizeBytes)}
                      {task.status === 'done' || task.status === 'canceled' ? '' : ` · ${statusLabel(task)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {task.status === 'error' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => retry(task.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-accent hover:bg-accent-soft"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => dismiss(task.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
                          aria-label={`Dismiss ${task.name}`}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </>
                    ) : task.status === 'done' || task.status === 'canceled' ? (
                      <button
                        type="button"
                        onClick={() => dismiss(task.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
                        aria-label={`Dismiss ${task.name}`}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => cancel(task.id)}
                        className="inline-flex h-7 items-center rounded-md px-2 text-[11.5px] font-medium text-ink-soft hover:bg-subtle hover:text-ink"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
                {task.status === 'error' ? (
                  <ProgressBar value={task.progress} className="mt-2 [&>div]:bg-danger" />
                ) : task.status === 'canceled' ? null : (
                  <ProgressBar value={task.status === 'done' ? 100 : task.progress} className="mt-2" />
                )}
                {task.status === 'error' ? (
                  <p className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-danger">
                    <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    {task.error}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {!collapsed && ended.length > 0 && active.length === 0 ? (
          <div className="border-t border-line px-3 py-2">
            <Button variant="ghost" size="sm" onClick={clearFinished} className="w-full">
              Clear finished
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
