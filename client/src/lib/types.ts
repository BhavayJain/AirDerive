export type FileKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'text'
  | 'archive'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'other';

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'none';

export interface User {
  id: string;
  email: string;
  name: string;
  quotaBytes: number;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export interface FileDTO {
  id: string;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  kind: FileKind;
  previewKind: PreviewKind;
  folderId: string | null;
  isStarred: boolean;
  scanStatus: string;
  scanDetail: string | null;
  checksumSha256: string | null;
  createdAt: string;
  updatedAt: string;
  openedAt: string | null;
  deletedAt: string | null;
  shareCount: number;
}

export interface FolderDTO {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  fileCount?: number;
  folderCount?: number;
}

export interface FolderTreeItem {
  id: string;
  name: string;
  parentId: string | null;
}

export interface Breadcrumb {
  id: string;
  name: string;
}

export interface FileListResponse {
  items: FileDTO[];
  view: 'all' | 'recent' | 'starred';
  folderId: string | null;
  breadcrumbs: Breadcrumb[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  totalBytes: number;
}

export interface CategoryBucket {
  kind: string;
  label: string;
  bytes: number;
  count: number;
  percentOfUsed: number;
  percentOfQuota: number;
}

export interface StorageSummary {
  usedBytes: number;
  quotaBytes: number;
  availableBytes: number;
  percentUsed: number;
  fileCount: number;
  folderCount: number;
  activeShareCount: number;
  trashBytes: number;
  trashCount: number;
  categories: CategoryBucket[];
  largestFiles: FileDTO[];
}

export interface DashboardResponse {
  storage: StorageSummary;
  recentFiles: FileDTO[];
  recentlyOpened: FileDTO[];
  starredFiles: FileDTO[];
}

export interface TrashItem {
  type: 'file' | 'folder';
  file?: FileDTO;
  folder?: FolderDTO;
  fileCount?: number;
}

export interface TrashBatch {
  batchId: string;
  deletedAt: string;
  items: TrashItem[];
  fileCount: number;
  folderCount: number;
  totalBytes: number;
}

export interface TrashResponse {
  batches: TrashBatch[];
  totalFiles: number;
  totalFolders: number;
  retentionDays: number;
}

export interface ShareLink {
  id: string;
  token: string;
  url: string;
  state: 'active' | 'expired' | 'revoked';
  expiresAt: string | null;
  hasPassword: boolean;
  allowDownload: boolean;
  revokedAt: string | null;
  viewCount: number;
  downloadCount: number;
  createdAt: string;
  lastAccessedAt: string | null;
  file: {
    id: string;
    name: string;
    extension: string;
    mimeType: string;
    sizeBytes: number;
    kind: FileKind;
    previewKind: PreviewKind;
  };
}

export interface PublicShare {
  token: string;
  requiresPassword: boolean;
  unlocked: boolean;
  allowDownload: boolean;
  expiresAt: string | null;
  file: {
    name: string;
    extension: string;
    mimeType: string;
    sizeBytes: number;
    kind: FileKind;
    previewKind: PreviewKind;
    updatedAt: string;
    checksumSha256: string | null;
  };
  previewUrl: string | null;
  downloadUrl: string | null;
  accessToken?: string | null;
  accessExpiresAt?: string;
}

export interface SessionInfo {
  id: string;
  current: boolean;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface AuditRecord {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface EmailDeliveryInfo {
  configured: boolean;
  provider: string;
  from?: string;
  reason?: string;
}

export interface ServerConfig {
  emailDelivery: EmailDeliveryInfo;
  maxUploadBytes: number;
  chunkBytes: number;
  defaultQuotaBytes: number;
  trashRetentionDays: number;
  storageDriver: string;
  malwareScanning: string;
}

export interface AuthResponse {
  user: User;
  session: { expiresAt: string };
  emailDelivery?: EmailDeliveryInfo;
  emailVerification?: {
    sent: boolean;
    provider: string;
    error: string | null;
    verificationUrl: string | null;
  };
  alreadyVerified?: boolean;
  verificationUrl?: string | null;
  verificationSent?: boolean;
}

export interface UploadSession {
  uploadId: string;
  name: string;
  sizeBytes: number;
  chunkSize: number;
  partsTotal: number;
  uploadedParts: Array<{ partNumber: number; size: number }> | string[];
  completedFileId?: string | null;
  expiresAt: string;
  expired?: boolean;
}
