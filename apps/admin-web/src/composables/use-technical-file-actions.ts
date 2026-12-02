import { ElMessage } from 'element-plus';
import { ref, watch } from 'vue';
import { getRequestError } from '../api/http';
import { canPreviewFile, previewMimeOf } from '../utils/file-preview';
import { useLatestReadRequest } from './requests/use-latest-read-request';

export interface TechnicalFile {
  id: string;
  originalName: string;
  versionNo?: string | null;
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
  const reads = useLatestReadRequest(() => (pendingAction.value = null));
  watch([() => getFile()?.id, active], reads.invalidate, { flush: 'sync' });
  const run = async (action: 'preview' | 'download'): Promise<void> => {
    const file = getFile();
    if (!file || !active() || pendingAction.value || !reads.isActive()) return;
    let preview: Window | null = null;
    if (action === 'preview') {
      if (!canPreviewFile(file.originalName)) return;
      // 在点击时打开，避免等文件请求完成后被浏览器拦截。
      preview = window.open('about:blank', '_blank');
      if (!preview) {
        ElMessage.warning('浏览器拦截了预览窗口，请允许弹出窗口后重试。');
        return;
      }
      preview.opener = null;
    }
    const { isCurrent, signal } = reads.begin(() => active() && getFile()?.id === file.id);
    pendingAction.value = action;
    let openedPreview = false;
    try {
      const { data: blob } = await readContent(file.id, {
        signal,
        timeout: 0,
        skipErrorHandling: true,
      });
      if (!isCurrent() || preview?.closed) return;
      if (!(blob instanceof Blob) || !blob.size) throw new Error('文件内容为空');
      const mime = previewMimeOf(file.originalName, blob.type);
      const target =
        action === 'preview' && mime !== blob.type ? new Blob([blob], { type: mime }) : blob;
      const url = URL.createObjectURL(target);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (preview) {
        preview.location.replace(url);
        openedPreview = true;
      } else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = file.originalName;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        ElMessage.success('文件已交给浏览器下载。');
      }
    } catch (cause) {
      if (!isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'SESSION_CHANGED' || error.code === 'SESSION_REVOKED') return;
      ElMessage.error({
        message: `${action === 'preview' ? '文件预览失败' : '文件下载失败'}。${error.message}`,
        grouping: true,
      });
    } finally {
      if (preview && !openedPreview) preview.close();
      if (isCurrent()) pendingAction.value = null;
    }
  };
  return { pendingAction, preview: () => run('preview'), download: () => run('download') };
}
