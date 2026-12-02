import { TECHNICAL_FILE_MAX_SIZE_BYTES } from '@mes/utils';
import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  requireValidAttachmentMediaType,
  type AttachmentUpload,
} from '../../../attachment/public.js';

export interface UploadedTechnicalFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

export const TechnicalFileUploadInterceptor = FileInterceptor('file', {
  limits: { fileSize: TECHNICAL_FILE_MAX_SIZE_BYTES, files: 1, fields: 1, fieldSize: 64 },
  fileFilter: (_request, file, callback) => {
    try {
      requireValidAttachmentMediaType(file.originalname, file.mimetype);
    } catch (error) {
      callback(error instanceof Error ? error : new BadRequestException(), false);
      return;
    }
    callback(null, true);
  },
});

export function toTechnicalFileUpload(file: UploadedTechnicalFile | undefined): AttachmentUpload {
  if (!file) throw new BadRequestException('请选择要上传的技术文件');
  return {
    originalName: decodeMultipartFileName(file.originalname),
    mimeType: file.mimetype,
    buffer: file.buffer,
  };
}

function decodeMultipartFileName(fileName: string): string {
  // Multer 按 Latin-1 读取普通文件名参数，尝试恢复浏览器写入的 UTF-8 字节。
  const characters = Array.from(fileName);
  if (characters.some((character) => character.codePointAt(0)! > 0xff)) {
    return fileName.normalize('NFC');
  }
  const bytes = Uint8Array.from(characters, (character) => character.codePointAt(0)!);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).normalize('NFC');
  } catch {
    return fileName.normalize('NFC');
  }
}
