import { AttachmentError } from './attachment.errors.js';
import type {
  AttachmentOwnerType,
  AttachmentReferenceSlot,
  TechnicalFileType,
} from './attachment.js';

export const referenceFileType = (
  ownerType: AttachmentOwnerType,
  slot: AttachmentReferenceSlot,
): TechnicalFileType => {
  if (
    (ownerType === 'product_process_step' && slot === 'default_sop') ||
    ((ownerType === 'product_route_step' || ownerType === 'production_task_step') &&
      slot === 'sop') ||
    (ownerType === 'production_batch_step' && (slot === 'default_sop' || slot === 'actual_sop'))
  )
    return 'sop';
  if ((ownerType === 'product' || ownerType === 'material') && slot === 'specification') {
    return 'specification';
  }
  throw new AttachmentError('INVALID_ATTACHMENT_REFERENCE', '此业务对象不支持该附件用途');
};
