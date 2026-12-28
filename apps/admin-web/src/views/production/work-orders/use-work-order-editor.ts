import { IDEMPOTENCY_KEY_HEADER } from '@mes/request';
import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import type {
  CreateWorkOrderDto,
  SavedWorkOrderDto,
  WorkOrderDetailDto,
} from '../../../api/generated/api.schemas';
import { createWorkOrder, updateWorkOrder } from '../../../api/generated/work-orders';
import { getRequestError } from '../../../api/http';
import {
  changedWorkOrderFields,
  validateWorkOrderFields,
  workOrderFields,
  workOrderUpdate,
  type WorkOrderField,
  type WorkOrderFieldErrors,
  type WorkOrderFields,
} from './work-order-form';
import {
  canShowRequestError,
  readWorkOrder,
  requireSavedWorkOrder,
  showWorkOrderReadError,
  type WorkOrderPageScope,
} from './work-order-requests';

interface WorkOrderDraft {
  order?: WorkOrderDetailDto;
  fields: WorkOrderFields;
  suggestedNumber?: string;
}

export type WorkOrderSaveFailure = {
  kind: 'conflict' | 'unconfirmed' | 'blocked' | 'expired' | 'rejected';
  message: string;
};

interface CreateWorkOrderIntent {
  key: string;
  payload: CreateWorkOrderDto;
  firstAttemptAt: number;
}

const createRetryWindowMs = 12 * 60 * 60 * 1_000;

function createIdempotencyKey(): string {
  return (
    globalThis.crypto.randomUUID?.() ??
    Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
  );
}

