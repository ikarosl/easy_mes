import { Injectable } from '@nestjs/common';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { referenceFileType } from '../domain/attachment-reference.rules.js';
import { AttachmentError } from '../domain/attachment.errors.js';
import type { AttachmentOwnerType, AttachmentReferenceSlot } from '../domain/attachment.js';
import { AttachmentReferenceRepository } from './ports/attachment.repository.js';

@Injectable()
export class AttachmentReferenceService {
  constructor(private readonly references: AttachmentReferenceRepository) {}

  /** 调用方先锁业务根并验证权限、状态与版本，再在同事务内替换当前引用。 */
  setReference(
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    attachmentId: string | null,
    actorId: string,
  ): Promise<void> {
    return this.setReferences(
      ownerType,
      ownerId,
      slot,
      attachmentId === null ? [] : [attachmentId],
      actorId,
    );
  }

  /** 当前规格资料可同时保留多个文件；SOP 仍只允许一个当前文件。 */
  setReferences(
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    attachmentIds: string[],
    actorId: string,
  ): Promise<void> {
    referenceFileType(ownerType, slot);
    if (ownerType === 'production_batch_step')
      throw new AttachmentError('IMMUTABLE_ATTACHMENT_REFERENCE', '生产历史附件引用不能替换或解除');
    if (slot !== 'specification' && attachmentIds.length > 1)
      throw new AttachmentError('INVALID_ATTACHMENT_REFERENCE', '当前 SOP 只能关联一个文件');
    requireValidReferenceIds(ownerId, attachmentIds);
    return this.references.setReferences(ownerType, ownerId, slot, attachmentIds, actorId);
  }

  /** 生产快照引用只追加；同一对象、用途与附件重复登记不产生第二条引用。 */
  bindReference(
    ownerType: AttachmentOwnerType,
    ownerId: string,
    slot: AttachmentReferenceSlot,
    attachmentId: string,
    actorId: string,
  ): Promise<void> {
    referenceFileType(ownerType, slot);
    if (ownerType !== 'production_batch_step')
      throw new AttachmentError(
        'INVALID_ATTACHMENT_REFERENCE',
        '当前业务附件须替换当前引用，只有生产历史支持追加保留',
      );
    requireValidReferenceIds(ownerId, [attachmentId]);
    return this.references.bindReference(ownerType, ownerId, slot, attachmentId, actorId);
  }
}

function requireValidReferenceIds(ownerId: string, attachmentIds: string[]): void {
  if (!isDatabaseId(ownerId) || !attachmentIds.every(isDatabaseId)) {
    throw new AttachmentError('INVALID_ATTACHMENT_REFERENCE', '附件 ID 或业务资料 ID 无效');
  }
}
