<template>
  <RouteDialog
    :model-value="active && Boolean(intent)"
    :title="title"
    :width="dialogWidth"
    :body-class="productionDraft ? 'inline-compact-pagination' : undefined"
    :show-close="closeStatus !== 'saving'"
    :close-on-press-escape="closeStatus !== 'saving'"
    :before-close="() => void closeDialog()"
    @opened="focusDetail"
  >
    <div
      v-loading="loading"
      class="inventory-order-dialog"
    >
      <SubmissionNotice
        :message="submissionMessage"
        :conflict="submission.conflict.value"
        :unconfirmed="submission.unconfirmed.value"
        :retryable="submission.retryable.value"
        :busy="submission.submitting.value || loading"
        :can-refresh="Boolean(order || productionDraft || draft?.shipment?.record)"
        allow-discard
        @refresh="refreshForReview"
        @retry="retry"
        @discard="closeDialog"
      />
      <el-alert
        v-if="readError"
        type="error"
        :title="readError"
        :closable="false"
      >
        <el-button
          link
          type="primary"
          @click="load(submission.conflict.value)"
          >重试</el-button
        >
      </el-alert>
      <template v-if="latestOrder">
        <el-collapse>
          <el-collapse-item
            :title="`已读到最新单据 ${latestOrder.orderNo}，${orderStatusMeta(latestOrder.status).label}`"
          >
            <InventoryOrderDetails
              :order="latestOrder"
              :browse="false"
            />
          </el-collapse-item>
        </el-collapse>
        <el-button
          class="adopt-order"
          @click="adoptLatest"
          >采用最新单据</el-button
        >
      </template>
      <template v-if="productionDraft && draftSource">
        <InlineHint v-if="draftSource === 'production_issue'">
          按任务勾选整笔分配。确认出库后扣减库存。
        </InlineHint>
        <InlineHint v-else>
          请逐行选择已确认领料的来源。确认后实退数量记入原批次，补料可在任务中追加需求。
        </InlineHint>
        <ProductionStockDraftForm
          ref="productionForm"
          v-model="productionDraft"
          :source-type="draftSource"
          :active="active"
          :disabled="locked"
          :show-errors="showErrors"
        />
      </template>
      <template v-else-if="purchaseDraft">
        <InlineHint
          ><template v-if="showReceiptControls"
            >可直接选进行中的采购行。采购行已结束，请选对应的有效到货行。清空到货行后可改选采购行。</template
          ><template v-else
            >请选择进行中的采购行。采购行已结束且没有有效到货来源时，请采购员恢复该行后再确认。</template
          >同一批货可选本采购行已入库的批次。新建批次时，展开明细可选择库位，填写有效期至、参数和批次备注。</InlineHint
        >
        <PurchaseInboundDraftForm
          v-model="purchaseDraft"
          :active="active"
          :disabled="locked"
          :show-errors="showErrors"
        />
      </template>
      <template v-else-if="draft">
        <InlineHint v-if="draft.shipment && intent?.mode === 'edit'">
          每个批次只能填一行。可换批次、调整数量或填写备注。任务和发货单不能更换。<template
            v-if="order?.shipmentOutbound?.shipmentId"
            >出库量合计须与发货数量一致。</template
          >
        </InlineHint>
        <InlineHint v-else-if="draft.shipment">
          可选多个批次，每个批次只能填一行，出库量不能超过该批次的可用库存。保存草稿不预留库存，确认出库后才扣减。
        </InlineHint>
        <InlineHint v-else-if="direction === 'inbound'"
          ><template v-if="kind === 'material'">其他入库不能选采购批次。</template
          >新建批次时，展开明细可选择库位，填写有效期至、参数和批次备注。</InlineHint
        >
        <InlineHint v-else>有编辑权限时，确认前可修改草稿。确认整单时才会更新库存。</InlineHint>
        <InventoryDraftForm
          v-model="draft"
          :active="active"
          :kind="kind"
          :direction="direction"
          :disabled="locked"
          :show-errors="showErrors"
        />
      </template>
      <template v-else-if="order">
        <InlineHint
          v-if="shipmentIssue"
          tone="danger"
        >
          {{ shipmentIssue.message }}
          {{
            actions.includes('edit')
              ? '请点「编辑草稿」核对并调整明细。'
              : '请有编辑权限的仓管员调整草稿。'
          }}
          <el-button
            v-if="shipmentIssue.kind === 'shortage'"
            link
            type="primary"
            :disabled="locked"
            @click="refreshDetail()"
            >刷新库存</el-button
          >
        </InlineHint>
        <InlineHint
          v-else-if="duplicateConfirmation"
          tone="warning"
        >
          到货行 ID
          {{ duplicateConfirmation }} 在本单中重复，请先编辑草稿，移除重复行并核对本次实收总数。
        </InlineHint>
        <InlineHint
          v-else-if="
            submissionIntent?.mode === 'confirm' && order.status === pendingOrderStatus[direction]
          "
          tone="warning"
        >
          <template
            v-if="order.sourceType !== 'purchase' && order.sourceType !== 'production_issue'"
          >
            确认后，本单 {{ order.lineCount }} 条明细将一并入账。
          </template>
          {{ confirmHint }}
        </InlineHint>
        <InlineHint
          v-else-if="intent?.mode === 'cancel' && order.status === pendingOrderStatus[direction]"
          tone="warning"
        >
          <template v-if="order.sourceType !== 'production_issue'"
            >取消后，本单会保留为已取消记录。</template
          >
          {{ cancelHint }}
        </InlineHint>
        <InlineHint
          v-else-if="intent?.mode === 'link'"
          tone="warning"
        >
          {{
            actions.includes('link')
              ? '请核对任务、产品和数量。关联后不能解除关联或修改发货数量，不会重复扣减库存。'
              : '当前单据已无法关联，请核对发货单和出库状态。'
          }}
        </InlineHint>
        <InlineHint
          v-else-if="intent?.mode !== 'detail' && order.status !== pendingOrderStatus[direction]"
          tone="warning"
        >
          单据状态已更新，请核对当前状态。
        </InlineHint>
        <el-form
          v-if="intent?.mode === 'link' && actions.includes('link') && order.shipmentOutbound"
          label-position="top"
          :disabled="locked"
          @submit.prevent
        >
          <ShipmentOptionField
            v-model="shipmentToLink"
            :task-id="order.shipmentOutbound.taskId"
            :product-id="order.shipmentOutbound.productId"
            :quantity="order.shipmentOutbound.quantity"
            :show-errors="showErrors"
            :active="active && !locked"
            required
          />
        </el-form>
        <InventoryOrderDetails
          :filters="filters"
          v-show="!correctionLine"
          :show-corrections="showCorrections"
          ref="details"
          :order="order"
          :line-id="lineId"
          :browse="intent?.mode === 'detail' && !(submissionIntent?.mode === 'confirm' && locked)"
          @open-batch="(id, transactionId) => $emit('open-batch', id, transactionId)"
          @correct="openLineCorrections"
          @open-order="(target, location) => $emit('open-order', target, location)"
        />
        <InventoryLineCorrections
          v-if="correctionLine"
          :key="`${order.id}:${correctionLine.id}`"
          ref="lineCorrections"
          :order="order"
          :line="correctionLine"
          :active="active"
          @cancel="returnToOrder"
          :refreshing-order="loading"
          :order-read-failed="Boolean(readError)"
          :refresh-order="refreshDetail"
          @corrected="completeLineCorrection"
        />
        <el-form
          v-if="intent?.mode === 'cancel' && order.status === pendingOrderStatus[direction]"
          label-position="top"
          class="cancel-form"
          :disabled="locked"
          @submit.prevent
        >
          <el-form-item
            label="取消原因"
            required
            :error="showErrors && !cancelReason.trim() ? '请填写取消原因。' : undefined"
          >
            <el-input
              v-model="cancelReason"
              type="textarea"
              :rows="2"
              v-bind="textLimit(inventoryMaxLength.reason)"
              show-word-limit
            />
          </el-form-item>
        </el-form>
      </template>
    </div>
    <template #footer>
      <template v-if="correctionLine">
        <el-button
          :disabled="closeStatus === 'saving'"
          @click="lineCorrections?.cancelEditing()"
          >取消</el-button
        >
        <el-button
          type="primary"
          :disabled="lineCorrections?.locked"
          :loading="closeStatus === 'saving'"
          @click="lineCorrections?.submit()"
          >确认更正</el-button
        >
      </template>
      <el-button
        v-else
        :disabled="closeStatus === 'saving'"
        @click="closeDialog"
        >关闭</el-button
      >
      <template v-if="!correctionLine">
        <template v-if="intent?.mode === 'detail' && order">
          <el-button
            v-if="actions.includes('link')"
            type="primary"
            :disabled="locked"
            @click="$emit('act', 'link', order.id, order.sourceType)"
            >关联发货单</el-button
          >
          <el-button
            v-if="actions.includes('edit')"
            :disabled="locked"
            @click="$emit('act', 'edit', order.id, order.sourceType)"
            >编辑草稿</el-button
          >
          <el-button
            v-if="actions.includes('cancel')"
            :disabled="locked"
            @click="$emit('act', 'cancel', order.id, order.sourceType)"
            >{{ order.sourceType === 'production_issue' ? '取消领料单' : '取消单据' }}</el-button
          >
        </template>
        <el-button
          v-if="canSubmit || submission.submitting.value"
          :disabled="
            Boolean(
              duplicateConfirmation ||
              shipmentIssue ||
              (draft?.shipment && shipmentBatchIssue(draft.lines)),
            )
          "
          type="primary"
          :loading="submission.submitting.value"
          @click="save"
        >
          {{ primaryLabel }}
        </el-button>
      </template>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  inventoryMaxLength,
  isProductionStockSource,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import InlineHint from '../../components/InlineHint.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { showReceiptControls } from '../procurement/receipt-visibility';
