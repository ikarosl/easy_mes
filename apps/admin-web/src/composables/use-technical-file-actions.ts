import { ElMessage } from 'element-plus';
import { ref, shallowRef, watch } from 'vue';
import { ApiRequestError, getRequestError } from '../api/http';
import { previewOf } from '../utils/file-preview';
import { useLatestReadRequest } from './requests/use-latest-read-request';

export interface TechnicalFile {
  id: string;
  originalName: string;
  versionNo?: string | null;
}

export interface AttachmentPreviewState {
  file: TechnicalFile;
  content?: Blob;
  error?: string;
}

type ReadContent = (
  id: string,
  options: { signal: AbortSignal; timeout: number; skipErrorHandling: true },
) => Promise<{ data: Blob }>;

export function useTechnicalFileActions(
  getFile: () => TechnicalFile | null,
  active: () => boolean,
  readContent: ReadContent,
) {
  const pendingAction = ref<'preview' | 'download' | null>(null);
  const previewState = shallowRef<AttachmentPreviewState>();
  const reads = useLatestReadRequest(() => {
    pendingAction.value = null;
    previewState.value = undefined;
  });
  watch([() => getFile()?.id, active], reads.invalidate, { flush: 'sync' });
  const run = async (action: 'preview' | 'download'): Promise<void> => {
    const file = getFile();
    if (!file || !active() || pendingAction.value || !reads.isActive()) return;
    if (action === 'preview' && !previewOf(file.originalName)) return;
    const { isCurrent, signal } = reads.begin(() => active() && getFile()?.id === file.id);
    pendingAction.value = action;
    if (action === 'preview') previewState.value = { file };
    try {
      const { data: blob } = await readContent(file.id, {
        signal,
        timeout: action === 'preview' ? 30_000 : 0,
        skipErrorHandling: true,
      });
      if (!isCurrent()) return;
      if (!(blob instanceof Blob) || !blob.size) {
        throw new ApiRequestError('没有读到文件内容，请检查原文件后重试。');
      }
      if (action === 'preview') {
        previewState.value = { file, content: blob };
        return;
      }
      const url = URL.createObjectURL(blob);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.originalName;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      ElMessage.success('文件已交给浏览器下载。');
    } catch (cause) {
      if (!isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'SESSION_CHANGED' || error.code === 'SESSION_REVOKED') {
        reads.invalidate();
        return;
      }
      if (action === 'preview') {
        previewState.value = { file, error: `文件读取失败。${error.message}` };
      } else {
        ElMessage.error({ message: `文件下载失败。${error.message}`, grouping: true });
      }
    } finally {
      if (isCurrent()) pendingAction.value = null;
    }
  };
  return {
    pendingAction,
    previewState,
    closePreview: reads.invalidate,
    preview: () => run('preview'),
    download: () => run('download'),
  };
}
