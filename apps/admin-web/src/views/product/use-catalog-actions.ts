import { ElMessage } from 'element-plus';
import { ref } from 'vue';
import type { ProductStatusUpdateDto } from '../../api/generated/api.schemas';
import { ApiRequestError, getRequestError } from '../../api/http';
import { RouteMessageBox } from '../../utils/route-message-box';
import { catalogStatusLabel } from './catalog-presentation';
import {
  type CatalogDraftRow,
  type CatalogFieldErrors,
  type CatalogWriteOptions,
  useCatalogDraft,
} from './use-catalog-draft';
import { canShowCatalogError, type CatalogPageScope } from './use-catalog-list';

interface CatalogRow extends CatalogDraftRow {
  status: ProductStatusUpdateDto['status'];
}

interface CatalogActions<Row, Fields, Saved> {
  label: string;
  disableDescription: string;
  recordLabel: (row: Row | Saved) => string;
  makeFields: (row?: Row) => Fields;
  validate: (fields: Fields, row?: Row) => CatalogFieldErrors<Fields>;
  fieldFailure: (error: ApiRequestError) => CatalogFieldErrors<Fields> | undefined;
  draftPending?: () => boolean;
  save: (
    fields: Fields,
    row: Row | undefined,
    options: CatalogWriteOptions,
  ) => Promise<{ data: Saved }>;
  setStatus: (
    id: string,
    body: ProductStatusUpdateDto,
    options: CatalogWriteOptions,
  ) => Promise<{ data: Pick<CatalogRow, 'id' | 'status'> }>;
  refreshList: () => Promise<void>;
}

export function useCatalogActions<
  Row extends CatalogRow,
  Fields extends object,
  Saved extends CatalogDraftRow = Row,
>(scope: CatalogPageScope, actions: CatalogActions<Row, Fields, Saved>) {
  const changingStatusId = ref<string>();
  const editor = useCatalogDraft<Row, Fields, Saved>(scope, {
    ...actions,
    canWrite: (row) => (row ? scope.canUpdate.value : scope.canCreate.value),
    operationPending: () =>
      changingStatusId.value !== undefined || actions.draftPending?.() === true,
  });
  const currentPage = () => scope.isCurrent() && scope.active.value;

  async function toggleStatus(row: Row): Promise<void> {
    if (!currentPage() || !scope.canChangeStatus.value || editor.busy.value || editor.draft.value)
      return;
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
          skipErrorHandling: true,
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

  return { ...editor, changingStatusId, toggleStatus };
}
