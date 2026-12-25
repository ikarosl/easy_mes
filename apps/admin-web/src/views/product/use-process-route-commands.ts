import { ElMessage } from 'element-plus';
import { ref } from 'vue';
import type { ProcessRouteListItemDto } from '../../api/generated/api.schemas';
import { deleteProcessRoute, setProcessRouteStatus } from '../../api/generated/process-routes';
import { ApiRequestError, getRequestError } from '../../api/http';
import { RouteMessageBox } from '../../utils/route-message-box';
import { routeLabel, routeStatusLabels } from './process-route-fields';
import type { CatalogWriteOptions } from './use-catalog-draft';
import { canShowCatalogError, type CatalogPageScope } from './use-catalog-list';

interface RouteCommands {
  canDelete(): boolean;
  hasDialog(): boolean;
  refresh(): Promise<void>;
}

type ConfirmedCommand = {
  verb: string;
  impact: string;
  canRun(): boolean;
  send(options: CatalogWriteOptions): Promise<void>;
};

export function useProcessRouteCommands(scope: CatalogPageScope, actions: RouteCommands) {
  const pendingId = ref<string>();
  const currentPage = () => scope.isCurrent() && scope.active.value;

  async function run(row: ProcessRouteListItemDto, command: ConfirmedCommand): Promise<void> {
    if (!currentPage() || pendingId.value || actions.hasDialog() || !command.canRun()) return;
    const label = routeLabel(row);
    pendingId.value = row.id;
    let sent = false;
    try {
      try {
        await RouteMessageBox.confirm(
          `确定${command.verb}${label}吗？${command.impact}`,
          `${command.verb}工艺路线`,
          { type: 'warning', confirmButtonText: command.verb },
        );
      } catch {
        return;
      }
      if (!currentPage() || !command.canRun()) return;
      await command.send({ onAuthenticatedSend: () => (sent = true), skipErrorHandling: true });
      if (!scope.isCurrent()) return;
      if (currentPage()) ElMessage.success(`${label}已${command.verb}。`);
      void actions.refresh();
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'CONCURRENT_MODIFICATION') {
        if (currentPage()) ElMessage.warning(`${label}的资料已更新，请核对最新状态。`);
        void actions.refresh();
      } else if (sent && (error.isIndeterminate || error.status === 408)) {
        if (currentPage()) ElMessage.warning(`${command.verb}结果待确认，请刷新列表核对${label}。`);
      } else if (currentPage() && canShowCatalogError(error)) {
        ElMessage.error({ message: error.message, grouping: true });
      }
    } finally {
      pendingId.value = undefined;
    }
  }

  async function toggleStatus(row: ProcessRouteListItemDto): Promise<void> {
    if (row.status === 'draft' && row.stepCount === 0) {
      ElMessage.warning('这条草稿尚无正式工序，无法启用。画板的本地模板仅供试排。');
      return;
    }
    const status = row.status === 'enabled' ? 'disabled' : 'enabled';
    const impact =
      row.status === 'draft'
        ? '首次启用将发布路线详情中的正式工序，不包含本地画板的修改。发布后路线和工序配置会锁定，调整时使用新编号另建路线。'
        : status === 'disabled'
          ? '停用后，这条路线退出启用候选。可重新启用。'
          : '';
    return run(row, {
      verb: routeStatusLabels[status],
      impact,
      canRun: () => row.status !== 'archived' && scope.canChangeStatus.value,
      async send(options) {
        const { data } = await setProcessRouteStatus(
          row.id,
          { status, version: row.version },
          options,
        );
        if (data?.id !== row.id || data.status !== status) {
          throw new ApiRequestError('工艺路线状态待确认。', { isIndeterminate: true });
        }
      },
    });
  }

  function remove(row: ProcessRouteListItemDto): Promise<void> {
    return run(row, {
      verb: '删除',
      impact: '删除草稿后无法恢复。',
      canRun: () => row.status === 'draft' && actions.canDelete(),
      async send(options) {
        await deleteProcessRoute(row.id, { version: row.version }, options);
      },
    });
  }

  return { pendingId, toggleStatus, remove };
}
