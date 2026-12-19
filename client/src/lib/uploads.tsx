import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { api, errorMessage } from './api';
import type { FileDTO } from './types';

export type UploadStatus = 'queued' | 'uploading' | 'verifying' | 'paused' | 'error' | 'done' | 'canceled';

export interface UploadTask {
  id: string;
  name: string;
  sizeBytes: number;
  folderId: string | null;
  progress: number;
  status: UploadStatus;
  error?: string;
  fileId?: string;
  multipart: boolean;
  uploadId?: string;
  partsDone?: number;
  partsTotal?: number;
}

interface UploadContextValue {
  tasks: UploadTask[];
  version: number;
  activeCount: number;
  targetFolderId: string | null;
  setTargetFolderId: (id: string | null) => void;
  enqueue: (files: File[], folderId?: string | null) => void;
  retry: (taskId: string) => void;
  cancel: (taskId: string) => void;
  clearFinished: () => void;
  dismiss: (taskId: string) => void;
}

const UploadContext = createContext<UploadContextValue | null>(null);

function xhrPut(
  url: string,
  body: Blob,
  options: {
    method: 'PUT' | 'POST';
    headers?: Record<string, string>;
    onProgress?: (loaded: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ status: number; payload: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method, url, true);
    xhr.withCredentials = true;
    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) xhr.setRequestHeader(key, value);
    }
    xhr.responseType = 'text';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded);
    };
    xhr.onerror = () => reject(new Error('Network error while uploading. Check your connection and retry.'));
    xhr.onabort = () => reject(Object.assign(new Error('Upload canceled'), { name: 'AbortError' }));
    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }
      resolve({ status: xhr.status, payload });
    };
    options.signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(body);
  });
}

function parseError(status: number, payload: unknown): Error {
  const data = (payload ?? {}) as { error?: string; message?: string };
  const error = new Error(data.message ?? `Upload failed (${status}).`) as Error & { status?: number };
  error.status = status;
  return error;
}

