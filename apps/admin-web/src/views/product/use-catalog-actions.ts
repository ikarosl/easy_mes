import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import type { ProductStatusUpdateDto } from '../../api/generated/api.schemas';
import { ApiRequestError, getRequestError } from '../../api/http';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import { catalogStatusLabel } from './catalog-presentation';
import { canShowCatalogError, type CatalogPageScope } from './use-catalog-list';

interface CatalogRow {
  id: string;
  status: ProductStatusUpdateDto['status'];
  version: number;
}

type CatalogFieldErrors<Fields> = Partial<Record<keyof Fields, string>>;
type SaveNotice = { kind: 'conflict' | 'unconfirmed'; message: string };
type WriteOptions = { onAuthenticatedSend: () => void };

interface CatalogActions<Row, Fields> {
  label: string;
  disableDescription: string;
  recordLabel: (row: Row) => string;
  makeFields: (row?: Row) => Fields;
  validate: (fields: Fields, row?: Row) => CatalogFieldErrors<Fields>;
  fieldFailure: (error: ApiRequestError) => CatalogFieldErrors<Fields> | undefined;
  draftPending?: () => boolean;
  save: (fields: Fields, row: Row | undefined, options: WriteOptions) => Promise<{ data: Row }>;
  setStatus: (
    id: string,
    body: ProductStatusUpdateDto,
    options: WriteOptions,
  ) => Promise<{ data: Row }>;
  refreshList: () => Promise<void>;
}

