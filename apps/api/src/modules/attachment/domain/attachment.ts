export const attachmentPermissions = {
  view: 'system:attachments:view',
  download: 'system:attachments:download',
  manage: 'system:attachments:manage',
} as const;

export const TECHNICAL_FILE_STORAGE_PROVIDERS = ['s3'] as const;
export const TECHNICAL_FILE_TYPES = ['sop', 'specification'] as const;
export const attachmentCleanupStatuses = ['retained', 'processing', 'failed', 'completed'] as const;
export const attachmentLifecycles = [
  'active',
  'trashed',
  'processing',
  'failed',
  'completed',
] as const;
export const attachmentReferenceStates = ['referenced', 'unreferenced'] as const;
export const attachmentOwnerTypes = [
  'product_process_step',
  'product_route_step',
  'product',
  'material',
  'production_task_step',
  'production_batch_step',
] as const;
export const attachmentReferenceSlots = [
  'default_sop',
  'sop',
  'specification',
  'actual_sop',
] as const;
export const attachmentCleanupErrorCodes = [
  'STORAGE_UNAVAILABLE',
  'VERSIONED_BUCKET_UNSUPPORTED',
] as const;
export const attachmentCleanupRetryLeaseMs = 5 * 60 * 1000;
export const attachmentVersionMax = 2147483646;

export type TechnicalFileStorageProvider = (typeof TECHNICAL_FILE_STORAGE_PROVIDERS)[number];
export type TechnicalFileType = (typeof TECHNICAL_FILE_TYPES)[number];
export type AttachmentCleanupStatus = (typeof attachmentCleanupStatuses)[number];
export type AttachmentLifecycle = (typeof attachmentLifecycles)[number];
export type AttachmentReferenceState = (typeof attachmentReferenceStates)[number];
export type AttachmentOwnerType = (typeof attachmentOwnerTypes)[number];
export type AttachmentReferenceSlot = (typeof attachmentReferenceSlots)[number];
export type AttachmentCleanupErrorCode = (typeof attachmentCleanupErrorCodes)[number];

export interface TechnicalFileListItem {
  id: string;
  fileName: string;
  originalName: string;
  storageProvider: TechnicalFileStorageProvider;
  bucket: string | null;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  fileType: TechnicalFileType;
  versionNo: string | null;
  status: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export type TechnicalFileName = Pick<TechnicalFileListItem, 'id' | 'originalName'>;

export interface AttachmentListItem extends TechnicalFileListItem {
  version: number;
  lifecycle: AttachmentLifecycle;
  cleanupStatus: AttachmentCleanupStatus;
  cleanupStartedAt: string | null;
  cleanupCompletedAt: string | null;
  cleanupErrorCode: AttachmentCleanupErrorCode | null;
  referenceCount: number;
  createdBy: string | null;
  createdByName: string | null;
  deletedAt: string | null;
  canTrash: boolean;
  canPurge: boolean;
  canDownload: boolean;
}

export interface AttachmentReferenceItem {
  attachmentId: string;
  ownerType: AttachmentOwnerType;
  ownerId: string;
  slot: AttachmentReferenceSlot;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface AttachmentLifecycleResult {
  id: string;
  version: number;
  lifecycle: AttachmentLifecycle;
  cleanupStatus: AttachmentCleanupStatus;
  cleanupErrorCode: AttachmentCleanupErrorCode | null;
}