export function UploadProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [version, setVersion] = useState(0);
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  const filesRef = useRef(new Map<string, File>());
  const controllersRef = useRef(new Map<string, AbortController>());
  const runningRef = useRef(new Set<string>());
  const queueRef = useRef<string[]>([]);
  const activeRef = useRef(0);
  const MAX_CONCURRENT = 2;

  const patchTask = useCallback((id: string, patch: Partial<UploadTask>) => {
    setTasks((current) => current.map((task) => (task.id === id ? { ...task, ...patch } : task)));
  }, []);

  const finishTask = useCallback((id: string, file: FileDTO) => {
    patchTask(id, { status: 'done', progress: 100, fileId: file.id, error: undefined });
    setVersion((v) => v + 1);
  }, [patchTask]);

  const runTask = useCallback(
    async (taskId: string) => {
      const file = filesRef.current.get(taskId);
      if (!file) return;
      const controller = new AbortController();
      controllersRef.current.set(taskId, controller);
      runningRef.current.add(taskId);
      activeRef.current += 1;

      const task = tasksSnapshotRef.current.find((t) => t.id === taskId);
      const folderId = task?.folderId ?? null;
      const declaredSize = file.size;

      try {
        patchTask(taskId, { status: 'uploading', error: undefined, progress: task?.progress ?? 0 });

        const usesMultipart = task?.multipart ?? false;

        if (!usesMultipart) {
          patchTask(taskId, { progress: 0 });
          const query = new URLSearchParams({ name: file.name });
          if (folderId) query.set('folderId', folderId);
          const { status, payload } = await xhrPut(`/api/uploads/single?${query.toString()}`, file, {
            method: 'POST',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            signal: controller.signal,
            onProgress: (loaded) => {
              patchTask(taskId, { progress: Math.min(99, Math.round((loaded / Math.max(1, declaredSize)) * 100)) });
            }
          });
          if (status < 200 || status >= 300) throw parseError(status, payload);
          const body = payload as { file: FileDTO };
          finishTask(taskId, body.file);
        } else {
          let uploadId = task?.uploadId;
          let chunkSize = 0;
          let partsTotal = 0;

          if (!uploadId) {
            const session = await api.initUpload({
              name: file.name,
              sizeBytes: file.size,
              folderId,
              mimeType: file.type || undefined
            });
            uploadId = session.uploadId;
            chunkSize = session.chunkSize;
            partsTotal = session.partsTotal;
            patchTask(taskId, { uploadId, partsTotal, progress: 0 });
          } else {
            const status = await api.uploadStatus(uploadId);
            chunkSize = status.chunkSize;
            partsTotal = status.partsTotal;
          }

          // Resume: skip parts the server already confirmed.
          let done = new Set<number>();
          try {
            const current = await api.uploadStatus(uploadId);
            chunkSize = current.chunkSize;
            partsTotal = current.partsTotal;
            for (const part of current.uploadedParts) {
              if (typeof part === 'object' && part !== null) done.add(part.partNumber);
            }
          } catch {
            /* fresh session */
          }

          const partsDoneInitial = done.size;
          patchTask(taskId, { partsTotal, partsDone: partsDoneInitial });

          for (let partNumber = 1; partNumber <= partsTotal; partNumber += 1) {
            if (controller.signal.aborted) throw Object.assign(new Error('Upload canceled'), { name: 'AbortError' });
            if (done.has(partNumber)) continue;
            const start = (partNumber - 1) * chunkSize;
            const end = Math.min(file.size, start + chunkSize);
            const chunk = file.slice(start, end);
            const sentBefore = Math.max(0, start);
            const { status, payload } = await xhrPut(`/api/uploads/${uploadId}/parts/${partNumber}`, chunk, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/octet-stream' },
              signal: controller.signal,
              onProgress: (loaded) => {
                const overall = sentBefore + Math.min(loaded, chunk.size);
                patchTask(taskId, {
                  progress: Math.min(99, Math.round((overall / Math.max(1, file.size)) * 100))
                });
              }
            });
            if (status < 200 || status >= 300) throw parseError(status, payload);
            done.add(partNumber);
            patchTask(taskId, {
              partsDone: done.size,
              progress: Math.min(99, Math.round((end / Math.max(1, file.size)) * 100))
            });
          }

          patchTask(taskId, { status: 'verifying', progress: 99 });
          const completed = await api.completeUpload(uploadId);
          finishTask(taskId, completed.file);
        }
      } catch (error) {
        const err = error as Error & { status?: number };
        if (err.name === 'AbortError') {
          patchTask(taskId, { status: 'canceled', error: undefined });
        } else {
          patchTask(taskId, { status: 'error', error: errorMessage(err, 'Upload failed.') });
        }
      } finally {
        runningRef.current.delete(taskId);
        activeRef.current -= 1;
        controllersRef.current.delete(taskId);
        pump();
      }
    },
    [finishTask, patchTask]
  );

  const tasksSnapshotRef = useRef<UploadTask[]>([]);
  tasksSnapshotRef.current = tasks;

  const pump = useCallback(() => {
    while (activeRef.current < MAX_CONCURRENT && queueRef.current.length > 0) {
      const next = queueRef.current.shift();
      if (!next) break;
      if (runningRef.current.has(next)) continue;
      const task = tasksSnapshotRef.current.find((t) => t.id === next);
      if (!task || task.status === 'canceled' || task.status === 'done') continue;
      void runTask(next);
    }
  }, [runTask]);

  const enqueue = useCallback(
    (files: File[], folderId?: string | null) => {
      const destination = folderId === undefined ? targetFolderId : folderId;
      const maxUpload = 5 * 1024 * 1024 * 1024; // server validates the real limit
      const added: UploadTask[] = [];
      for (const file of files) {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        filesRef.current.set(id, file);
        const multipart = file.size > 4 * 1024 * 1024;
        added.push({
          id,
          name: file.name,
          sizeBytes: file.size,
          folderId: destination,
          progress: 0,
          status: 'queued',
          multipart,
          partsTotal: multipart ? Math.ceil(file.size / (1024 * 1024)) : undefined
        });
        void maxUpload;
      }
      if (added.length === 0) return;
      setTasks((current) => [...added, ...current].slice(0, 40));
      queueRef.current.push(...added.map((task) => task.id));
      pump();
    },
    [pump, targetFolderId]
  );

  const retry = useCallback(
    (taskId: string) => {
      patchTask(taskId, { status: 'queued', error: undefined });
      queueRef.current.push(taskId);
      pump();
    },
    [patchTask, pump]
  );

  const cancel = useCallback(
    (taskId: string) => {
      const controller = controllersRef.current.get(taskId);
      if (controller) controller.abort();
      queueRef.current = queueRef.current.filter((id) => id !== taskId);
      const task = tasksSnapshotRef.current.find((t) => t.id === taskId);
      if (task && task.status === 'queued') patchTask(taskId, { status: 'canceled' });
      // Drop the server-side session for interrupted multipart uploads.
      if (task?.uploadId) {
        void api.abortUpload(task.uploadId).catch(() => undefined);
        patchTask(taskId, { uploadId: undefined, progress: 0, partsDone: 0 });
      }
      filesRef.current.delete(taskId);
    },
    [patchTask]
  );

  const dismiss = useCallback((taskId: string) => {
    filesRef.current.delete(taskId);
    setTasks((current) => current.filter((task) => task.id !== taskId));
  }, []);

  const clearFinished = useCallback(() => {
    setTasks((current) => current.filter((task) => !['done', 'canceled'].includes(task.status)));
  }, []);

  const activeCount = tasks.filter((task) =>
    ['queued', 'uploading', 'verifying', 'paused'].includes(task.status)
  ).length;

  const value = useMemo<UploadContextValue>(
    () => ({
      tasks,
      version,
      activeCount,
      targetFolderId,
      setTargetFolderId,
      enqueue,
      retry,
      cancel,
      clearFinished,
      dismiss
    }),
    [tasks, version, activeCount, targetFolderId, enqueue, retry, cancel, clearFinished, dismiss]
  );

  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>;
}

export function useUploads(): UploadContextValue {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error('useUploads must be used inside UploadProvider');
  return ctx;
}