export function useWorkOrderEditor(scope: WorkOrderPageScope, onSaved: (id: string) => void) {
  const draft = ref<WorkOrderDraft>();
  const submitting = ref(false);
  const fieldErrors = ref<WorkOrderFieldErrors>({});
  const saveFailure = ref<WorkOrderSaveFailure>();
  const latestOrder = shallowRef<WorkOrderDetailDto>();
  const latestLoading = ref(false);
  const reviewingList = ref(false);
  let createIntent: CreateWorkOrderIntent | undefined;
  let latestRequest: AbortController | undefined;

  const hasUnsavedDraft = computed(() => {
    const editing = draft.value;
    return Boolean(
      editing &&
      (saveFailure.value?.kind === 'unconfirmed' ||
        saveFailure.value?.kind === 'blocked' ||
        saveFailure.value?.kind === 'expired' ||
        Object.keys(changedWorkOrderFields(editing.fields, workOrderFields(editing.order))).some(
          (field) =>
            field !== 'workOrderNo' || editing.fields.workOrderNo !== editing.suggestedNumber,
        )),
    );
  });

  function discardDraft(): void {
    latestRequest?.abort();
    latestRequest = undefined;
    latestLoading.value = false;
    draft.value = undefined;
    createIntent = undefined;
    reviewingList.value = false;
    saveFailure.value = undefined;
    fieldErrors.value = {};
    latestOrder.value = undefined;
  }

  function openDraft(order?: WorkOrderDetailDto): void {
    if (draft.value || submitting.value || !scope.isCurrent()) return;
    draft.value = { fields: workOrderFields(order), order };
  }

  function clearFieldError(field: WorkOrderField): void {
    delete fieldErrors.value[field];
    if (field === 'planStartDate') delete fieldErrors.value.planEndDate;
    if (saveFailure.value?.kind === 'rejected') saveFailure.value = undefined;
  }

  function setFailure(failure: WorkOrderSaveFailure, notify = false): void {
    saveFailure.value = failure;
    if (notify && scope.isActive()) ElMessage.warning({ message: failure.message, grouping: true });
  }

  async function saveDraft(retry = false): Promise<void> {
    const editing = draft.value;
    if (!editing || submitting.value || !scope.isCurrent()) return;
    const recovering = retry ? createIntent : undefined;
    if (retry && (!recovering || saveFailure.value?.kind !== 'unconfirmed')) return;
    if (!retry && saveFailure.value && saveFailure.value.kind !== 'rejected') return;
    if (recovering && Date.now() - recovering.firstAttemptAt >= createRetryWindowMs) {
      setFailure({
        kind: 'expired',
        message: '已超过本次创建请求的重试时限。请返回列表核对工单是否生成。',
      });
      return;
    }

    const { payload, errors } = validateWorkOrderFields(editing.fields, !editing.order);
    if (!recovering) fieldErrors.value = errors;
    const body = recovering ? recovering.payload : payload;
    if (!body) return;

    const order = editing.order;
    let saved: SavedWorkOrderDto;
    let sent = false;
    submitting.value = true;
    if (!recovering) saveFailure.value = undefined;
    try {
      const options = {
        skipErrorHandling: true,
        onAuthenticatedSend: () => {
          sent = true;
        },
      };
      let data: SavedWorkOrderDto;
      if (order) {
        ({ data } = await updateWorkOrder(order.id, workOrderUpdate(body, order), options));
      } else {
        const intent = recovering ?? {
          key: createIdempotencyKey(),
          payload: body,
          firstAttemptAt: Date.now(),
        };
        createIntent = intent;
        ({ data } = await createWorkOrder(intent.payload, {
          ...options,
          headers: { [IDEMPOTENCY_KEY_HEADER]: intent.key },
        }));
      }
      saved = requireSavedWorkOrder(data, order ?? body);
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'NUMBER_ALREADY_USED') {
        createIntent = undefined;
        saveFailure.value = undefined;
        fieldErrors.value.workOrderNo = error.message;
      } else if (order && error.code === 'CONCURRENT_MODIFICATION') {
        setFailure({ kind: 'conflict', message: '工单已有更新。请刷新最新工单，核对后再保存。' });
      } else if (
        error.code === 'IDEMPOTENCY_CONFLICT' ||
        error.code === 'IDEMPOTENCY_RESULT_CORRUPT'
      ) {
        setFailure({ kind: 'blocked', message: '暂时无法确认工单是否生成。请返回列表核对。' });
      } else if (recovering || (sent && (error.isIndeterminate || error.status === 408))) {
        const message = order
          ? '保存结果待确认。请刷新最新工单并核对保存结果。'
          : '创建结果待确认。可重试原请求，也可返回列表核对。';
        setFailure({ kind: 'unconfirmed', message }, true);
      } else {
        createIntent = undefined;
        if (!canShowRequestError(error)) return;
        if (error.code === 'WORK_ORDER_OWNER_UNAVAILABLE') {
          fieldErrors.value.workOrderOwnerId = '所选负责人已停用或不可用，请重新选择或清空。';
        } else if (
          error.code === 'WORK_ORDER_PRODUCT_REQUIRED' ||
          error.code === 'WORK_ORDER_PRODUCT_UNAVAILABLE'
        ) {
          fieldErrors.value.productId = error.message;
        } else if (!sent || error.status === 403) {
          const message = error.status === 403 ? '当前账号没有保存工单的权限。' : error.message;
          setFailure({ kind: 'rejected', message }, true);
        } else {
          setFailure({ kind: 'rejected', message: error.message });
        }
      }
      return;
    } finally {
      submitting.value = false;
    }
    if (!scope.isCurrent()) return;
    discardDraft();
    if (scope.isActive()) {
      ElMessage.success(`工单 ${saved.workOrderNo} ${order ? '已保存' : '已新增'}。`);
    }
    onSaved(saved.id);
  }

  async function refreshLatestOrder(): Promise<void> {
    const editing = draft.value;
    if (!editing?.order || latestLoading.value || !scope.isCurrent()) return;
    const request = new AbortController();
    latestRequest = request;
    latestLoading.value = true;
    const isLatest = () =>
      scope.isCurrent() && latestRequest === request && draft.value === editing;
    try {
      const order = await readWorkOrder(editing.order.id, request.signal);
      if (isLatest()) latestOrder.value = order;
    } catch (cause) {
      if (isLatest()) {
        showWorkOrderReadError(cause, '最新工单未加载，请刷新后重试。', scope.isActive());
      }
    } finally {
      if (isLatest()) latestLoading.value = false;
    }
  }

  function useLatestOrder(): void {
    const editing = draft.value;
    const latest = latestOrder.value;
    if (!editing?.order || latest?.status !== 'draft' || latestLoading.value) return;
    const userChanges = changedWorkOrderFields(editing.fields, workOrderFields(editing.order));
    editing.fields = Object.assign(workOrderFields(latest), userChanges);
    editing.order = latest;
    saveFailure.value = undefined;
    latestOrder.value = undefined;
  }

  onScopeDispose(() => latestRequest?.abort());
  return {
    draft,
    submitting,
    fieldErrors,
    saveFailure,
    latestOrder,
    latestLoading,
    reviewingList,
    hasUnsavedDraft,
    openDraft,
    discardDraft,
    clearFieldError,
    saveDraft,
    refreshLatestOrder,
    useLatestOrder,
  };
}
