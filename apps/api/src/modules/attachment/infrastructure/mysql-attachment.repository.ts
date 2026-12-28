import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import {
  attachmentPageDefaults,
  type AttachmentQuery,
  type PageQuery,
  type PageResult,
  type TechnicalFileQuery,
} from '../application/attachment-query.js';
import { AttachmentRepository } from '../application/ports/attachment.repository.js';
import type {
  AttachmentLocator,
  StoredAttachment,
} from '../application/ports/attachment.storage.js';
import { AttachmentError } from '../domain/attachment.errors.js';
import type {
  AttachmentListItem,
  AttachmentOwnerType,
  AttachmentReferenceItem,
  AttachmentReferenceSlot,
  TechnicalFileListItem,
  TechnicalFileName,
  TechnicalFileType,
} from '../domain/attachment.js';
import {
  ATTACHMENT_COLUMNS,
  isAvailableAttachment,
  mapAttachmentFile,
  mapManagedAttachment,
  readAttachmentsByIds,
  type AttachmentRow,
} from './attachment-record.js';
import { writeAttachmentAudit } from './attachment-audit.js';

interface CountRow extends RowDataPacket {
  total: string;
}

interface AttachmentIdRow extends RowDataPacket {
  id: string;
}

interface AttachmentReferenceRow extends RowDataPacket {
  attachment_id: string;
  owner_type: AttachmentOwnerType;
  owner_id: string;
  slot: AttachmentReferenceSlot;
  created_by: string | null;
  created_at: string;
}

@Injectable()
export class MysqlAttachmentRepository implements AttachmentRepository {
  listTechnicalFiles(query: TechnicalFileQuery): Promise<PageResult<TechnicalFileListItem>> {
    const conditions = ['is_deleted=0', "cleanup_status='retained'", 'file_type=?'];
    const parameters: (string | number)[] = [query.fileType ?? 'sop'];
    this.keyword(query.keyword, conditions, parameters);
    if (query.status !== undefined) {
      conditions.push('status=?');
      parameters.push(query.status);
    }
    if (query.storageProvider) {
      conditions.push('storage_provider=?');
      parameters.push(query.storageProvider);
    }
    return this.page(query, conditions, parameters, ATTACHMENT_COLUMNS, mapAttachmentFile);
  }

  async getCurrent(id: string): Promise<TechnicalFileListItem> {
    return this.readOne(
      id,
      "status=1 AND is_deleted=0 AND cleanup_status='retained'",
      '附件不存在或已不可用',
    );
  }

  async getManyForDisplay(ids: string[]): Promise<TechnicalFileListItem[]> {
    if (ids.length === 0) return [];
    return withActiveConnection(getPool(), async (db) => {
      const rows = await readAttachmentsByIds(db, ids.filter(isDatabaseId));
      return rows.map(mapAttachmentFile);
    });
  }

  async getDisplayNames(
    ids: string[],
    fileType: TechnicalFileType,
    enabledOnly: boolean,
  ): Promise<TechnicalFileName[]> {
    const validIds = ids.filter(isDatabaseId);
    if (!validIds.length) return [];
    return withActiveConnection(getPool(), async (db) => {
      const placeholders = validIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
      const [rows] = await db.execute<(RowDataPacket & TechnicalFileName)[]>(
        `SELECT id, original_name AS originalName FROM attachments
         WHERE file_type = ? ${enabledOnly ? 'AND status = 1' : ''} AND id IN (${placeholders})`,
        [fileType, ...validIds],
      );
      return rows.map(({ id, originalName }) => ({ id: String(id), originalName }));
    });
  }

  getHistorical(id: string): Promise<TechnicalFileListItem> {
    return this.readOne(id, "cleanup_status='retained'", '历史附件不存在或已进入清理流程');
  }
  getForManagementDownload(id: string): Promise<TechnicalFileListItem> {
    return this.readOne(id, "cleanup_status='retained'", '附件不存在或已进入清理流程');
  }

  create(file: StoredAttachment, actorId: string): Promise<{ id: string }> {
    return withTransaction(async (db) => {
      await db.execute(
        `INSERT INTO attachments(file_name,original_name,storage_provider,bucket,object_key,mime_type,size_bytes,checksum_sha256,file_type,version_no,status,created_by,updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)`,
        [
          file.fileName,
          file.originalName,
          file.storageProvider,
          file.bucket,
          file.objectKey,
          file.mimeType,
          file.sizeBytes,
          file.checksumSha256,
          file.fileType,
          file.versionNo,
          actorId,
          actorId,
        ],
      );
      const [[{ id }]] = await db.execute<AttachmentIdRow[]>('SELECT LAST_INSERT_ID() AS id');
      await writeAttachmentAudit(db, actorId, 'attachment.upload', id, null, file);
      return { id };
    });
  }

  async canRemoveUnregisteredObject(locator: AttachmentLocator): Promise<boolean> {
    // 当前 S3 上传必有 bucket，完整非空 locator 才受对象唯一键保护。
    if (locator.storageProvider !== 's3' || !locator.bucket) return false;
    const pool = getPool();
    return withActiveConnection(pool, async (active) => {
      // 嵌套调用仍可能由最外层提交，不能在其结束前删除对象或读取独立结果。
      if (active !== pool) return false;
      try {
        return await withTransaction(pool, async (db) => {
          // 锁定读不使用 RR 快照，并等待该随机 locator 的原插入事务最终提交或回滚。
          const [[registered]] = await db.execute<AttachmentIdRow[]>(
            `SELECT id FROM attachments
             WHERE storage_provider=? AND bucket=? AND object_key=? FOR UPDATE`,
            [locator.storageProvider, locator.bucket, locator.objectKey],
          );
          return !registered;
        });
      } catch {
        // 查询或本次只读事务的提交也可能结果未知，不能据此允许补偿删除。
        return false;
      }
    });
  }

