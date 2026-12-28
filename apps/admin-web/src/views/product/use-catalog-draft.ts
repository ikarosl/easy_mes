import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import { ApiRequestError, getRequestError } from '../../api/http';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import { canShowCatalogError, type CatalogPageScope } from './use-catalog-list';

export interface CatalogDraftRow {
  id: string;
  version: number;
}

export type CatalogFieldErrors<Fields> = Partial<Record<keyof Fields, string>>;
type SaveNotice = { kind: 'conflict' | 'unconfirmed'; message: string };
export type CatalogWriteOptions = {
  onAuthenticatedSend: () => void;
  skipErrorHandling: true;
};

interface CatalogDraftActions<Row, Fields, Saved> {
  label: string;
  recordLabel: (row: Saved) => string;
  canWrite: (row?: Row) => boolean;
  makeFields: (row?: Row) => Fields;
  validate: (fields: Fields, row?: Row) => CatalogFieldErrors<Fields>;
  fieldFailure: (error: ApiRequestError) => CatalogFieldErrors<Fields> | undefined;
  operationPending?: () => boolean;
  save: (
    fields: Fields,
    row: Row | undefined,
    options: CatalogWriteOptions,
  ) => Promise<{ data: Saved }>;
  refreshList: () => Promise<void>;
}

export function useCatalogDraft<
  Row extends CatalogDraftRow,
  Fields extends object,
  Saved extends CatalogDraftRow = Row,
>(scope: CatalogPageScope, actions: CatalogDraftActions<Row, Fields, Saved>) {
  const draft = shallowRef<{ row?: Row; fields: Fields; baseline: string }>();
  const fieldErrors = ref<CatalogFieldErrors<Fields>>({});
  const submitting = ref(false);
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
  const busy = computed(() => submitting.value || actions.operationPending?.() === true);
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

  function openDraft(row?: Row, initialFields?: Fields): void {
    if (!currentPage() || draft.value || busy.value || !actions.canWrite(row)) return;
    const fields = initialFields ?? actions.makeFields(row);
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
    if (!actions.canWrite(editing.row)) return;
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
        skipErrorHandling: true,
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

  return {
    draft,
    fieldErrors,
    saveNotice,
    reviewingList,
    canSave,
    submitting,
    busy,
    openDraft,
    closeDraft,
    clearFieldError,
    saveDraft,
    reviewList,
    returnToDraft,
  };
}
