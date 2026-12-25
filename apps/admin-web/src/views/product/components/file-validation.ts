import {
  TECHNICAL_FILE_EXTENSIONS,
  TECHNICAL_FILE_NAME_MAX_LENGTH,
  TECHNICAL_FILE_MAX_SIZE_BYTES,
} from '@mes/utils';
import { getFileExtension } from '../../../utils/file-preview';

/** el-upload accept 提示值；仅优化文件选择器过滤，不作为校验依据。 */
export const UPLOAD_ACCEPT = TECHNICAL_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(',');

const SUPPORTED_EXTENSIONS_LABEL = TECHNICAL_FILE_EXTENSIONS.join('、');
export const TECHNICAL_FILE_MAX_SIZE_MIB = TECHNICAL_FILE_MAX_SIZE_BYTES / 1024 / 1024;

/** 上传前校验，返回可理解的拒绝原因；合法文件返回 null。类型按扩展名判定，与后端兜底校验共用同一白名单。 */
export const validateTechnicalFileUpload = (file: {
  name: string;
  size: number;
}): string | null => {
  if (!file.name.trim() || file.name.length > TECHNICAL_FILE_NAME_MAX_LENGTH) {
    return `文件名不能为空，含扩展名最多 ${TECHNICAL_FILE_NAME_MAX_LENGTH} 个字符。`;
  }
  const extension = getFileExtension(file.name).slice(1);
  if (!(TECHNICAL_FILE_EXTENSIONS as readonly string[]).includes(extension)) {
    return `不支持的文件类型，仅支持：${SUPPORTED_EXTENSIONS_LABEL}`;
  }
  if (file.size === 0) return '文件为空，请选择有内容的文件。';
  if (file.size > TECHNICAL_FILE_MAX_SIZE_BYTES) {
    return `文件大小不能超过 ${TECHNICAL_FILE_MAX_SIZE_MIB} MiB`;
  }
  return null;
};