  async requireAvailable(
    ids: string[],
    fileType: TechnicalFileType,
  ): Promise<TechnicalFileListItem[]> {
    const pool = getPool();
    return withActiveConnection(pool, async (db) => {
      if (db === pool) throw new Error('附件写入资格必须在业务事务中校验');
      const rows = await readAttachmentsByIds(db, ids.filter(isDatabaseId), true);
      if (rows.length !== ids.length || rows.some((row) => !isAvailableAttachment(row, fileType))) {
        throw new AttachmentError(
          'ATTACHMENT_NOT_AVAILABLE',
          '附件不存在、用途不符或已不可用于绑定',
        );
      }
      return rows.map(mapAttachmentFile);
    });
  }

  list(query: AttachmentQuery): Promise<PageResult<AttachmentListItem>> {
    const conditions = ['1=1'];
    const parameters: (string | number)[] = [];
    this.keyword(query.keyword, conditions, parameters);
    if (query.fileType) {
      conditions.push('file_type=?');
      parameters.push(query.fileType);
    }
    if (query.referenceState)
      conditions.push(
        `${query.referenceState === 'unreferenced' ? 'NOT ' : ''}EXISTS(SELECT 1 FROM attachment_references r WHERE r.attachment_id=attachments.id)`,
      );
    if (query.lifecycle === 'active') conditions.push("is_deleted=0 AND cleanup_status='retained'");
    else if (query.lifecycle === 'trashed')
      conditions.push("is_deleted=1 AND cleanup_status='retained'");
    else if (query.lifecycle) {
      conditions.push('cleanup_status=?');
      parameters.push(query.lifecycle);
    }
    return this.page(
      query,
      conditions,
      parameters,
      `${ATTACHMENT_COLUMNS},
       (SELECT COUNT(*) FROM attachment_references r WHERE r.attachment_id = attachments.id) AS reference_count`,
      mapManagedAttachment,
    );
  }

  listReferences(id: string, query: PageQuery): Promise<PageResult<AttachmentReferenceItem>> {
    const { page = attachmentPageDefaults.page, pageSize = attachmentPageDefaults.pageSize } =
      query;
    return withTransaction(async (db) => {
      const [[exists]] = await db.execute<AttachmentIdRow[]>(
        'SELECT id FROM attachments WHERE id = CAST(? AS UNSIGNED)',
        [id],
      );
      if (!exists) throw new AttachmentError('NOT_FOUND', '附件不存在');
      const [[count]] = await db.execute<CountRow[]>(
        'SELECT COUNT(*) AS total FROM attachment_references WHERE attachment_id = CAST(? AS UNSIGNED)',
        [id],
      );
      const total = Number(count.total);
      if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

      const [rows] = await db.execute<AttachmentReferenceRow[]>(
        `SELECT attachment_id, owner_type, owner_id, slot, created_by, created_at
         FROM attachment_references WHERE attachment_id = CAST(? AS UNSIGNED)
         ORDER BY created_at DESC, owner_type, owner_id, slot LIMIT ? OFFSET ?`,
        [id, pageSize, (page - 1) * pageSize],
      );
      const items = rows.map((row) => ({
        attachmentId: row.attachment_id,
        ownerType: row.owner_type,
        ownerId: row.owner_id,
        slot: row.slot,
        createdBy: row.created_by,
        createdByName: null,
        createdAt: beijingWallDateTimeToISOString(row.created_at),
      }));
      return { items, total, page, pageSize };
    });
  }

  private async readOne(
    id: string,
    conditions: string,
    message: string,
  ): Promise<TechnicalFileListItem> {
    if (!isDatabaseId(id)) throw new AttachmentError('NOT_FOUND', message);
    return withActiveConnection(getPool(), async (db) => {
      const [[row]] = await db.execute<AttachmentRow[]>(
        `SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE id = CAST(? AS UNSIGNED) AND ${conditions}`,
        [id],
      );
      if (!row) throw new AttachmentError('NOT_FOUND', message);
      return mapAttachmentFile(row);
    });
  }

  private page<T>(
    query: PageQuery,
    conditions: string[],
    parameters: (string | number)[],
    columns: string,
    mapRow: (row: AttachmentRow) => T,
  ): Promise<PageResult<T>> {
    const { page = attachmentPageDefaults.page, pageSize = attachmentPageDefaults.pageSize } =
      query;
    const where = conditions.join(' AND ');
    return withTransaction(async (db) => {
      const [[count]] = await db.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM attachments WHERE ${where}`,
        parameters,
      );
      const total = Number(count.total);
      if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

      const [rows] = await db.execute<AttachmentRow[]>(
        `SELECT ${columns} FROM attachments WHERE ${where}
         ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [...parameters, pageSize, (page - 1) * pageSize],
      );
      return { items: rows.map(mapRow), total, page, pageSize };
    });
  }

  private keyword(
    keyword: string | undefined,
    conditions: string[],
    parameters: (string | number)[],
  ): void {
    if (!keyword) return;
    const pattern = `%${keyword.replace(/[!%_]/g, '!$&')}%`;
    conditions.push(
      "(file_name LIKE ? ESCAPE '!' OR original_name LIKE ? ESCAPE '!' OR version_no LIKE ? ESCAPE '!')",
    );
    parameters.push(pattern, pattern, pattern);
  }
}
