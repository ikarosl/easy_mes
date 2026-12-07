<template>
  <RouteDialog
    :model-value="active && Boolean(intent)"
    :title="title"
    width="min(1100px, calc(100% - 24px))"
    :show-close="!submission.submitting.value"
    :close-on-press-escape="!submission.submitting.value"
    :before-close="() => void close()"
    @opened="details?.locateLine()"
  >
    <div
      v-loading="loading"
      class="inventory-order-dialog"
    >
      <SubmissionNotice
        :message="submission.failure.value"
        :conflict="submission.conflict.value"
        :unconfirmed="submission.unconfirmed.value"
        :retryable="submission.retryable.value"
        :busy="submission.submitting.value || loading"
        :can-refresh="Boolean(order || productionDraft)"
        allow-discard
        @refresh="refreshForReview"
        @retry="retry"
        @discard="close"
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
      <InlineHint v-if="correction">
        原单 {{ correction.order.orderNo }} 第 {{ correction.line.lineNo }} 行，
        {{ inventoryDirectionLabels[correction.order.direction] }}
        {{ formatInventoryQuantity(correction.line.quantity) }} {{ correction.line.unit }}。
      </InlineHint>
      <template v-if="productionDraft && draftSource">
        <InlineHint v-if="draftSource === 'production_issue'">
          按任务选择已分配批次，可按实领数量分次办理。确认出库后扣减库存。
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
        <InlineHint>按本次实收填写。单据确认后，每行生成一个库存批次。</InlineHint>
        <PurchaseInboundDraftForm
          v-model="purchaseDraft"
          :active="active"
          :allow-sources="intent?.mode === 'create' && !intent.receiptLineId"
          :disabled="locked"
          :show-errors="showErrors"
        />
      </template>
      <template v-else-if="draft">
        <InlineHint>草稿保存后可继续编辑。确认整单时才会更新库存。</InlineHint>
        <InventoryDraftForm
          v-model="draft"
          :kind="kind"
          :direction="direction"
          :correction="intent?.mode === 'correction'"
          :disabled="locked"
          :show-errors="showErrors"
        />
      </template>
      <template v-else-if="order">
        <InlineHint
          v-if="intent?.mode === 'confirm' && order.status === pendingOrderStatus[direction]"
          tone="warning"
        >
          确认后，本单
          {{ order.lineCount }} 条明细将一并入账。{{ confirmHint }}
        </InlineHint>
        <InlineHint
          v-else-if="intent?.mode === 'cancel' && order.status === pendingOrderStatus[direction]"
          tone="warning"
        >
          取消后，本单会保留为已取消记录。{{ cancelHint }}
        </InlineHint>
        <InlineHint
          v-else-if="intent?.mode !== 'detail' && order.status !== pendingOrderStatus[direction]"
          tone="warning"
        >
          单据状态已更新，请核对当前状态。
        </InlineHint>
        <InventoryOrderDetails
          ref="details"
          :order="order"
          :line-id="lineId"
          :browse="intent?.mode === 'detail'"
          @open-batch="
            (id, transactionId, correctsTransactionId) =>
              $emit('open-batch', id, transactionId, correctsTransactionId)
          "
          @open-correction="(target, source) => $emit('open-correction', target, source)"
          @open-order="(target, location) => $emit('open-order', target, location)"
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
              :maxlength="inventoryTextLimit"
              show-word-limit
            />
          </el-form-item>
        </el-form>
      </template>
    </div>
    <template #footer>
      <el-button
        :disabled="submission.submitting.value"
        @click="close"
        >关闭</el-button
      >
      <template v-if="intent?.mode === 'detail' && order">
        <el-button
          v-for="action in inventoryOrderActions(
            direction,
            order.status,
            auth.hasPermission,
            order.sourceType,
          )"
          :key="action"
          :type="action === 'confirm' ? 'primary' : undefined"
          @click="$emit('act', action, order.id, order.sourceType)"
          >{{ actionLabel(action, order.sourceType) }}</el-button
        >
      </template>
      <el-button
        v-else-if="canSubmit || submission.submitting.value"
        type="primary"
        :loading="submission.submitting.value"
        @click="save"
      >
        {{ primaryLabel }}
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  isProductionStockSource,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { computed, useTemplateRef } from 'vue';
import InlineHint from '../../components/InlineHint.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useAuthStore } from '../../stores/auth';
import InventoryDraftForm from './InventoryDraftForm.vue';
import InventoryOrderDetails from './InventoryOrderDetails.vue';
import PurchaseInboundDraftForm from './PurchaseInboundDraftForm.vue';
import ProductionStockDraftForm from './ProductionStockDraftForm.vue';
import { inventoryTextLimit } from './inventory-draft';
import type { CorrectionLocation, OrderLocation } from './inventory-navigation';
import {
  correctionLabel,
  formatInventoryQuantity,
  inventoryDirectionLabels,
  inventoryOrderConfirmLabel,
  inventoryOrderTypeLabel,
  isProductionStockDocument,
  orderStatusMeta,
  pendingOrderStatus,
} from './inventory-presentation';
import {
  inventoryOrderActions,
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
}>();
const emit = defineEmits<{
  close: [];
  done: [result: OrderCompletion];
  act: [action: InventoryOrderAction, id: string, sourceType: InventorySourceType];
  'open-batch': [id: string, transactionId?: string, correctsTransactionId?: string];
  'open-correction': [direction: InventoryDirection, source: CorrectionLocation];
  'open-order': [direction: InventoryDirection, order: OrderLocation];
}>();
const auth = useAuthStore();
const directionLabel = inventoryDirectionLabels[props.direction];
const details = useTemplateRef('details');
const productionForm = useTemplateRef('productionForm');
const {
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
} = useInventoryOrderDialog({
  intent: () => props.intent,
  kind: props.kind,
  direction: props.direction,
  onClose: () => emit('close'),
  onDone: (result) => emit('done', result),
});
const title = computed(() => {
  const intent = props.intent;
  const suffix = order.value ? ` · ${order.value.orderNo}` : '';
  const sourceType =
    order.value?.sourceType ?? (intent && 'sourceType' in intent ? intent.sourceType : undefined);
  const label =
    sourceType && sourceType !== 'other'
      ? inventoryOrderTypeLabel(props.direction, sourceType)
      : directionLabel;
  switch (intent?.mode) {
    case 'create':
      return sourceType && sourceType !== 'other' ? `新建${label}单` : `新建其他${label}单`;
    case 'correction':
      return `${correctionLabel(props.direction, intent.source.direction)}明细`;
    case 'edit':
      return `编辑${label}单${suffix}`;
    case 'confirm':
      return sourceType === 'purchase'
        ? `确认${label}${suffix}`
        : `${inventoryOrderConfirmLabel(props.direction, sourceType)}${suffix}`;
    case 'cancel':
      return `取消${label}单${suffix}`;
    default:
      return `${label}单详情${suffix}`;
  }
});
const primaryLabel = computed(() => {
  if (props.intent?.mode === 'confirm')
    return inventoryOrderConfirmLabel(
      props.direction,
      order.value?.sourceType ?? props.intent.sourceType,
    );
  if (props.intent?.mode === 'cancel') return '确认取消';
  return '保存草稿';
});
const draftSource = computed(() => {
  const source = props.intent?.mode === 'create' ? props.intent.sourceType : undefined;
  return source && isProductionStockSource(source) ? source : undefined;
});
const isProductionDocument = computed(() =>
  Boolean(order.value && isProductionStockDocument(order.value)),
);
const confirmHint = computed(() => {
  if (isProductionDocument.value) {
    return props.direction === 'outbound'
      ? '确认后将扣减各批次库存，并记录对应任务的实领数量。'
      : '实退数量将计入原领料批次。仍需用料时，请在任务中追加需求。';
  }
  return '需要调整时，请从原单明细发起数量更正。';
});
const cancelHint = computed(() => {
  if (isProductionDocument.value) {
    return props.direction === 'outbound'
      ? '本单占用的制单数量可再次用于领料。'
      : '本单占用的可退数量将释放。';
  }
  return '库存余额保持原数。';
});

function actionLabel(action: InventoryOrderAction, sourceType: InventorySourceType): string {
  if (action === 'confirm') return inventoryOrderConfirmLabel(props.direction, sourceType);
  return action === 'edit' ? '编辑' : '取消';
}

async function refreshForReview(): Promise<void> {
  if (productionDraft.value) {
    if (await productionForm.value?.refresh()) submission.reset();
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
