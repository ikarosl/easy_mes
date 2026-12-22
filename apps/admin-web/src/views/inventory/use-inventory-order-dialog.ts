import { ElMessage } from 'element-plus';
import {
  computed,
  nextTick,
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
  shipmentPermissions,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import type {
  InventoryCommandResultDto,
  InventoryOrderDetailDto,
  ShipmentOptionDto,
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
  createShipmentOutbound,
  getInventoryOrder,
  linkShipment,
  listPurchaseInboundSources,
  listUnlinkedShipments,
  updateInventoryOrder,
  updatePurchaseInbound,
  updateShipmentOutbound,
} from '../../api/generated/inventory';
import { ApiRequestError } from '../../api/http';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import {
  draftFromOrder,
  inventoryDraftBody,
  newInventoryLine,
  shipmentOutboundDraftBody,
  shipmentOutboundUpdateBody,
  type InventoryDraft,
} from './inventory-draft';
import { inventoryOrderPermissions, inventoryOrderSources } from './inventory-navigation';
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
import { pendingOrderStatus } from './inventory-presentation';
import { inventoryReadError } from './use-inventory-list';
import { notifyPurchaseInboundChange } from './purchase-inbound-changes';

export type InventoryOrderAction = 'edit' | 'confirm' | 'cancel' | 'link';

export type InventoryOrderIntent =
  | { mode: 'create'; sourceType?: InventorySourceType; receiptLineId?: string }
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

// 刷新库存会更新候选批次的余额，不属于用户编辑。
function draftSnapshot(draft: InventoryDraft): string {
  return JSON.stringify(draft, (key, value: unknown) =>
    key === 'availableQuantity' ? undefined : value,
  );
}

export function inventoryOrderActions(
  direction: InventoryDirection,
  status: string,
  hasPermission: (permission: string) => boolean,
  sourceType?: InventorySourceType,
  shipment?: InventoryOrderDetailDto['shipmentOutbound'],
): InventoryOrderAction[] {
  if (sourceType === 'shipment' && status === 'completed') {
    return shipment && !shipment.shipmentId && hasPermission(shipmentPermissions.link)
      ? ['link']
      : [];
  }
  if (status !== pendingOrderStatus[direction] || sourceType === 'production_output') return [];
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
  const latestOrder = shallowRef<InventoryOrderDetailDto>();
  const draft = ref<InventoryDraft>();
  const purchaseDraft = ref<PurchaseInboundDraft>();
  const productionDraft = ref<ProductionStockDraft>();
  const shipmentToLink = shallowRef<ShipmentOptionDto>();
  const cancelReason = ref('');
  const showErrors = ref(false);
  let initialDraft = '';
  let disposed = false;
  let detailNeedsRefresh = false;
  const intent = computed(() => toValue(options.intent));
  const intentKey = computed(() => {
    const target = intent.value;
    if (!target) return '';
    if (target.mode === 'create')
      return [target.mode, target.sourceType, target.receiptLineId].join(':');
    return [target.mode, target.id, target.sourceType].join(':');
  });
  const isCurrent = () => {
    if (disposed || auth.sessionGeneration !== generation) return false;
    const target = intent.value;
    if (!target) return false;
    if (target.mode === 'create') {
      const permission = inventoryOrderPermissions(direction, target.sourceType).create;
      return !!permission && auth.hasPermission(permission);
    }
    const sourceType = target.sourceType ?? order.value?.sourceType;
    const sources = sourceType ? [sourceType] : inventoryOrderSources(kind, direction);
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
  // 重新查到库存或调整明细后，按当前行重新提示，不再显示上次保存时的余额。
  watch(
    () =>
      submission.rejectionCode.value === 'INSUFFICIENT_AVAILABLE_STOCK' && draft.value?.shipment
        ? draft.value.lines.map(({ batch, quantity }) => [
            batch?.id,
            batch?.availableQuantity,
            quantity,
          ])
        : undefined,
    (current, previous) => {
      if (current && previous) submission.reset();
    },
  );
  const dirty = computed(
    () =>
      Boolean(draft.value && initialDraft !== draftSnapshot(draft.value)) ||
      Boolean(purchaseDraft.value && initialDraft !== JSON.stringify(purchaseDraft.value)) ||
      Boolean(productionDraft.value && initialDraft !== JSON.stringify(productionDraft.value)) ||
      Boolean(shipmentToLink.value) ||
      Boolean(cancelReason.value.trim()),
  );
  const closeStatus = computed(() =>
    submission.submitting.value
      ? 'saving'
      : dirty.value || submission.unconfirmed.value
        ? 'dirty'
        : 'clean',
  );
  const actions = computed(() =>
    order.value
      ? inventoryOrderActions(
          direction,
          order.value.status,
          auth.hasPermission,
          order.value.sourceType,
          order.value.shipmentOutbound,
        )
      : [],
  );
  const submissionIntent = computed((): InventoryOrderIntent | undefined => {
    const target = intent.value;
    if (target?.mode === 'detail' && actions.value.includes('confirm')) {
      return { ...target, mode: 'confirm' };
    }
    return target;
  });
  const canSubmit = computed(() => {
    if (locked.value || readError.value || !isCurrent()) return false;
    const target = submissionIntent.value;
    if (!target || target.mode === 'detail') return false;
    if (target.mode === 'create')
      return Boolean(draft.value || purchaseDraft.value || productionDraft.value);
    return actions.value.includes(target.mode);
  });

  watch(
    intentKey,
    () => {
      reads.invalidate();
      submission.reset();
      order.value = undefined;
      latestOrder.value = undefined;
      readError.value = '';
      showErrors.value = false;
      cancelReason.value = '';
      initialDraft = '';
      detailNeedsRefresh = false;
      draft.value = undefined;
      purchaseDraft.value = undefined;
      productionDraft.value = undefined;
      shipmentToLink.value = undefined;
      const target = intent.value;
      if (
        target?.mode === 'create' &&
        target.sourceType &&
        isProductionStockSource(target.sourceType)
      ) {
        productionDraft.value = newProductionStockDraft();
        initialDraft = JSON.stringify(productionDraft.value);
      } else if (target?.mode === 'create' && target.sourceType === 'shipment') {
        setDraft({ reason: '', remark: '', shipment: {}, lines: [] });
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

  onActivated(async () => {
    active.value = true;
    // 嵌套缓存恢复时，等待读取请求的激活钩子执行完再加载到货来源。
    await nextTick();
    if (
      detailNeedsRefresh ||
      (!order.value &&
        !draft.value &&
        !purchaseDraft.value &&
        !productionDraft.value &&
        !readError.value &&
        !loading.value)
    )
      void load();
  });
  onDeactivated(() => (active.value = false));
  onScopeDispose(() => (disposed = true));

  function setDraft(value: InventoryDraft): void {
    draft.value = value;
    initialDraft = draftSnapshot(value);
  }

  function setPurchaseDraft(value: PurchaseInboundDraft): void {
    purchaseDraft.value = value;
    initialDraft = JSON.stringify(value);
  }

  function setOrderDraft(value: InventoryOrderDetailDto): void {
    if (value.sourceType === 'purchase') {
      setPurchaseDraft(purchaseInboundDraftFromOrder(value));
    } else {
      setDraft(draftFromOrder(value));
    }
  }

  async function load(reviewLatest = false): Promise<boolean> {
    const target = intent.value;
    if (!target || !reads.isActive() || !isCurrent()) return false;
    if (target.mode === 'create' && (target.sourceType !== 'purchase' || !target.receiptLineId))
      return false;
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
        if (!read.isCurrent()) return false;
        const source = data.items.find((item) => item.receiptLineId === target.receiptLineId);
        if (!source || source.isVoided) {
          readError.value = '找不到有效的到货行，请核对到货单。';
          return false;
        }
        setPurchaseDraft({ lines: [newPurchaseInboundLine(source)] });
        return true;
      }
      const { data } = await getInventoryOrder(direction, target.id, {
        signal: read.signal,
      });
      if (!read.isCurrent()) return false;
      if (
        data.id !== target.id ||
        data.kind !== kind ||
        data.direction !== direction ||
        !auth.hasPermission(inventoryOrderPermissions(data.direction, data.sourceType).view) ||
        (target.sourceType && data.sourceType !== target.sourceType)
      ) {
        throw new ApiRequestError('该单据不属于当前库存范围。', { status: 404 });
      }
      if (reviewLatest) {
        latestOrder.value = data;
      } else {
        order.value = data;
        detailNeedsRefresh = false;
        if (target.mode === 'edit' && data.status === pendingOrderStatus[direction])
          setOrderDraft(data);
      }
      return true;
    } catch (cause) {
      if (read.isCurrent()) readError.value = inventoryReadError(cause, '单据未加载，请重试。');
      return false;
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function refreshDetail(): Promise<boolean> {
    if (intent.value?.mode !== 'detail') return Promise.resolve(false);
    if (
      submission.rejectionCode.value === 'INSUFFICIENT_AVAILABLE_STOCK' &&
      order.value?.sourceType === 'shipment'
    )
      submission.reset();
    detailNeedsRefresh = true;
    return load();
  }

  async function refreshShipmentDraft(): Promise<void> {
    const shipment = draft.value?.shipment;
    const previous = shipment?.record;
    if (!shipment || !previous || !reads.isActive() || !isCurrent()) return;
    const read = reads.begin(() => isCurrent() && draft.value?.shipment === shipment);
    loading.value = true;
    try {
      const { data } = await listUnlinkedShipments(
        { taskId: previous.taskId, shipmentNo: previous.shipmentNo },
        { signal: read.signal },
      );
      if (!read.isCurrent()) return;
      shipment.record = data.items.find((item) => item.id === previous.id);
      submission.reset();
      if (!shipment.record) ElMessage.warning('原发货单已不在待关联列表中，请重新核对。');
    } catch (cause) {
      if (read.isCurrent())
        submission.failure.value = inventoryReadError(cause, '发货单未刷新，请重试。');
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function adoptLatest(): void {
    const latest = latestOrder.value;
    if (!latest || submission.submitting.value) return;
    order.value = latest;
    shipmentToLink.value = undefined;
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
    const target = submissionIntent.value;
    if (!target || target.mode === 'detail' || !canSubmit.value) return;
    showErrors.value = true;
    const entry = order.value;
    let result: InventoryCommandResultDto | undefined;
    const sourceType = entry?.sourceType ?? target.sourceType;
    const params = sourceType ? { sourceType } : undefined;
    if (target.mode === 'link') {
      const shipment = shipmentToLink.value;
      const outbound = entry?.shipmentOutbound;
      if (
        !shipment ||
        !entry ||
        !outbound ||
        shipment.taskId !== outbound.taskId ||
        shipment.productId !== outbound.productId ||
        shipment.quantity !== outbound.quantity
      )
        return;
      const body = {
        version: shipment.version,
        outboundId: entry.id,
        outboundVersion: entry.version,
      };
      result = await submission.submit((request) => linkShipment(shipment.id, body, request));
    } else if (target.mode === 'create' && sourceType === 'shipment') {
      const body = draft.value && shipmentOutboundDraftBody(draft.value);
      if (!body || (body.shipmentId && !auth.hasPermission(shipmentPermissions.link))) return;
      result = await submission.submit((request) => createShipmentOutbound(body, request));
    } else if (target.mode === 'edit' && sourceType === 'shipment') {
      if (!entry || !draft.value) return;
      const body = shipmentOutboundUpdateBody(draft.value, entry.version);
      if (!body) return;
      result = await submission.submit((request) =>
        updateShipmentOutbound(entry.id, body, request),
      );
    } else if (
      productionDraft.value &&
      target.mode === 'create' &&
      sourceType &&
      isProductionStockSource(sourceType)
    ) {
      const body = productionStockDraftBody(productionDraft.value, sourceType);
      if (!body) return;
      if (body.sourceType === 'production_issue') {
        result = await submission.submit((request) =>
          createProductionIssue({ ...body.head, lines: body.lines }, request),
        );
      } else {
        result = await submission.submit((request) =>
          createProductionReturn({ ...body.head, lines: body.lines }, request),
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
    } else if (target.mode === 'create' || target.mode === 'edit') {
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
      if (isProductionStockSource(entry.sourceType)) {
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
    if (
      !result &&
      target.mode === 'confirm' &&
      sourceType === 'shipment' &&
      submission.rejectionCode.value === 'INSUFFICIENT_AVAILABLE_STOCK'
    ) {
      if (active.value) ElMessage.warning('可用库存不足，本次未扣库存。请核对最新库存。');
      await refreshDetail();
    }
    finish(target.mode, result, sourceType);
  }

  async function retry(): Promise<void> {
    const target = submissionIntent.value;
    if (target && target.mode !== 'detail') {
      const sourceType = order.value?.sourceType ?? target.sourceType;
      finish(target.mode, await submission.retry(), sourceType);
    }
  }

  function finish(
    mode: OrderCompletion['mode'],
    result: InventoryCommandResultDto | undefined,
    sourceType?: InventorySourceType,
  ): void {
    if (!result || !isCurrent()) return;
    if (sourceType === 'purchase') {
      notifyPurchaseInboundChange([
        ...(order.value?.lines ?? []),
        ...(purchaseDraft.value?.lines ?? []),
      ]);
    }
    if (active.value)
      ElMessage.success(
        mode === 'confirm'
          ? '整单已确认，库存已更新。'
          : mode === 'cancel'
            ? '单据已取消。'
            : mode === 'link'
              ? '已关联发货单。'
              : sourceType === 'shipment'
                ? '发货出库草稿已保存，待确认，库存未扣减。'
                : '草稿已保存。',
      );
    options.onDone({
      mode,
      id: mode === 'link' && order.value ? order.value.id : result.id,
      sourceType,
    });
  }

  async function close(): Promise<void> {
    if (await submission.confirmDiscard(dirty.value)) options.onClose();
  }

  return {
    active,
    actions,
    submissionIntent,
    loading,
    readError,
    order,
    latestOrder,
    draft,
    purchaseDraft,
    productionDraft,
    shipmentToLink,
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
    refreshDetail,
    refreshShipmentDraft,
    adoptLatest,
  };
}
