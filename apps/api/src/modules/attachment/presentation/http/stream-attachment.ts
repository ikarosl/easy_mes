import { TECHNICAL_FILE_MIME_TYPES_BY_EXTENSION } from '@mes/utils';
import { StreamableFile } from '@nestjs/common';
import type { AttachmentContent } from '../../application/attachment.service.js';

const technicalFileMimeTypes = new Set([
  'application/octet-stream',
  ...Object.values(TECHNICAL_FILE_MIME_TYPES_BY_EXTENSION).flat(),
]);

export const attachmentBinaryContent = Object.fromEntries(
  [...technicalFileMimeTypes].map((mimeType) => [
    mimeType,
    { schema: { type: 'string', format: 'binary' } },
  ]),
);

export function streamAttachment(file: AttachmentContent): StreamableFile {
  const fallback = file.originalName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 150) || 'download';
  const filename = encodeURIComponent(file.originalName).replace(
    /['()*]/g,
    (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );
  return new StreamableFile(file.stream, {
    type: file.mimeType || 'application/octet-stream',
    length: file.sizeBytes,
    disposition: `attachment; filename="${fallback}"; filename*=UTF-8''${filename}`,
  });
}
