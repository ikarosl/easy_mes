<template>
  <div class="inventory-order-details">
    <el-descriptions
      :column="2"
      :label-width="100"
      border
    >
      <el-descriptions-item label="单号">{{ order.orderNo }}</el-descriptions-item>
      <el-descriptions-item label="状态">
        <el-tag :type="orderStatusMeta(order.status).type">{{
          orderStatusMeta(order.status).label
        }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="业务类型">
        {{ inventoryOrderTypeLabel(order.direction, order.sourceType) }}
      </el-descriptions-item>
      <el-descriptions-item label="有效明细">{{ order.lineCount }} 条</el-descriptions-item>
      <el-descriptions-item label="制单时间">{{
        formatInventoryTime(order.createdAt)
      }}</el-descriptions-item>
      <el-descriptions-item label="确认时间">{{
        formatInventoryTime(order.confirmedAt)
      }}</el-descriptions-item>
      <template v-if="order.shipmentOutbound">
        <el-descriptions-item label="生产任务">
          <RouterLink
            v-if="canBrowseTasks"
            :to="{ name: 'production-tasks', query: { taskId: order.shipmentOutbound.taskId } }"
            class="text-action"
            >{{ order.shipmentOutbound.taskNo }}</RouterLink
          >
          <span v-else>{{ order.shipmentOutbound.taskNo }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="出库量">
          {{ formatInventoryQuantity(order.shipmentOutbound.quantity) }}
          {{ order.shipmentOutbound.unit }}
        </el-descriptions-item>
        <el-descriptions-item label="发货单">
          {{ order.shipmentOutbound.shipmentNo || (order.status === 'cancelled' ? '—' : '待关联') }}
        </el-descriptions-item>
        <el-descriptions-item label="关联时间">
          {{ formatInventoryTime(order.shipmentOutbound.linkedAt) }}
        </el-descriptions-item>
      </template>
      <el-descriptions-item
        v-else
        label="办理原因"
        :span="2"
        >{{ order.reason || '—' }}</el-descriptions-item
      >
      <el-descriptions-item
        v-if="order.remark"
        label="单据备注"
        :span="2"
        >{{ order.remark }}</el-descriptions-item
      >
      <template v-if="order.status === 'cancelled'">
        <el-descriptions-item label="取消时间">{{
          formatInventoryTime(order.cancelledAt)
        }}</el-descriptions-item>
        <el-descriptions-item label="取消原因">{{
          order.cancelReason || '—'
        }}</el-descriptions-item>
      </template>
    </el-descriptions>
    <el-table
      ref="detailsTable"
      class="order-lines"
      :class="{ 'purchase-details': showPurchaseColumns }"
      :data="order.lines"
      row-key="id"
      :row-class-name="rowClass"
      empty-text="暂无有效明细"
    >
      <el-table-column
        label="ID"
        prop="id"
        :width="showPurchaseColumns ? 60 : 80"
        show-overflow-tooltip
      />
      <el-table-column
        :label="inventoryItemKindLabels[order.kind]"
        :min-width="showPurchaseColumns ? 108 : 150"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.name }}
          <div class="secondary-cell">{{ row.code }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="showReceiptColumn"
        label="到货单"
        min-width="140"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <template v-if="row.source">
            <RouterLink
              v-if="canBrowseReceipts"
              :to="receiptLocation(row)"
              class="source-link"
              >{{ row.source.receiptNo }} · {{ row.source.receiptLineId }}</RouterLink
            >
            <span v-else>{{ row.source.receiptNo }} · {{ row.source.receiptLineId }}</span>
            <span
              v-if="row.source.isVoided"
              class="secondary-cell"
            >
              · 已作废</span
            >
          </template>
          <span v-else>{{ row.procurementReceiptLineId ?? '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="showPurchaseColumns"
        label="采购单"
        min-width="134"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <template v-if="row.purchaseSource">
            <RouterLink
              v-if="canBrowsePurchases"
              :to="purchaseLocation(row)"
              class="source-link"
              >{{ row.purchaseSource.purchaseNo }} ·
              {{ row.purchaseSource.purchaseOrderLineId }}</RouterLink
            >
            <span v-else
              >{{ row.purchaseSource.purchaseNo }} ·
              {{ row.purchaseSource.purchaseOrderLineId }}</span
            >
          </template>
          <span v-else>{{ row.purchaseOrderLineId ?? '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="showPurchaseColumns"
        label="供应商"
        min-width="96"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.purchaseSource?.supplierName || '—' }}</template>
      </el-table-column>
      <el-table-column
        v-if="order.sourceType === 'production_output'"
        label="产出编号 / 来源"
        min-width="175"
      >
        <template #default="{ row }">
          <template v-if="row.outputSource">
            <strong>{{ productionOutputNo(row.outputSource.outputId) }}</strong>
            <div>{{ row.outputSource.cardNo || '手动登记' }}</div>
            <div
              v-if="row.outputSource.remark"
              class="output-remark"
            >
              {{ row.outputSource.remark }}
            </div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="order.sourceType === 'production_output'"
        label="任务号"
        min-width="157"
      >
        <template #default="{ row }">
          <RouterLink
            v-if="canBrowseTasks && row.outputSource"
            :to="{ name: 'production-tasks', query: { taskId: row.outputSource.taskId } }"
            class="source-link"
            >{{ row.outputSource.taskNo }}</RouterLink
          >
          <span v-else>{{ row.outputSource?.taskNo || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="isProductionStockSource(order.sourceType)"
        label="任务来源"
        min-width="157"
      >
        <template #default="{ row }">
          <template v-if="row.productionSource">
            <RouterLink
              v-if="canBrowseTasks"
              :to="{ name: 'production-tasks', query: { taskId: row.productionSource.taskId } }"
              class="source-link"
              >{{ row.productionSource.taskNo }}</RouterLink
            >
            <span v-else>{{ row.productionSource.taskNo }}</span>
            <div class="secondary-cell">
              <RouterLink
                v-if="canBrowseWorkOrders && row.productionSource.workOrderId"
                :to="{
                  name: 'production-orders',
                  query: { workOrderId: row.productionSource.workOrderId },
                }"
                class="source-link"
                >{{ row.productionSource.workOrderNo }}</RouterLink
              >
              <span v-else>{{ row.productionSource.workOrderNo || '独立任务' }}</span>
            </div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="order.sourceType === 'production_return'"
        label="原领料单"
        min-width="167"
      >
        <template #default="{ row }">
          <template v-if="row.productionSource">
            <el-button
              v-if="canBrowseIssue"
              link
              type="primary"
              @click="openOriginalIssue(row)"
              >{{ row.productionSource.issueOrderNo }}</el-button
            >
            <span v-else>{{ row.productionSource.issueOrderNo }}</span>
            <div class="secondary-cell">明细 ID {{ row.productionSource.issueDetailId }}</div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        label="库存批次"
        :min-width="showPurchaseColumns ? 126 : 142"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <el-button
            v-if="canBrowseStock && row.batchCode && row.batchId"
            link
            type="primary"
            @click="$emit('open-batch', row.batchId, row.transactionId ?? undefined)"
          >
            {{ row.batchCode }}
          </el-button>
          <span v-else>{{ row.batchCode || pendingBatchLabel(row) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="showInboundDetails"
        label="实际入库时间"
        :min-width="showPurchaseColumns ? 98 : 162"
      >
        <template #default="{ row }">{{
          row.receivedAt ? formatInventoryTime(row.receivedAt) : '—'
        }}</template>
      </el-table-column>
      <el-table-column
        v-if="order.sourceType === 'shipment' && order.status === 'pending_picking'"
        label="可用库存"
        min-width="120"
        align="right"
      >
        <template #default="{ row }">
          <span v-if="row.availableQuantity != null"
            >{{ formatInventoryQuantity(row.availableQuantity) }} {{ row.unit }}</span
          >
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="!completed || (order.direction === 'outbound' && order.sourceType !== 'shipment')"
        :label="completed ? '首次' + quantityLabel : '本次数量'"
        :min-width="showPurchaseColumns ? 76 : 123"
        align="right"
      >
        <template #default="{ row }"
          >{{ formatInventoryQuantity(row.quantity) }} {{ row.unit }}</template
        >
      </el-table-column>
      <el-table-column
        v-if="completed"
        :label="quantityLabel"
        :min-width="showPurchaseColumns ? 76 : 125"
        align="right"
      >
        <template #default="{ row }">
          <template v-if="row.effectiveQuantity != null">
            {{ formatInventoryQuantity(row.effectiveQuantity) }} {{ row.unit }}
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="
          order.sourceType === 'production_return' ||
          (order.sourceType === 'production_issue' && completed)
        "
        label="原领料数量"
        min-width="139"
        align="right"
      >
        <template #default="{ row }">
          <template v-if="row.productionSource?.issuedQuantity != null">
            <div>
              原领 {{ formatInventoryQuantity(row.productionSource.issuedQuantity) }} {{ row.unit }}
            </div>
            <div v-if="row.productionSource.returnedQuantity != null">
              已退 {{ formatInventoryQuantity(row.productionSource.returnedQuantity) }}
              {{ row.unit }}
            </div>
            <div v-if="row.productionSource.netIssuedQuantity != null">
              净领 {{ formatInventoryQuantity(row.productionSource.netIssuedQuantity) }}
              {{ row.unit }}
            </div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <template v-if="showInboundDetails && !completed">
        <el-table-column
          label="有效期至"
          width="112"
        >
          <template #default="{ row }">{{ row.expiresOn || '—' }}</template>
        </el-table-column>
        <el-table-column
          label="库位"
          min-width="105"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.storageLocation || '—' }}</template>
        </el-table-column>
        <el-table-column
          label="参数"
          min-width="110"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.batchParameter || '—' }}</template>
        </el-table-column>
        <el-table-column
          label="批次备注"
          min-width="130"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.batchRemark || '—' }}</template>
        </el-table-column>
      </template>
      <el-table-column
        v-if="showRemarkColumn"
        label="备注"
        min-width="122"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.remark || '—' }}</template>
      </el-table-column>
      <el-table-column
        v-if="showCorrectionActions"
        label="操作"
        fixed="right"
        :width="canStartCorrection ? 126 : 72"
      >
        <template #default="{ row }">
          <div
            v-if="isPostedInventoryLine(row)"
            class="inline-actions"
          >
            <el-button
              link
              type="primary"
              :aria-label="`明细行 ID ${row.id} 更正记录`"
              @click="historyLine = row"
              >历史</el-button
            >
            <el-button
              v-if="canStartCorrection"
              link
              type="primary"
              :aria-label="`明细行 ID ${row.id} 发起更正`"
              @click="$emit('correct', row.id, $event)"
              >更正</el-button
            >
          </div>
        </template>
      </el-table-column>
    </el-table>
    <InventoryLineHistory
      v-if="showCorrectionActions"
      v-model="historyLine"
      :order="order"
    />
  </div>
