const PREVIEW_MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.csv': 'text/plain',
  '.json': 'text/plain',
  '.md': 'text/plain',
  '.xml': 'text/plain',
  '.yml': 'text/plain',
  '.yaml': 'text/plain',
};

export const getFileExtension = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
};

/** 只按允许的扩展名选择预览方式，不使用上传时声明的 MIME。 */
export function previewOf(fileName: string) {
  const extension = getFileExtension(fileName);
  if (extension === '.dxf' || extension === '.dwg') {
    return { format: extension === '.dxf' ? 'dxf' : 'dwg', label: '预览（试用）' } as const;
  }
  const mime = PREVIEW_MIME_BY_EXTENSION[extension];
  if (!mime) return;
  return {
    format: mime === 'application/pdf' ? 'pdf' : mime === 'text/plain' ? 'text' : 'image',
    mime,
    label: '预览',
  } as const;
}