export function useCatalogActions<Row extends CatalogRow, Fields extends object>(
  scope: CatalogPageScope,
  actions: CatalogActions<Row, Fields>,
) {
  const draft = shallowRef<{ row?: Row; fields: Fields; baseline: string }>();
  const fieldErrors = ref<CatalogFieldErrors<Fields>>({});
  const submitting = ref(false);
  const changingStatusId = ref<string>();
  const saveNotice = ref<SaveNotice>();
  const reviewingList = ref(false);
  const reviewed = ref(false);
  let confirmingDiscard = false;

  const dirty = computed(() => {
    const editing = draft.value;
    return Boolean(
      editing &&
      (saveNotice.value?.kind === 'unconfirmed' ||
        JSON.stringify(editing.fields) !== editing.baseline),
    );
  });
  const canSave = computed(
    () => !saveNotice.value || (saveNotice.value.kind === 'unconfirmed' && reviewed.value),
  );
  const busy = computed(
    () =>
      submitting.value || changingStatusId.value !== undefined || actions.draftPending?.() === true,
  );
  const currentPage = () => scope.isCurrent() && scope.active.value;

  const unregisterCloseGuard = useTabsStore().registerCloseGuard(scope.routeName, () => {
    if (busy.value) return 'saving';
    return dirty.value ? 'dirty' : 'clean';
  });

  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
    event.returnValue = '';
  }

  watch(
    () => busy.value || dirty.value,
    (warn) => {
      if (warn) window.addEventListener('beforeunload', warnBeforeUnload);
      else window.removeEventListener('beforeunload', warnBeforeUnload);
    },
  );
  onScopeDispose(() => {
    unregisterCloseGuard();
    window.removeEventListener('beforeunload', warnBeforeUnload);
  });

  function openDraft(row?: Row): void {
    if (!currentPage() || draft.value || busy.value) return;
    if (!(row ? scope.canUpdate.value : scope.canCreate.value)) return;
    const fields = actions.makeFields(row);
    draft.value = { row, fields: reactive(fields) as Fields, baseline: JSON.stringify(fields) };
  }

  function discardDraft(): void {
    draft.value = undefined;
    fieldErrors.value = {};
    saveNotice.value = undefined;
    reviewingList.value = false;
    reviewed.value = false;
  }

  async function closeDraft(): Promise<void> {
    if (!draft.value || !currentPage() || busy.value || confirmingDiscard) return;
    if (dirty.value) {
      confirmingDiscard = true;
      try {
        await RouteMessageBox.confirm('确定放弃当前草稿吗？', `放弃${actions.label}草稿`, {
          type: 'warning',
          confirmButtonText: '放弃草稿',
          cancelButtonText: '保留草稿',
        });
      } catch {
        return;
      } finally {
        confirmingDiscard = false;
      }
    }
    if (currentPage()) discardDraft();
  }

  function clearFieldError(field: keyof Fields): void {
    delete fieldErrors.value[field];
  }

  function reviewList(): void {
    if (busy.value) return;
    reviewingList.value = true;
    void actions.refreshList();
  }

  function returnToDraft(): void {
    reviewed.value = true;
    reviewingList.value = false;
  }

  async function saveDraft(): Promise<void> {
    const editing = draft.value;
    if (!editing || !currentPage() || busy.value || confirmingDiscard || !canSave.value) return;
    if (!(editing.row ? scope.canUpdate.value : scope.canCreate.value)) return;
    const errors = actions.validate(editing.fields, editing.row);
    fieldErrors.value = errors;
    if (Object.keys(errors).length) return;

    submitting.value = true;
    saveNotice.value = undefined;
    reviewed.value = false;
    let sent = false;
    try {
      const { data } = await actions.save(editing.fields, editing.row, {
        onAuthenticatedSend: () => (sent = true),
      });
      if (!scope.isCurrent()) return;
      if (
        typeof data?.id !== 'string' ||
        !Number.isInteger(data.version) ||
        (editing.row && editing.row.id !== data.id)
      ) {
        throw new ApiRequestError('保存结果待确认。', { isIndeterminate: true });
      }
      discardDraft();
      if (scope.active.value) {
        const verb = editing.row ? '已保存' : '已新增';
        ElMessage.success(`${actions.recordLabel(data)}${verb}。`);
      }
      void actions.refreshList();
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      const fields = actions.fieldFailure(error);
      if (fields) {
        fieldErrors.value = fields;
      } else if (error.code === 'CONCURRENT_MODIFICATION') {
        saveNotice.value = {
          kind: 'conflict',
          message: `${actions.label}资料已更新。当前输入已保留，请核对列表后重新编辑。`,
        };
      } else if (sent && (error.isIndeterminate || error.status === 408)) {
        const message = '保存结果待确认。请按编码核对列表，再决定是否重新保存。';
        saveNotice.value = { kind: 'unconfirmed', message };
        if (scope.active.value) ElMessage.warning({ message, grouping: true });
      } else if (scope.active.value && canShowCatalogError(error)) {
        const message =
          error.status === 403 ? `当前账号没有保存${actions.label}的权限。` : error.message;
        ElMessage.error({ message, grouping: true });
      }
    } finally {
      submitting.value = false;
    }
  }

  async function toggleStatus(row: Row): Promise<void> {
    if (!currentPage() || !scope.canChangeStatus.value || busy.value || draft.value) return;
    const status = row.status === 1 ? 0 : 1;
    const verb = catalogStatusLabel(status);
    const label = actions.recordLabel(row);
    changingStatusId.value = row.id;
    let sent = false;
    try {
      try {
        const impact = status === 0 ? actions.disableDescription : '';
        await RouteMessageBox.confirm(
          `确定${verb}${label}吗？${impact}`,
          `${verb}${actions.label}`,
          { type: status === 0 ? 'warning' : 'info', confirmButtonText: verb },
        );
      } catch {
        return;
      }
      if (!currentPage()) return;
      const { data } = await actions.setStatus(
        row.id,
        { version: row.version, status },
        {
          onAuthenticatedSend: () => (sent = true),
        },
      );
      if (!scope.isCurrent()) return;
      if (data?.id !== row.id || data.status !== status) {
        throw new ApiRequestError(`${verb}结果待确认。`, { isIndeterminate: true });
      }
      if (scope.active.value) ElMessage.success(`${label}已${verb}。`);
      void actions.refreshList();
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'CONCURRENT_MODIFICATION') {
        if (scope.active.value) ElMessage.warning(`${label}的资料已更新，请核对最新状态。`);
        void actions.refreshList();
      } else if (sent && (error.isIndeterminate || error.status === 408)) {
        if (scope.active.value) ElMessage.warning(`${verb}结果待确认，请刷新列表核对${label}。`);
      } else if (scope.active.value && canShowCatalogError(error)) {
        const message =
          error.status === 403 ? `当前账号没有${verb}${actions.label}的权限。` : error.message;
        ElMessage.error({ message, grouping: true });
      }
    } finally {
      changingStatusId.value = undefined;
    }
  }

  return {
    draft,
    fieldErrors,
    saveNotice,
    reviewingList,
    canSave,
    submitting,
    busy,
    changingStatusId,
    openDraft,
    closeDraft,
    clearFieldError,
    saveDraft,
    reviewList,
    returnToDraft,
    toggleStatus,
  };
}