</template>

<script setup lang="ts">
import { productionOutputNo } from '@mes/contracts/production';
import {
  inventoryDirections,
  inventoryItemKindLabels,
  inventoryViewPermissions,
  isProductionStockSource,
  productionIssuePermissions,
  type InventoryDirection,
} from '@mes/contracts/inventory';
import { purchaseOrderPermissions, receiptPermissions } from '@mes/contracts/procurement';
import { taskPermissions, workOrderPermissions } from '@mes/contracts/production';
import { computed, nextTick, onMounted, shallowRef, useTemplateRef, watch } from 'vue';
import type { TableInstance } from 'element-plus';
import { RouterLink } from 'vue-router';
import type { InventoryLineDto, InventoryOrderDetailDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';
import { showReceiptControls } from '../procurement/receipt-visibility';
import InventoryLineHistory from './InventoryLineHistory.vue';
import {
  canCorrectInventoryMovement,
  type InboundFilters,
  type OrderLocation,
} from './inventory-navigation';
import {
  formatInventoryQuantity,
  formatInventoryTime,
  inventoryDirectionLabels,
  inventoryOrderTypeLabel,
  isPostedInventoryLine,
  orderStatusMeta,
} from './inventory-presentation';

const props = defineProps<{
  order: InventoryOrderDetailDto;
  lineId?: string;
  browse: boolean;
  filters?: InboundFilters;
  showCorrections?: boolean;
}>();
const emit = defineEmits<{
  'open-batch': [id: string, transactionId?: string];
  correct: [lineId: string, event: MouseEvent];
  'open-order': [direction: InventoryDirection, order: OrderLocation];
}>();
const auth = useAuthStore();
const showCorrectionActions = computed(
  () =>
    props.browse &&
    props.order.status === 'completed' &&
    props.order.sourceType !== 'production_output' &&
    props.order.sourceType !== 'shipment',
);
const historyLine = shallowRef<InventoryLineDto>();
watch(
  [() => props.order.id, () => props.lineId, () => props.showCorrections],
  () => {
    historyLine.value =
      showCorrectionActions.value && props.showCorrections
        ? props.order.lines.find((line) => line.id === props.lineId && isPostedInventoryLine(line))
        : undefined;
  },
  { immediate: true },
);
const detailsTable = useTemplateRef<TableInstance>('detailsTable');
const canBrowseStock = computed(
  () => props.browse && inventoryViewPermissions[props.order.kind].some(auth.hasPermission),
);
const canBrowsePurchases = computed(
  () => props.browse && auth.hasPermission(purchaseOrderPermissions.view),
);
const canBrowseReceipts = computed(
  () => showReceiptControls && props.browse && auth.hasPermission(receiptPermissions.view),
);
const canBrowseTasks = computed(() => props.browse && auth.hasPermission(taskPermissions.view));
const canBrowseWorkOrders = computed(
  () => props.browse && auth.hasPermission(workOrderPermissions.view),
);
const canBrowseIssue = computed(
  () => props.browse && auth.hasPermission(productionIssuePermissions.view),
);
const showPurchaseColumns = computed(
  () => props.order.direction === 'inbound' && props.order.sourceType === 'purchase',
);
const showReceiptColumn = computed(
  () =>
    showPurchaseColumns.value &&
    (showReceiptControls ||
      props.order.lines.some((line) => line.source || line.procurementReceiptLineId)),
);
const showInboundDetails = computed(
  () => props.order.direction === 'inbound' && props.order.sourceType !== 'production_return',
);
const showRemarkColumn = computed(() => props.order.lines.some((line) => line.remark?.trim()));
const completed = computed(() => props.order.status === 'completed');
const quantityLabel = computed(() => inventoryDirectionLabels[props.order.direction] + '量');
const canStartCorrection = computed(() =>
  inventoryDirections.some((direction) =>
    canCorrectInventoryMovement(direction, props.order.sourceType, auth.hasPermission),
  ),
);
const groupSizes = computed(() => {
  const sizes = new Map<string, number>();
  for (const { targetMode, newBatchKey } of props.order.lines) {
    if (targetMode === 'new' && newBatchKey)
      sizes.set(newBatchKey, (sizes.get(newBatchKey) ?? 0) + 1);
  }
  return sizes;
});

async function locateLine(): Promise<void> {
  await nextTick();
  const table = detailsTable.value?.$el as HTMLElement | undefined;
  table
    ?.querySelector('.located-inventory-line')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

onMounted(() => void locateLine());
watch(
  () => [props.order, props.lineId, props.filters],
  () => void locateLine(),
  { flush: 'post' },
);
defineExpose({ locateLine });

function rowClass({ row }: { row: InventoryLineDto }): string {
  if (props.lineId) return row.id === props.lineId ? 'located-inventory-line' : '';
  const { purchaseOrderLineId, receiptLineId, receiptNo } = props.filters ?? {};
  if (!purchaseOrderLineId && !receiptLineId && !receiptNo) return '';
  if (purchaseOrderLineId && row.purchaseOrderLineId !== purchaseOrderLineId) return '';
  if (receiptLineId && row.procurementReceiptLineId !== receiptLineId) return '';
  if (receiptNo && row.source?.receiptNo.toUpperCase() !== receiptNo.toUpperCase()) return '';
  return 'located-inventory-line';
}

function purchaseLocation(line: InventoryLineDto) {
  return {
    name: 'procurement-orders',
    query: {
      purchaseOrderId: line.purchaseSource?.purchaseOrderId,
      purchaseOrderLineId: line.purchaseOrderLineId,
    },
  };
}

function receiptLocation(line: InventoryLineDto) {
  return {
    name: 'procurement-receipts',
    query: { receiptId: line.source?.receiptId, receiptLineId: line.procurementReceiptLineId },
  };
}

function pendingBatchLabel(line: InventoryLineDto): string {
  if (line.targetMode !== 'new' || props.order.status !== 'pending') return '—';
  return line.newBatchKey && (groupSizes.value.get(line.newBatchKey) ?? 0) > 1
    ? '共用新批次（待确认）'
    : '新批次（待确认）';
}

function openOriginalIssue(line: InventoryLineDto): void {
  const source = line.productionSource;
  if (!source) return;
  emit('open-order', 'outbound', {
    id: source.issueOrderId,
    lineId: source.issueDetailId,
    sourceType: 'production_issue',
  });
}
</script>

<style scoped>
.output-remark {
  font-size: 12px;
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;
}
.inventory-order-details {
  min-width: 0;
}
.purchase-details :deep(.el-table__cell .cell) {
  padding-inline: 6px;
}
.order-lines {
  margin-top: 12px;
}
.inventory-order-details :deep(.located-inventory-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
.inventory-order-details :deep(.located-inventory-line > td:first-child) {
  box-shadow: inset 3px 0 var(--el-color-primary);
}
.inventory-order-details :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.inventory-order-details :deep(.el-descriptions__content) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.secondary-cell {
  color: var(--el-text-color-secondary);
}
.source-link {
  color: var(--el-color-primary);
}
</style>
