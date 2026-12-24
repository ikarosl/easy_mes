import { nextTick, onActivated, onMounted, reactive, ref, shallowRef } from 'vue';
import type { ListAttachmentsParams } from '../../api/generated/api.schemas';
import { listAttachments } from '../../api/generated/attachments';
import { getRequestError } from '../../api/http';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { rejectPagePermission } from '../../router';
import type { AttachmentListItem } from './attachment-presentation';

type AttachmentFilters = Omit<ListAttachmentsParams, 'page' | 'pageSize'>;

export function useAttachmentList(active: () => boolean) {
  const items = shallowRef<AttachmentListItem[]>([]);
  const loading = ref(false);
  const errorMessage = ref('');
  const total = ref(0);
  const page = ref(1);
  const pageSize = ref(20);
  const query = reactive<AttachmentFilters>({});
  let appliedFilters: AttachmentFilters = {};
  let loadAfterActivation = false;
  const reads = useLatestReadRequest(() => {
    loading.value = false;
  });
  const load = async (): Promise<void> => {
    loadAfterActivation = true;
    if (!active() || !reads.isActive()) return;
    const { isCurrent, signal } = reads.begin(active);
    loading.value = true;
    errorMessage.value = '';
    try {
      const { data } = await listAttachments(
        { ...appliedFilters, page: page.value, pageSize: pageSize.value },
        { signal },
      );
      if (!isCurrent()) return;
      if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) {
        throw new Error('Invalid attachment page');
      }
      total.value = data.total;
      const lastPage = Math.max(1, Math.ceil(data.total / pageSize.value));
      if (page.value > lastPage) {
        page.value = lastPage;
        await load();
        return;
      }
      items.value = data.items;
    } catch (cause) {
      if (!isCurrent()) return;
      const error = getRequestError(cause);
      if (error.status === 403) rejectPagePermission('system-attachments');
      else if (error.status !== 401 || error.code === 'SESSION_REFRESH_UNAVAILABLE') {
        errorMessage.value = `附件列表未加载，请刷新或重新查询。${error.status ? error.message : ''}`;
      }
    } finally {
      if (isCurrent()) {
        loadAfterActivation = false;
        loading.value = false;
      }
    }
  };
  onMounted(load);
  onActivated(async () => {
    await nextTick();
    if (loadAfterActivation && active() && !loading.value) await load();
  });
  const search = async (): Promise<void> => {
    appliedFilters = {
      fileName: query.fileName?.trim() || undefined,
      versionNo: query.versionNo?.trim() || undefined,
      fileType: query.fileType || undefined,
      referenceState: query.referenceState || undefined,
      lifecycle: query.lifecycle || undefined,
    };
    page.value = 1;
    await load();
  };
  const reset = async (): Promise<void> => {
    query.fileName = undefined;
    query.versionNo = undefined;
    query.fileType = undefined;
    query.referenceState = undefined;
    query.lifecycle = undefined;
    await search();
  };
  const changePage = async (value: number): Promise<void> => {
    if (page.value === value) return;
    page.value = value;
    await load();
  };
  const changePageSize = async (value: number): Promise<void> => {
    if (pageSize.value === value) return;
    pageSize.value = value;
    page.value = 1;
    await load();
  };
  return {
    items,
    loading,
    errorMessage,
    total,
    page,
    pageSize,
    query,
    load,
    search,
    reset,
    changePage,
    changePageSize,
  };
}