import { shipmentRevision } from '../shipment-revision';
import InventoryDraftForm from './InventoryDraftForm.vue';
import InventoryLineCorrections from './InventoryLineCorrections.vue';
import InventoryOrderDetails from './InventoryOrderDetails.vue';
import PurchaseInboundDraftForm from './PurchaseInboundDraftForm.vue';
import ProductionStockDraftForm from './ProductionStockDraftForm.vue';
import ShipmentOptionField from './ShipmentOptionField.vue';
import { textLimit } from '../../text-limit';
import { shipmentBatchIssue } from './inventory-draft';
import { duplicateReceiptLineIds } from './purchase-inbound-draft';
import { notifyPurchaseInboundChange } from './purchase-inbound-changes';
import type { InboundFilters, OrderLocation } from './inventory-navigation';
import {
  inventoryDirectionLabels,
  inventoryOrderConfirmLabel,
  inventoryOrderTypeLabel,
  isPostedInventoryLine,
  orderStatusMeta,
  pendingOrderStatus,
} from './inventory-presentation';
import {
  useInventoryOrderDialog,
  type InventoryOrderAction,
  type InventoryOrderIntent,
  type OrderCompletion,
} from './use-inventory-order-dialog';

const props = defineProps<{
  intent?: InventoryOrderIntent;
  kind: InventoryItemKind;
  direction: InventoryDirection;
  lineId?: string;
  showCorrections?: boolean;
  filters?: InboundFilters;
}>();
const emit = defineEmits<{
  close: [];
  done: [result: OrderCompletion];
  act: [action: InventoryOrderAction, id: string, sourceType: InventorySourceType];
  'open-batch': [id: string, transactionId?: string];
  'open-order': [direction: InventoryDirection, order: OrderLocation];
  'line-corrected': [];
}>();
const directionLabel = inventoryDirectionLabels[props.direction];
const details = useTemplateRef('details');
const lineCorrections =
  useTemplateRef<InstanceType<typeof InventoryLineCorrections>>('lineCorrections');
