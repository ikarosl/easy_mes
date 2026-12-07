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
import {
  isProductionStockSource,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import type {
  InventoryCommandResultDto,
  InventoryLineDto,
  InventoryOrderDetailDto,
} from '../../api/generated/api.schemas';
import {
  cancelInventoryOrder,
  cancelProductionIssue,
  cancelProductionReturn,
  confirmInventoryOrder,
  confirmProductionIssue,
  confirmProductionReturn,
  createInventoryOrder,
  createProductionIssue,
  createProductionReturn,
  createPurchaseInbound,
  getInventoryOrder,
  listPurchaseInboundSources,
  updateInventoryOrder,
  updatePurchaseInbound,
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
import {
  inventoryOrderPermissions,
  inventoryOrderSources,
  type CorrectionLocation,
} from './inventory-navigation';
import {
  newProductionStockDraft,
  productionStockDraftBody,
  type ProductionStockDraft,
} from './production-stock-draft';
import {
  newPurchaseInboundLine,
  purchaseInboundDraftBody,
  purchaseInboundDraftFromOrder,
  type PurchaseInboundDraft,
} from './purchase-inbound-draft';
import { isProductionStockDocument, pendingOrderStatus } from './inventory-presentation';
import { inventoryReadError } from './use-inventory-list';

export type InventoryOrderAction = 'edit' | 'confirm' | 'cancel';

export type InventoryOrderIntent =
  | { mode: 'create'; sourceType?: InventorySourceType; receiptLineId?: string }
  | { mode: 'correction'; source: CorrectionLocation }
  | { mode: InventoryOrderAction | 'detail'; id: string; sourceType?: InventorySourceType };

export interface OrderCompletion {
  mode: Exclude<InventoryOrderIntent['mode'], 'detail'>;
  id: string;
  sourceType?: InventorySourceType;
}

const actionPermission = { edit: 'update', confirm: 'confirm', cancel: 'cancel' } as const;
const productionOrderCommands = {
  production_issue: { confirm: confirmProductionIssue, cancel: cancelProductionIssue },
  production_return: { confirm: confirmProductionReturn, cancel: cancelProductionReturn },
} as const;

export function inventoryOrderActions(
  direction: InventoryDirection,
  status: string,
  hasPermission: (permission: string) => boolean,
  sourceType?: InventorySourceType,
): InventoryOrderAction[] {
  if (status !== pendingOrderStatus[direction]) return [];
  const permissions = inventoryOrderPermissions(direction, sourceType);
  return (['edit', 'confirm', 'cancel'] as const).filter((action) => {
    const permission = permissions[actionPermission[action]];
    return permission !== undefined && hasPermission(permission);
  });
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
  const active = ref(true);
  const loading = ref(false);
  const readError = ref('');
  const order = shallowRef<InventoryOrderDetailDto>();
  const correction = shallowRef<{ order: InventoryOrderDetailDto; line: InventoryLineDto }>();
  const latestOrder = shallowRef<InventoryOrderDetailDto>();
  const draft = ref<InventoryDraft>();
  const purchaseDraft = ref<PurchaseInboundDraft>();
  const productionDraft = ref<ProductionStockDraft>();
  const cancelReason = ref('');
  const showErrors = ref(false);
  let initialDraft = '';
  let disposed = false;
  const intent = computed(() => toValue(options.intent));
  const intentKey = computed(() => {
    const target = intent.value;
    if (!target) return '';
    if (target.mode === 'create')
      return [target.mode, target.sourceType, target.receiptLineId].join(':');
    if (target.mode === 'correction')
      return `${target.mode}:${target.source.direction}:${target.source.orderId}:${target.source.lineId}`;
    return [target.mode, target.id, target.sourceType].join(':');
  });
  const isCurrent = () => {
    if (disposed || auth.sessionGeneration !== generation) return false;
    const target = intent.value;
    if (!target) return false;
    if (target.mode === 'create') {
      return auth.hasPermission(inventoryOrderPermissions(direction, target.sourceType).create);
    }
    if (target.mode === 'correction') {
      return (
        auth.hasPermission(inventoryOrderPermissions(direction, target.source.sourceType).create) &&
        auth.hasPermission(
          inventoryOrderPermissions(target.source.direction, target.source.sourceType).view,
        )
      );
    }
    const sourceType = target.sourceType ?? order.value?.sourceType;
    const sources = sourceType ? [sourceType] : inventoryOrderSources(kind);
    return sources.some((source) =>
      auth.hasPermission(inventoryOrderPermissions(direction, source).view),
    );
  };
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
      Boolean(purchaseDraft.value && initialDraft !== JSON.stringify(purchaseDraft.value)) ||
      Boolean(productionDraft.value && initialDraft !== JSON.stringify(productionDraft.value)) ||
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
    if (locked.value || readError.value || !isCurrent()) return false;
    const target = intent.value;
    if (!target || target.mode === 'detail') return false;
    if (target.mode === 'create' || target.mode === 'correction')
      return Boolean(draft.value || purchaseDraft.value || productionDraft.value);
    return Boolean(
      order.value &&
      inventoryOrderActions(
        direction,
        order.value.status,
        auth.hasPermission,
        order.value.sourceType,
      ).includes(target.mode),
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
      purchaseDraft.value = undefined;
      productionDraft.value = undefined;
      const target = intent.value;
      if (
        target?.mode === 'create' &&
        target.sourceType &&
        isProductionStockSource(target.sourceType)
      ) {
        productionDraft.value = newProductionStockDraft();
        initialDraft = JSON.stringify(productionDraft.value);
      } else if (target?.mode === 'create' && target.sourceType !== 'purchase') {
        setDraft({ reason: '', remark: '', lines: [newInventoryLine(direction)] });
      } else if (target?.mode === 'create' && !target.receiptLineId) {
        setPurchaseDraft({ lines: [newPurchaseInboundLine()] });
      } else if (target) {
        void load();
      }
    },
    { immediate: true },
  );

  onActivated(() => {
    active.value = true;
    if (
      !order.value &&
      !draft.value &&
      !purchaseDraft.value &&
      !productionDraft.value &&
      !readError.value &&
      !loading.value
    )
      void load();
  });
  onDeactivated(() => (active.value = false));
  onScopeDispose(() => (disposed = true));

  function setDraft(value: InventoryDraft): void {
    draft.value = value;
    initialDraft = JSON.stringify(value);
  }

  function setPurchaseDraft(value: PurchaseInboundDraft): void {
    purchaseDraft.value = value;
    initialDraft = JSON.stringify(value);
  }

  function setOrderDraft(value: InventoryOrderDetailDto): void {
    if (
      value.sourceType === 'purchase' &&
      value.lines.every((line) => !line.correctsTransactionId)
    ) {
      setPurchaseDraft(purchaseInboundDraftFromOrder(value));
    } else {
      setDraft(draftFromOrder(value));
    }
  }

  async function load(reviewLatest = false): Promise<void> {
    const target = intent.value;
    if (!target || !reads.isActive() || !isCurrent()) return;
    if (target.mode === 'create' && (target.sourceType !== 'purchase' || !target.receiptLineId))
      return;
    const key = intentKey.value;
    const read = reads.begin(() => isCurrent() && intentKey.value === key);
    loading.value = true;
    readError.value = '';
    try {
      if (target.mode === 'create') {
        const { data } = await listPurchaseInboundSources(
          { receiptLineId: target.receiptLineId, page: 1, pageSize: 1 },
          { signal: read.signal },
        );
        if (!read.isCurrent()) return;
        const source = data.items.find((item) => item.receiptLineId === target.receiptLineId);
        if (!source || source.isVoided) {
          readError.value = '找不到有效的到货行，请核对到货单。';
          return;
        }
        setPurchaseDraft({ lines: [newPurchaseInboundLine(source)] });
        return;
      }
      const source = target.mode === 'correction' ? target.source : undefined;
      const id = target.mode === 'correction' ? target.source.orderId : target.id;
      const { data } = await getInventoryOrder(source?.direction ?? direction, id, {
        signal: read.signal,
      });
      if (!read.isCurrent()) return;
      const expectedSource = target.mode === 'correction' ? source?.sourceType : target.sourceType;
      if (
        data.id !== id ||
        data.kind !== kind ||
        data.direction !== (source?.direction ?? direction) ||
        !auth.hasPermission(inventoryOrderPermissions(data.direction, data.sourceType).view) ||
        (expectedSource && data.sourceType !== expectedSource)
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
          setOrderDraft(data);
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
      setOrderDraft(latest);
    else {
      draft.value = undefined;
      purchaseDraft.value = undefined;
    }
  }

  async function save(): Promise<void> {
    const target = intent.value;
    if (!target || target.mode === 'detail' || !canSubmit.value) return;
    showErrors.value = true;
    const entry = order.value;
    let result: InventoryCommandResultDto | undefined;
    const sourceType =
      target.mode === 'correction'
        ? target.source.sourceType
        : (entry?.sourceType ?? target.sourceType);
    const params = sourceType ? { sourceType } : undefined;
    if (productionDraft.value && target.mode === 'create') {
      const body = productionStockDraftBody(productionDraft.value);
      if (!body) return;
      const { lines, ...head } = body;
      if (sourceType === 'production_issue') {
        const issueLines = lines.map(({ id, quantity }) => ({ allocationId: id, quantity }));
        result = await submission.submit((request) =>
          createProductionIssue({ ...head, lines: issueLines }, request),
        );
      } else if (sourceType === 'production_return') {
        const returnLines = lines.map(({ id, quantity }) => ({
          originalIssueDetailId: id,
          quantity,
        }));
        result = await submission.submit((request) =>
          createProductionReturn({ ...head, lines: returnLines }, request),
        );
      }
    } else if (purchaseDraft.value) {
      const body = purchaseInboundDraftBody(purchaseDraft.value);
      if (!body) return;
      if (target.mode === 'edit' && entry) {
        result = await submission.submit((request) =>
          updatePurchaseInbound(entry.id, { ...body, version: entry.version }, request),
        );
      } else if (target.mode === 'create') {
        result = await submission.submit((request) => createPurchaseInbound(body, request));
      }
    } else if (target.mode === 'create' || target.mode === 'correction' || target.mode === 'edit') {
      const body = draft.value && inventoryDraftBody(draft.value, kind, direction);
      if (!body) return;
      if (target.mode === 'edit') {
        if (!entry) return;
        result = await submission.submit((request) =>
          updateInventoryOrder(
            direction,
            entry.id,
            { ...body, version: entry.version },
            params,
            request,
          ),
        );
      } else {
        result = await submission.submit((request) =>
          createInventoryOrder(direction, { ...body, kind }, params, request),
        );
      }
    } else {
      if (!entry) return;
      const reason = cancelReason.value.trim();
      if (target.mode === 'cancel' && !reason) return;
      const version = { version: entry.version };
      if (isProductionStockSource(entry.sourceType) && isProductionStockDocument(entry)) {
        const commands = productionOrderCommands[entry.sourceType];
        result = await submission.submit((request) =>
          target.mode === 'confirm'
            ? commands.confirm(entry.id, version, request)
            : commands.cancel(entry.id, { ...version, reason }, request),
        );
      } else {
        result = await submission.submit((request) =>
          target.mode === 'confirm'
            ? confirmInventoryOrder(direction, entry.id, version, params, request)
            : cancelInventoryOrder(direction, entry.id, { ...version, reason }, params, request),
        );
      }
    }
    finish(target.mode, result, sourceType);
  }

  async function retry(): Promise<void> {
    const target = intent.value;
    if (target && target.mode !== 'detail') {
      const sourceType =
        target.mode === 'correction'
          ? target.source.sourceType
          : (order.value?.sourceType ?? target.sourceType);
      finish(target.mode, await submission.retry(), sourceType);
    }
  }

  function finish(
    mode: OrderCompletion['mode'],
    result: InventoryCommandResultDto | undefined,
    sourceType?: InventorySourceType,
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
    options.onDone({ mode, id: result.id, sourceType });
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
    purchaseDraft,
    productionDraft,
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
