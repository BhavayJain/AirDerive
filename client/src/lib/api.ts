import type {
  AuditRecord,
  AuthResponse,
  Breadcrumb,
  DashboardResponse,
  FileDTO,
  FileListResponse,
  FolderDTO,
  FolderTreeItem,
  PublicShare,
  ServerConfig,
  SessionInfo,
  ShareLink,
  StorageSummary,
  TrashResponse,
  UploadSession,
  User
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

type Query = Record<string, string | number | boolean | null | undefined>;

function buildUrl(path: string, query?: Query): string {
  const url = `/api${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  /** Do not invoke the global session-expired handler for this call. */
  quiet401?: boolean;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal, quiet401 } = options;
  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, 'network', 'We could not reach the server. Check your connection and try again.');
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const data = (payload ?? {}) as { error?: string; message?: string; code?: string };
    const code = data.code ?? (typeof data.error === 'string' ? data.error : 'error');
    const message = data.message ?? 'Something went wrong. Please try again.';
    if (response.status === 401 && !quiet401 && !path.startsWith('/auth/')) {
      unauthorizedHandler?.();
    }
    throw new ApiError(response.status, code, message);
  }

  return payload as T;
}

export const api = {
  // ── Auth ────────────────────────────────────────────────────────────────
  config: () => request<ServerConfig>('/auth/config'),
  register: (body: { name: string; email: string; password: string }) =>
    request<AuthResponse>('/auth/register', { method: 'POST', body }),
  login: (body: { email: string; password: string }) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body, quiet401: true }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  me: () =>
    request<{ user: User; userAgent: string; metadata: { emailDelivery: string } }>('/auth/me', {
      quiet401: true
    }),
  verifyEmail: (token: string) =>
    request<{ verified: true }>('/auth/verify-email', { method: 'POST', body: { token } }),
  resendVerification: () =>
    request<AuthResponse>('/auth/resend-verification', { method: 'POST', body: {} }),
  forgotPassword: (email: string) =>
    request<{
      ok: true;
      emailDelivery?: { configured: boolean; provider: string };
      deliveryAvailable?: boolean;
    }>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (body: { token: string; password: string }) =>
    request<{ ok: true }>('/auth/reset-password', { method: 'POST', body }),

  // ── Account ─────────────────────────────────────────────────────────────
  updateProfile: (body: { name: string }) =>
    request<{ name: string }>('/account/profile', { method: 'PATCH', body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ ok: true }>('/account/password', { method: 'POST', body }),
  sessions: () => request<{ sessions: SessionInfo[] }>('/account/sessions'),
  revokeSession: (id: string) =>
    request<{ ok: true; currentRevoked: boolean }>(`/account/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => request<{ ok: true }>('/account/sessions', { method: 'DELETE' }),
  audit: (limit = 50) => request<{ entries: AuditRecord[] }>('/account/audit', { query: { limit } }),
  deleteAccount: (body: { password: string; confirmEmail: string }) =>
    request<{ ok: true }>('/account/delete', { method: 'POST', body }),
  limits: () =>
    request<{ maxUploadBytes: number; sessionTtlDays: number; signedUrlTtlSeconds: number }>(
      '/account/limits'
    ),

  // ── Dashboard & storage ─────────────────────────────────────────────────
  dashboard: () => request<DashboardResponse>('/dashboard'),
  storage: () => request<StorageSummary>('/storage'),

  // ── Folders ─────────────────────────────────────────────────────────────
  folderTree: () => request<{ folders: FolderTreeItem[] }>('/folders', { query: { scope: 'tree' } }),
  listFolders: (parentId: string | null) =>
    request<{ folders: FolderDTO[]; breadcrumbs: Breadcrumb[] }>('/folders', {
      query: { parentId: parentId ?? 'root' }
    }),
  createFolder: (body: { name: string; parentId: string | null }) =>
    request<{ folder: FolderDTO }>('/folders', { method: 'POST', body }),
  updateFolder: (id: string, body: { name?: string; parentId?: string | null }) =>
    request<{ folder: FolderDTO }>(`/folders/${id}`, { method: 'PATCH', body }),
  trashFolder: (id: string) =>
    request<{ ok: true; batchId: string; folders: number; files: number }>(`/folders/${id}`, {
      method: 'DELETE'
    }),
  purgeFolder: (id: string) =>
    request<{ ok: true; folders: number; files: number }>(`/folders/${id}/permanent`, {
      method: 'DELETE'
    }),

  // ── Files ───────────────────────────────────────────────────────────────
  files: (query: Query) => request<FileListResponse>('/files', { query }),
  openFile: (id: string) => request<{ ok: true; openedAt: string }>(`/files/${id}/open`, { method: 'POST', body: {} }),
  updateFile: (id: string, body: { name?: string; folderId?: string | null; isStarred?: boolean }) =>
    request<{ file: FileDTO }>(`/files/${id}`, { method: 'PATCH', body }),
  trashFile: (id: string) => request<{ ok: true; batchId: string }>(`/files/${id}`, { method: 'DELETE' }),
  restoreFile: (id: string) => request<{ ok: true; file: FileDTO }>(`/files/${id}/restore`, { method: 'POST', body: {} }),
  purgeFile: (id: string) => request<{ ok: true }>(`/files/${id}/permanent`, { method: 'DELETE' }),
  fileUrl: (id: string, disposition: 'inline' | 'attachment' = 'inline') =>
    request<{ url: string; expiresAt: string; provider: string; file?: FileDTO }>(`/files/${id}/url`, {
      query: { disposition }
    }),
  downloadUrl: (id: string) =>
    request<{ url: string; expiresAt: string; provider: string }>(`/files/${id}/download`),

  // ── Trash ───────────────────────────────────────────────────────────────
  trash: () => request<TrashResponse>('/trash'),
  restoreBatch: (batchId: string) =>
    request<{ ok: true; restoredFiles: number; restoredFolders: number }>(`/trash/${batchId}/restore`, {
      method: 'POST',
      body: {}
    }),
  purgeBatch: (batchId: string) =>
    request<{ ok: true; deletedFiles: number; deletedFolders: number }>(`/trash/${batchId}`, {
      method: 'DELETE'
    }),

  // ── Shares ──────────────────────────────────────────────────────────────
  shares: () => request<{ links: ShareLink[] }>('/shares'),
  createShare: (body: {
    fileId: string;
    expiresIn?: '1h' | '1d' | '7d' | '30d' | 'never';
    password?: string | null;
    allowDownload?: boolean;
  }) => request<{ link: ShareLink }>('/shares', { method: 'POST', body }),
  updateShare: (
    id: string,
    body: {
      expiresIn?: '1h' | '1d' | '7d' | '30d' | 'never';
      password?: string | null;
      allowDownload?: boolean;
    }
  ) => request<{ link: ShareLink }>(`/shares/${id}`, { method: 'PATCH', body }),
  revokeShare: (id: string) => request<{ link: ShareLink }>(`/shares/${id}/revoke`, { method: 'POST', body: {} }),
  deleteShare: (id: string) => request<{ ok: true }>(`/shares/${id}`, { method: 'DELETE' }),

  // ── Uploads ─────────────────────────────────────────────────────────────
  uploadSessions: () => request<{ sessions: UploadSession[] }>('/uploads'),
  initUpload: (body: { name: string; sizeBytes: number; folderId: string | null; mimeType?: string }) =>
    request<UploadSession>('/uploads/init', { method: 'POST', body }),
  uploadStatus: (id: string) => request<UploadSession>(`/uploads/${id}`),
  completeUpload: (id: string) =>
    request<{ file: FileDTO; alreadyCompleted?: boolean }>(`/uploads/${id}/complete`, { method: 'POST', body: {} }),
  abortUpload: (id: string) => request<{ ok: true }>(`/uploads/${id}`, { method: 'DELETE' }),

  // ── Public share (no auth) ──────────────────────────────────────────────
  publicShare: (token: string) => request<PublicShare>(`/public/shares/${token}`),
  unlockShare: (token: string, password: string) =>
    request<PublicShare>(`/public/shares/${token}/unlock`, { method: 'POST', body: { password }, quiet401: true })
};

export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
