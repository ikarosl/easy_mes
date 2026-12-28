import {
  workOrderMaxLength,
  workOrderStatusLabels,
  type WorkOrderAction,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { onScopeDispose, ref } from 'vue';
import type {
  SavedWorkOrderDto,
  WorkOrderDetailDto,
  WorkOrderItemDto,
} from '../../../api/generated/api.schemas';
import {
  cancelWorkOrder,
  closeWorkOrder,
  completeWorkOrder,
  releaseWorkOrder,
} from '../../../api/generated/work-orders';
import { getRequestError } from '../../../api/http';
import { canCloseUnproducedWorkOrder, canCompleteWorkOrder } from './work-order-presentation';
import {
  canShowRequestError,
  readWorkOrder,
  requireSavedWorkOrder,
  showWorkOrderReadError,
  type WorkOrderPageScope,
} from './work-order-requests';

export type WorkOrderTransitionMode =
  | Exclude<WorkOrderAction['type'], 'close'>
  | 'early-close'
  | 'archive';

export function transitionTextLimit(mode: WorkOrderTransitionMode): number {
  return mode === 'archive' ? workOrderMaxLength.remark : workOrderMaxLength.reason;
}

export const workOrderActions = {
  release: { title: '下达工单', confirm: '确认下达', success: workOrderStatusLabels.released },
  cancel: { title: '取消工单', confirm: '确认取消', success: workOrderStatusLabels.cancelled },
  complete: {
    title: '确认工单完工',
    confirm: '确认工单完工',
    success: workOrderStatusLabels.completed,
  },
  'early-close': {
    title: '提前关闭工单',
    confirm: '确认提前关闭',
    success: workOrderStatusLabels.closed,
  },
  archive: { title: '归档完工工单', confirm: '确认归档', success: '已归档' },
} as const satisfies Record<
  WorkOrderTransitionMode,
  { title: string; confirm: string; success: string }
>;

export interface WorkOrderTransition {
  id: string;
  workOrderNo: string;
  mode: WorkOrderTransitionMode;
  order?: WorkOrderDetailDto;
  reason: string;
  reasonError?: string;
  failure?: string;
  productUnavailable?: boolean;
  needsRefresh: boolean;
  loading: boolean;
  submitting: boolean;
}

export function canConfirmWorkOrderTransition(transition: WorkOrderTransition): boolean {
  const { order, mode, needsRefresh, loading, submitting } = transition;
  if (!order || needsRefresh || loading || submitting) return false;
  if (mode === 'release') {
    return order.status === 'draft' && Boolean(order.productId) && order.ownerEnabled === true;
  }
  if (mode === 'cancel') return order.status === 'draft' && !order.batches.length;
  if (mode === 'complete') return canCompleteWorkOrder(order);
  if (mode === 'archive') return order.status === 'completed';
  return canCloseUnproducedWorkOrder(order);
}

export function useWorkOrderTransitions(scope: WorkOrderPageScope, onSaved: (id: string) => void) {
  const transition = ref<WorkOrderTransition>();
  let detailRequest: AbortController | undefined;

  function openTransition(row: WorkOrderItemDto, mode: WorkOrderTransitionMode): void {
    if (transition.value || !scope.isCurrent()) return;
    transition.value = {
      id: row.id,
      workOrderNo: row.workOrderNo,
      mode,
      reason: '',
      needsRefresh: false,
      loading: false,
      submitting: false,
    };
    void refreshTransition();
  }

  async function refreshTransition(): Promise<void> {
    const action = transition.value;
    if (!action || action.loading || action.submitting || !scope.isCurrent()) return;
    const request = new AbortController();
    detailRequest = request;
    action.loading = true;
    const isLatest = () =>
      scope.isCurrent() && detailRequest === request && transition.value === action;
    try {
      const order = await readWorkOrder(action.id, request.signal);
      if (isLatest()) {
        action.order = order;
        action.failure = undefined;
        action.productUnavailable = false;
        action.needsRefresh = false;
      }
    } catch (cause) {
      if (isLatest()) {
        showWorkOrderReadError(cause, '工单未加载，请刷新工单后重试。', scope.isActive());
        action.failure = '工单未加载，请刷新工单后重试。';
        action.needsRefresh = true;
      }
    } finally {
      if (isLatest()) action.loading = false;
    }
  }

  function discardTransition(): void {
    const request = detailRequest;
    detailRequest = undefined;
    request?.abort();
    transition.value = undefined;
  }

  async function confirmTransition(): Promise<void> {
    const action = transition.value;
    if (!action?.order || !scope.isCurrent() || !canConfirmWorkOrderTransition(action)) return;
    const { order, mode } = action;
    const reason = action.reason.trim();
    if (!reason && (mode === 'cancel' || mode === 'early-close')) {
      action.reasonError = mode === 'cancel' ? '请填写取消原因。' : '请填写关闭原因。';
      return;
    }
    const max = transitionTextLimit(mode);
    if ([...reason].length > max) {
      action.reasonError = `${mode === 'archive' ? '归档备注' : '原因'}最多可填写 ${max} 个字符。`;
      return;
    }

    action.reasonError = undefined;
    action.failure = undefined;
    action.submitting = true;
    let saved: SavedWorkOrderDto;
    let sent = false;
    try {
      const { id, version } = order;
      const options = {
        skipErrorHandling: true,
        onAuthenticatedSend: () => {
          sent = true;
        },
      };
      const response = await submitTransition(mode, id, version, reason, options);
      saved = requireSavedWorkOrder(response.data, order);
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (!canShowRequestError(error)) return;
      if (sent && (error.isIndeterminate || error.status === 408)) {
        action.needsRefresh = true;
        action.failure = '办理结果待确认。请刷新工单，核对当前状态后再办理。';
      } else if (error.code === 'CONCURRENT_MODIFICATION') {
        action.needsRefresh = true;
        action.failure = '工单已有更新，请刷新工单并核对后再办理。';
      } else if (
        error.code === 'WORK_ORDER_PRODUCT_REQUIRED' ||
        error.code === 'WORK_ORDER_PRODUCT_UNAVAILABLE'
      ) {
        action.needsRefresh = true;
        action.productUnavailable = true;
        action.failure = error.message;
      } else if (
        error.code === 'WORK_ORDER_OWNER_UNAVAILABLE' ||
        error.code === 'WORK_ORDER_OWNER_REQUIRED'
      ) {
        action.needsRefresh = true;
        action.failure = '负责人未填写或已停用。请刷新工单，核对负责人后再下达。';
      } else {
        action.failure = error.status === 403 ? '当前账号没有办理工单状态的权限。' : error.message;
      }
      if ((!sent || error.isIndeterminate || error.status === 408) && scope.isActive()) {
        ElMessage.warning({ message: action.failure, grouping: true });
      }
      return;
    } finally {
      action.submitting = false;
    }
    if (!scope.isCurrent()) return;
    discardTransition();
    if (scope.isActive())
      ElMessage.success(`工单 ${saved.workOrderNo} ${workOrderActions[mode].success}。`);
    onSaved(saved.id);
  }

  onScopeDispose(discardTransition);
  return { transition, openTransition, refreshTransition, discardTransition, confirmTransition };
}

function submitTransition(
  mode: WorkOrderTransitionMode,
  id: string,
  version: number,
  reason: string,
  options: { onAuthenticatedSend: () => void; skipErrorHandling: boolean },
) {
  switch (mode) {
    case 'release':
      return releaseWorkOrder(id, { version }, options);
    case 'cancel':
      return cancelWorkOrder(id, { version, reason }, options);
    case 'complete':
      return completeWorkOrder(id, { version }, options);
    case 'early-close':
    case 'archive':
      return closeWorkOrder(id, { version, reason: reason || undefined }, options);
  }
}
