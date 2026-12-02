import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  attachmentCleanupRetryLeaseMs,
  attachmentVersionMax,
  type AttachmentCleanupErrorCode,
  type AttachmentCleanupStatus,
  type AttachmentLifecycle,
  type AttachmentListItem,
  type TechnicalFileListItem,
  type TechnicalFileStorageProvider,
  type TechnicalFileType,
} from '../domain/attachment.js';

export type AttachmentRow = RowDataPacket & {
  id: string | number;
  file_name: string;
  original_name: string;
  storage_provider: TechnicalFileStorageProvider;
  bucket: string | null;
  object_key: string;
  mime_type: string;
  size_bytes: number | string;
  checksum_sha256: string;
  file_type: TechnicalFileType;
  version_no: string | null;
  status: number;
  created_by: string | number | null;
  created_at: string;
  updated_at: string;
  is_deleted: number;
  deleted_at: string | null;
  version: number;
  cleanup_status: AttachmentCleanupStatus;
  cleanup_started_at: string | null;
  cleanup_completed_at: string | null;
  cleanup_error_code: AttachmentCleanupErrorCode | null;
  reference_count?: number | string;
};

export const ATTACHMENT_COLUMNS = `id,file_name,original_name,storage_provider,bucket,object_key,mime_type,size_bytes,
  checksum_sha256,file_type,version_no,status,created_by,created_at,updated_at,is_deleted,deleted_at,version,
  cleanup_status,cleanup_started_at,cleanup_completed_at,cleanup_error_code`;

export const attachmentLifecycle = (row: AttachmentRow): AttachmentLifecycle => {
  if (row.cleanup_status !== 'retained') return row.cleanup_status;
  return row.is_deleted ? 'trashed' : 'active';
};

export const cleanupLeaseExpired = (row: AttachmentRow): boolean =>
  row.cleanup_started_at !== null &&
  Date.now() - Date.parse(beijingWallDateTimeToISOString(row.cleanup_started_at)) >=
    attachmentCleanupRetryLeaseMs;

export function isAvailableAttachment(row: AttachmentRow, fileType: TechnicalFileType): boolean {
  return (
    row.file_type === fileType &&
    row.status === 1 &&
    row.is_deleted === 0 &&
    row.cleanup_status === 'retained' &&
    (fileType !== 'sop' || Boolean(row.version_no))
  );
}

/** 锁定读按 ID 顺序获取共享锁，和回收或清理使用的同一批附件行协调。 */
export async function readAttachmentsByIds(
  connection: Pick<PoolConnection, 'execute'>,
  ids: readonly string[],
  lock = false,
): Promise<AttachmentRow[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [rows] = await connection.execute<AttachmentRow[]>(
    `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
     WHERE id IN (${placeholders}) ORDER BY id${lock ? ' FOR SHARE' : ''}`,
    [...ids],
  );
  return rows;
}

export const mapAttachmentFile = (row: AttachmentRow): TechnicalFileListItem => ({
  id: String(row.id),
  fileName: row.file_name,
  originalName: row.original_name,
  storageProvider: row.storage_provider,
  bucket: row.bucket,
  objectKey: row.object_key,
  mimeType: row.mime_type,
  sizeBytes: Number(row.size_bytes),
  checksumSha256: row.checksum_sha256,
  fileType: row.file_type,
  versionNo: row.version_no,
  status: row.status,
  createdAt: beijingWallDateTimeToISOString(row.created_at),
  updatedAt: beijingWallDateTimeToISOString(row.updated_at),
});

export const mapManagedAttachment = (row: AttachmentRow): AttachmentListItem => {
  const referenceCount = Number(row.reference_count ?? 0);
  return {
    ...mapAttachmentFile(row),
    version: row.version,
    lifecycle: attachmentLifecycle(row),
    cleanupStatus: row.cleanup_status,
    cleanupStartedAt: row.cleanup_started_at
      ? beijingWallDateTimeToISOString(row.cleanup_started_at)
      : null,
    cleanupCompletedAt: row.cleanup_completed_at
      ? beijingWallDateTimeToISOString(row.cleanup_completed_at)
      : null,
    cleanupErrorCode: row.cleanup_error_code,
    referenceCount,
    createdBy: row.created_by === null ? null : String(row.created_by),
    createdByName: null,
    deletedAt: row.deleted_at ? beijingWallDateTimeToISOString(row.deleted_at) : null,
    canTrash:
      row.version < attachmentVersionMax &&
      row.is_deleted === 0 &&
      row.cleanup_status === 'retained' &&
      referenceCount === 0,
    canPurge:
      row.version < attachmentVersionMax &&
      row.is_deleted === 1 &&
      referenceCount === 0 &&
      (row.cleanup_status === 'retained' ||
        row.cleanup_status === 'failed' ||
        (row.cleanup_status === 'processing' && cleanupLeaseExpired(row))),
    canDownload: row.cleanup_status === 'retained',
  };
};