const productionForm = useTemplateRef('productionForm');
const {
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
  closeStatus: orderCloseStatus,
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
} = useInventoryOrderDialog({
  intent: () => props.intent,
  kind: props.kind,
  direction: props.direction,
  onClose: () => emit('close'),
  onDone: (result) => emit('done', result),
});
const detailOrderId = computed(() =>
  props.intent?.mode === 'detail' ? props.intent.id : undefined,
);
const correctionId = shallowRef<string>();
const correctionLine = computed(() => {
  const detail = order.value;
  if (detail?.id !== detailOrderId.value || detail?.status !== 'completed') return;
  const line = detail.lines.find((item) => item.id === correctionId.value);
  return line && isPostedInventoryLine(line) ? line : undefined;
});
const closeStatus = computed<'saving' | 'dirty' | 'clean'>(
  () => lineCorrections.value?.closeStatus ?? orderCloseStatus.value,
);
let orderPosition:
  | {
      trigger: HTMLElement;
      body: Element | null;
      scrollTop: number;
      table: Element | null;
      scrollLeft: number;
    }
  | undefined;

watch([detailOrderId, () => props.lineId], () => {
  orderPosition = undefined;
  correctionId.value = undefined;
});
watch(shipmentRevision, () => {
  if (detailOrderId.value && order.value?.sourceType === 'shipment' && !locked.value) {
    void refreshDetail();
  }
});

