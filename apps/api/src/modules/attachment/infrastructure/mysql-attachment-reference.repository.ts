import { getPool, withActiveConnection } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { AttachmentReferenceRepository } from '../application/ports/attachment.repository.js';
import { referenceFileType } from '../domain/attachment-reference.rules.js';
import { AttachmentError } from '../domain/attachment.errors.js';
import type { AttachmentOwnerType, AttachmentReferenceSlot } from '../domain/attachment.js';
import {
  isAvailableAttachment,
  readAttachmentsByIds,
  type AttachmentRow,
} from './attachment-record.js';
import { writeAttachmentAudit } from './attachment-audit.js';

@Injectable()
export class MysqlAttachmentReferenceRepository implements AttachmentReferenceRepository {
  setReferences(
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    attachmentIds: string[],
    actorId: string,
  ): Promise<void> {
    return this.inBusinessTransaction(async (db) => {
      const before = await this.currentIds(db, ownerType, ownerId, slot, false);
      const next = [...new Set(attachmentIds)];
      const ids = [...new Set([...before, ...next])];
      const files = await readAttachmentsByIds(db, ids, true);
      for (const id of next) this.requireAvailable(files, id, ownerType, slot);
      const current = await this.currentIds(db, ownerType, ownerId, slot, true);
      if (current.join(',') !== before.join(','))
        throw new AttachmentError('CONCURRENT_MODIFICATION', '附件引用已变化，请重新提交业务资料');
      const removed = current.filter((id) => !next.includes(id));
      const added = next.filter((id) => !current.includes(id));
      if (removed.length === 0 && added.length === 0) return;
      for (const id of removed) {
        await db.execute(
          `DELETE FROM attachment_references WHERE owner_type = ? AND owner_id = CAST(? AS UNSIGNED)
           AND slot = ? AND attachment_id = CAST(? AS UNSIGNED)`,
          [ownerType, ownerId, slot, id],
        );
      }
      for (const id of added) {
        await this.insert(db, ownerType, ownerId, slot, id, actorId);
      }
      await writeAttachmentAudit(
        db,
        actorId,
        'attachment.reference.replace',
        next[0] ?? current[0],
        { ownerType, ownerId, slot, attachmentIds: current },
        { ownerType, ownerId, slot, attachmentIds: next },
      );
    });
  }

  bindReference(
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    attachmentId: string,
    actorId: string,
  ): Promise<void> {
    return this.inBusinessTransaction(async (db) => {
      const rows = await readAttachmentsByIds(db, [attachmentId], true);
      this.requireAvailable(rows, attachmentId, ownerType, slot);
      const current = await this.currentIds(db, ownerType, ownerId, slot, true);
      if (current.includes(attachmentId)) return;
      await this.insert(db, ownerType, ownerId, slot, attachmentId, actorId);
      await writeAttachmentAudit(db, actorId, 'attachment.reference.bind', attachmentId, null, {
        ownerType,
        ownerId,
        slot,
        attachmentId,
      });
    });
  }

  private async inBusinessTransaction(work: (db: PoolConnection) => Promise<void>): Promise<void> {
    const pool = getPool();
    return withActiveConnection(pool, async (db) => {
      if (db === pool) throw new Error('附件引用必须与业务资料在同一事务中保存');
      return work(db as PoolConnection);
    });
  }

  private requireAvailable(
    rows: AttachmentRow[],
    attachmentId: string,
    ownerType: AttachmentOwnerType,
    slot: AttachmentReferenceSlot,
  ): void {
    const row = rows.find((item) => String(item.id) === attachmentId);
    const fileType = referenceFileType(ownerType, slot);
    if (!row || !isAvailableAttachment(row, fileType))
      throw new AttachmentError('ATTACHMENT_NOT_AVAILABLE', '附件不存在、用途不符或已不可用于绑定');
  }

  private async currentIds(
    db: PoolConnection,
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    lock: boolean,
  ): Promise<string[]> {
    const [rows] = await db.execute<(RowDataPacket & { attachment_id: string })[]>(
      `SELECT attachment_id FROM attachment_references WHERE owner_type = ?
       AND owner_id = CAST(? AS UNSIGNED) AND slot = ? ORDER BY attachment_id${lock ? ' FOR UPDATE' : ''}`,
      [ownerType, ownerId, slot],
    );
    return rows.map((row) => row.attachment_id);
  }

  private async insert(
    db: PoolConnection,
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    attachmentId: string,
    actorId: string,
  ): Promise<void> {
    await db.execute(
      'INSERT INTO attachment_references(attachment_id,owner_type,owner_id,slot,created_by) VALUES (?,?,?,?,?)',
      [attachmentId, ownerType, ownerId, slot, actorId],
    );
  }
}
