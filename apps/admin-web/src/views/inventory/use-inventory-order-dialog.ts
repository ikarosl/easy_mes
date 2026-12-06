import { ElMessage } from 'element-plus';
import {
  computed,
  onActivated,
  onDeactivated,
  onScopeDispose,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';
import type { InventoryDirection, InventoryItemKind } from '@mes/contracts/inventory';
import type {
  InventoryCommandResultDto,
  InventoryLineDto,
  InventoryOrderDetailDto,
} from '../../api/generated/api.schemas';
import {
  cancelInventoryOrder,
  confirmInventoryOrder,
  createInventoryOrder,
  getInventoryOrder,
  updateInventoryOrder,
} from '../../api/generated/inventory';
import { ApiRequestError } from '../../api/http';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import {
  draftFromCorrection,
  draftFromOrder,
  inventoryDraftBody,
  newInventoryLine,
  type InventoryDraft,
} from './inventory-draft';
import { orderPermissions, type CorrectionLocation } from './inventory-navigation';
import { pendingOrderStatus } from './inventory-presentation';
import { inventoryReadError } from './use-inventory-list';

export type InventoryOrderAction = 'edit' | 'confirm' | 'cancel';

export type InventoryOrderIntent =
  | { mode: 'create' }
  | { mode: 'correction'; source: CorrectionLocation }
  | { mode: InventoryOrderAction | 'detail'; id: string };

export interface OrderCompletion {
  mode: Exclude<InventoryOrderIntent['mode'], 'detail'>;
  id: string;
}

const actionPermission = { edit: 'update', confirm: 'confirm', cancel: 'cancel' } as const;

export function inventoryOrderActions(
  direction: InventoryDirection,
  status: string,
  hasPermission: (permission: string) => boolean,
): InventoryOrderAction[] {
  if (status !== pendingOrderStatus[direction]) return [];
  return (['edit', 'confirm', 'cancel'] as const).filter((action) =>
    hasPermission(orderPermissions[direction][actionPermission[action]]),
  );
}

export function useInventoryOrderDialog(options: {
  intent: MaybeRefOrGetter<InventoryOrderIntent | undefined>;
  kind: InventoryItemKind;
  direction: InventoryDirection;
  onDone: (result: OrderCompletion) => void;
  onClose: () => void;
}) {
  const auth = useAuthStore();
  const generation = auth.sessionGeneration;
  const { kind, direction } = options;
  const permission = orderPermissions[direction];
  const active = ref(true);
  const loading = ref(false);
  const readError = ref('');
  const order = shallowRef<InventoryOrderDetailDto>();
  const correction = shallowRef<{ order: InventoryOrderDetailDto; line: InventoryLineDto }>();
  const latestOrder = shallowRef<InventoryOrderDetailDto>();
  const draft = ref<InventoryDraft>();
  const cancelReason = ref('');
  const showErrors = ref(false);
  let initialDraft = '';
  let disposed = false;
  const intent = computed(() => toValue(options.intent));
  const intentKey = computed(() => {
    const target = intent.value;
    if (!target) return '';
    if (target.mode === 'create') return target.mode;
    if (target.mode === 'correction')
      return `${target.mode}:${target.source.direction}:${target.source.orderId}:${target.source.lineId}`;
    return `${target.mode}:${target.id}`;
  });
  const isCurrent = () =>
    !disposed && auth.sessionGeneration === generation && auth.hasPermission(permission.view);
  const submission = useIdempotentSubmission<InventoryCommandResultDto>(
    { isCurrent, isActive: () => active.value },
    (result) => typeof result.id === 'string' && result.id.length > 0,
    'transport',
  );
  const reads = useLatestReadRequest(() => (loading.value = false));
  const locked = computed(
    () =>
      submission.submitting.value ||
      submission.unconfirmed.value ||
      submission.conflict.value ||
      loading.value,
  );
  const dirty = computed(
    () =>
      Boolean(draft.value && initialDraft !== JSON.stringify(draft.value)) ||
      Boolean(cancelReason.value.trim()),
  );
  const closeStatus = computed(() =>
    submission.submitting.value
      ? 'saving'
      : dirty.value || submission.unconfirmed.value
        ? 'dirty'
        : 'clean',
  );
  const canSubmit = computed(() => {
    if (locked.value || !isCurrent()) return false;
    const target = intent.value;
    if (!target || target.mode === 'detail') return false;
    if (target.mode === 'create' || target.mode === 'correction')
      return Boolean(draft.value) && auth.hasPermission(permission.create);
    return Boolean(
      order.value &&
      inventoryOrderActions(direction, order.value.status, auth.hasPermission).includes(
        target.mode,
      ),
    );
  });

  watch(
    intentKey,
    () => {
      reads.invalidate();
      submission.reset();
      order.value = undefined;
      latestOrder.value = undefined;
      correction.value = undefined;
      readError.value = '';
      showErrors.value = false;
      cancelReason.value = '';
      initialDraft = '';
      draft.value = undefined;
      if (intent.value?.mode === 'create')
        setDraft({ reason: '', remark: '', lines: [newInventoryLine(direction)] });
      else if (intent.value) void load();
    },
    { immediate: true },
  );

  onActivated(() => {
    active.value = true;
    if (!order.value && !draft.value && !readError.value && !loading.value) void load();
  });
  onDeactivated(() => (active.value = false));
  onScopeDispose(() => (disposed = true));

  function setDraft(value: InventoryDraft): void {
    draft.value = value;
    initialDraft = JSON.stringify(value);
  }

  async function load(reviewLatest = false): Promise<void> {
    const target = intent.value;
    if (!target || target.mode === 'create' || !reads.isActive() || !isCurrent()) return;
    const key = intentKey.value;
    const read = reads.begin(() => isCurrent() && intentKey.value === key);
    loading.value = true;
    readError.value = '';
    try {
      const source = target.mode === 'correction' ? target.source : undefined;
      const id = target.mode === 'correction' ? target.source.orderId : target.id;
      const { data } = await getInventoryOrder(source?.direction ?? direction, id, {
        signal: read.signal,
      });
      if (!read.isCurrent()) return;
      if (
        data.id !== id ||
        data.kind !== kind ||
        data.direction !== (source?.direction ?? direction)
      ) {
        throw new ApiRequestError('该单据不属于当前库存范围。', { status: 404 });
      }
      if (source) {
        const line = data.lines.find((item) => item.id === source.lineId);
        if (
          data.status !== 'completed' ||
          !line?.batchId ||
          !line.transactionId ||
          line.correctsTransactionId
        ) {
          throw new ApiRequestError('找不到可更正的原库存流水，请核对原单状态。', { status: 409 });
        }
        correction.value = { order: data, line };
        setDraft(draftFromCorrection(line, kind));
      } else if (reviewLatest) {
        latestOrder.value = data;
      } else {
        order.value = data;
        if (target.mode === 'edit' && data.status === pendingOrderStatus[direction])
          setDraft(draftFromOrder(data));
      }
    } catch (cause) {
      if (read.isCurrent()) readError.value = inventoryReadError(cause, '单据未加载，请重试。');
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function adoptLatest(): void {
    const latest = latestOrder.value;
    if (!latest || submission.submitting.value) return;
    order.value = latest;
    latestOrder.value = undefined;
    submission.reset();
    if (intent.value?.mode === 'edit' && latest.status === pendingOrderStatus[direction])
      setDraft(draftFromOrder(latest));
    else draft.value = undefined;
  }

  async function save(): Promise<void> {
    const target = intent.value;
    if (!target || target.mode === 'detail' || !canSubmit.value) return;
    showErrors.value = true;
    const entry = order.value;
    let result: InventoryCommandResultDto | undefined;
    if (target.mode === 'create' || target.mode === 'correction' || target.mode === 'edit') {
      const body = draft.value && inventoryDraftBody(draft.value, kind, direction);
      if (!body) return;
      if (target.mode === 'edit') {
        if (!entry) return;
        result = await submission.submit((request) =>
          updateInventoryOrder(direction, entry.id, { ...body, version: entry.version }, request),
        );
      } else {
        result = await submission.submit((request) =>
          createInventoryOrder(direction, { ...body, kind }, request),
        );
      }
    } else {
      if (!entry) return;
      const reason = cancelReason.value.trim();
      if (target.mode === 'cancel' && !reason) return;
      result = await submission.submit((request) =>
        target.mode === 'confirm'
          ? confirmInventoryOrder(direction, entry.id, { version: entry.version }, request)
          : cancelInventoryOrder(direction, entry.id, { version: entry.version, reason }, request),
      );
    }
    finish(target.mode, result);
  }

  async function retry(): Promise<void> {
    const mode = intent.value?.mode;
    if (mode && mode !== 'detail') finish(mode, await submission.retry());
  }

  function finish(
    mode: OrderCompletion['mode'],
    result: InventoryCommandResultDto | undefined,
  ): void {
    if (!result || !isCurrent()) return;
    if (active.value)
      ElMessage.success(
        mode === 'confirm'
          ? '整单已确认，库存已更新。'
          : mode === 'cancel'
            ? '单据已取消。'
            : '草稿已保存。',
      );
    options.onDone({ mode, id: result.id });
  }

  async function close(): Promise<void> {
    if (await submission.confirmDiscard(dirty.value)) options.onClose();
  }

  return {
    active,
    loading,
    readError,
    order,
    correction,
    latestOrder,
    draft,
    cancelReason,
    locked,
    closeStatus,
    showErrors,
    canSubmit,
    submission,
    save,
    retry,
    close,
    load,
    adoptLatest,
  };
}
