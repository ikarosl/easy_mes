import { toBeijingCompactTimestamp } from '@mes/utils';
import type {
  AttachmentService,
  AttachmentUpload,
  TechnicalFileType,
} from '../../attachment/public.js';

export function uploadProductTechnicalFile(
  attachments: AttachmentService,
  file: AttachmentUpload,
  fileType: TechnicalFileType,
  actorId: string,
): Promise<{ id: string }> {
  const versionNo = fileType === 'sop' ? toBeijingCompactTimestamp(new Date()) : null;
  return attachments.upload(file, fileType, versionNo, actorId);
}