const dialogWidth = computed(() => {
  if (correctionId.value) return 'min(660px, calc(100% - 24px))';
  if ((order.value?.sourceType ?? props.intent?.sourceType) === 'purchase') return '98%';
  return 'min(1100px, calc(100% - 24px))';
});
const title = computed(() => {
  const intent = submissionIntent.value;
  const suffix = order.value ? ` · ${order.value.orderNo}` : '';
  if (correctionId.value) return `数量更正${suffix}`;
  if (isPendingShipmentDetail.value) return `发货出库单详情 · 待确认${suffix}`;
  const sourceType =
    order.value?.sourceType ?? (intent && 'sourceType' in intent ? intent.sourceType : undefined);
  const label =
    sourceType && sourceType !== 'other'
      ? inventoryOrderTypeLabel(props.direction, sourceType)
      : directionLabel;
  switch (intent?.mode) {
    case 'create':
      return sourceType && sourceType !== 'other' ? `新建${label}单` : `新建其他${label}单`;
    case 'edit':
      return `编辑${label}单${suffix}`;
    case 'confirm':
      return sourceType === 'purchase'
        ? `确认${label}${suffix}`
        : `${inventoryOrderConfirmLabel(props.direction, sourceType)}${suffix}`;
    case 'cancel':
      return `取消${label}单${suffix}`;
    case 'link':
      return `关联发货单${suffix}`;
    default:
      return `${label}单详情${suffix}`;
  }
});
const primaryLabel = computed(() => {
  if (submissionIntent.value?.mode === 'confirm')
    return inventoryOrderConfirmLabel(
      props.direction,
      order.value?.sourceType ?? submissionIntent.value.sourceType,
    );
  if (props.intent?.mode === 'cancel') return '确认取消';
  if (props.intent?.mode === 'link') return '确认关联';
  return '保存草稿';
});
const draftSource = computed(() => {
  const source = props.intent?.mode === 'create' ? props.intent.sourceType : undefined;
  return source && isProductionStockSource(source) ? source : undefined;
});
const isProductionDocument = computed(() =>
  Boolean(order.value && isProductionStockSource(order.value.sourceType)),
);
const isPendingShipmentDetail = computed(
  () =>
    props.intent?.mode === 'detail' &&
    order.value?.sourceType === 'shipment' &&
    order.value.status === pendingOrderStatus.outbound,
);
const shipmentIssue = computed(() => {
  if (!isPendingShipmentDetail.value || !order.value) return;
  return shipmentBatchIssue(
    order.value.lines.map((line) => ({
      batch: line.batchId
        ? {
            id: line.batchId,
            code: line.batchCode ?? '',
            availableQuantity: line.availableQuantity,
          }
        : null,
      item: line,
      quantity: line.quantity,
    })),
  );
});
const duplicateConfirmation = computed(() => {
  const current = order.value;
  if (
    submissionIntent.value?.mode !== 'confirm' ||
    current?.sourceType !== 'purchase' ||
    current.status !== 'pending'
  )
    return;
  return [
    ...duplicateReceiptLineIds(current.lines.map((line) => line.procurementReceiptLineId)),
  ].join('、');
});
const submissionMessage = computed(() => {
  const message = submission.failure.value;
  if (
    showReceiptControls ||
    submissionIntent.value?.mode !== 'confirm' ||
    order.value?.sourceType !== 'purchase'
  )
    return message;
  // 接口同时给出两种处理办法，管理端只能请采购员恢复采购行。
  return message.replace(
    '请有编辑权限的人员补选有效到货行，或请采购员恢复该采购行后再确认。',
    '请采购员恢复该采购行后再确认。',
  );
});
const confirmHint = computed(() => {
  if (order.value?.sourceType === 'shipment')
    return order.value.shipmentOutbound?.shipmentId
      ? '请核对任务、发货单、库存批次和出库量。确认后扣减库存，不能取消、更正数量或解除关联。'
      : '请核对任务、库存批次和出库量。确认后扣减库存，不能取消或更正数量。';
  if (order.value?.sourceType === 'production_issue') {
    return order.value.lines.some((line) => line.productionSource?.workOrderId)
      ? '请核对任务、工单、库存批次和领料数量。确认后将扣减库存，任务不能换工单或解绑。'
      : '请核对任务、库存批次和领料数量。确认后将扣减库存。';
  }
  if (order.value?.sourceType === 'production_return')
    return '实退数量将计入原领料批次。仍需用料时，请在任务中追加需求。';
  if (props.direction === 'inbound') {
    if (order.value?.sourceType === 'purchase') {
      return '请核对入库来源和库存批次，入库后不能再修改或补选。';
    }
    return props.kind === 'material'
      ? '请核对库存批次。确认后不能更换批次或补选采购行，入库量填错可在原行更正。'
      : '请核对库存批次。确认后不能更换批次，入库量填错可在原行更正。';
  }
  return '需要调整时，请从原单明细发起数量更正。';
});
const cancelHint = computed(() => {
  if (order.value?.shipmentOutbound?.shipmentId) return '取消后解除发货单关联，库存不变。';
  if (isProductionDocument.value) {
    return props.direction === 'outbound'
      ? '仅在整单未发料时取消。已按单发料的，请确认领料出库。取消后，原任务仍保留预留。'
      : '本单占用的可退数量将释放。';
  }
  return '库存余额保持原数。';
});

function focusDetail(): void {
  if (lineCorrections.value) lineCorrections.value.focus();
  else void details.value?.locateLine();
}

async function openLineCorrections(lineId: string, event: MouseEvent): Promise<void> {
  if (event.currentTarget instanceof HTMLElement) {
    const trigger = event.currentTarget;
    const body = trigger.closest('.el-dialog__body');
    const table = trigger.closest('.el-scrollbar__wrap');
    orderPosition = {
      trigger,
      body,
      scrollTop: body?.scrollTop ?? 0,
      table,
      scrollLeft: table?.scrollLeft ?? 0,
    };
  }
  correctionId.value = lineId;
  await nextTick();
  if (orderPosition?.body) orderPosition.body.scrollTop = 0;
  lineCorrections.value?.focus();
}

async function returnToOrder(): Promise<void> {
  correctionId.value = undefined;
  await nextTick();
  if (orderPosition) {
    const { trigger, body, scrollTop, table, scrollLeft } = orderPosition;
    trigger.focus({ preventScroll: true });
    if (body) body.scrollTop = scrollTop;
    if (table) table.scrollLeft = scrollLeft;
    orderPosition = undefined;
  } else {
    await details.value?.locateLine();
  }
}

async function closeDialog(): Promise<void> {
  if (lineCorrections.value && !(await lineCorrections.value.confirmDiscard())) return;
  await close();
}

function completeLineCorrection(): void {
  if (correctionLine.value?.purchaseSource) notifyPurchaseInboundChange([correctionLine.value]);
  void refreshDetail();
  emit('line-corrected');
  void returnToOrder();
}

async function refreshForReview(): Promise<void> {
  if (productionDraft.value) {
    if (await productionForm.value?.refresh()) submission.reset();
  } else if (props.intent?.mode === 'create' && draft.value?.shipment) {
    await refreshShipmentDraft();
  } else {
    await load(true);
  }
}

defineExpose({ closeStatus });
</script>

<style scoped>
.inventory-order-dialog {
  min-height: 54px;
}
.inventory-order-dialog > * + * {
  margin-top: 12px;
}
.adopt-order {
  margin: 12px 0;
}
.cancel-form {
  margin-top: 16px;
}
</style>
