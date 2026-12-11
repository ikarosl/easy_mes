<template>
  <div class="inventory-order-details">
    <el-descriptions
      v-if="!embedded"
      :column="2"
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
      <el-descriptions-item
        v-if="order.reason"
        label="办理原因"
        :span="2"
        >{{ order.reason }}</el-descriptions-item
      >
      <el-descriptions-item
        v-if="order.remark"
        label="单据备注"
        :span="2"
        >{{ order.remark }}</el-descriptions-item
      >
      <el-descriptions-item label="制单时间">{{
        formatInventoryTime(order.createdAt)
      }}</el-descriptions-item>
      <el-descriptions-item label="有效明细">{{ order.lineCount }} 条</el-descriptions-item>
      <template v-if="order.confirmedAt">
        <el-descriptions-item label="确认时间">{{
          formatInventoryTime(order.confirmedAt)
        }}</el-descriptions-item>
      </template>
      <template v-if="order.cancelledAt">
        <el-descriptions-item label="取消时间">{{
          formatInventoryTime(order.cancelledAt)
        }}</el-descriptions-item>
        <el-descriptions-item label="取消原因">{{ order.cancelReason }}</el-descriptions-item>
      </template>
    </el-descriptions>
    <h3 v-if="!embedded">单据明细</h3>
    <el-table
      ref="detailsTable"
      :data="order.lines"
      row-key="id"
      :row-class-name="rowClass"
      empty-text="暂无有效明细"
    >
      <el-table-column
        v-if="order.direction === 'outbound'"
        label="行号"
        prop="lineNo"
        width="70"
        align="center"
      />
      <el-table-column
        v-if="order.direction === 'inbound'"
        label="入库行 ID"
        prop="id"
        width="90"
        show-overflow-tooltip
      />
      <el-table-column
        :label="inventoryItemKindLabels[order.kind]"
        min-width="150"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.name }}
          <div class="secondary-cell">{{ row.code }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="hasPurchaseSource && filters?.purchaseOrderLineId"
        label="采购行 ID"
        prop="purchaseOrderLineId"
        width="90"
        show-overflow-tooltip
      />
      <el-table-column
        v-if="hasPurchaseSource"
        label="到货行 ID"
        prop="procurementReceiptLineId"
        width="90"
        show-overflow-tooltip
      />
      <el-table-column
        v-if="hasPurchaseSource"
        label="采购与到货"
        min-width="150"
      >
        <template #default="{ row }">
          <template v-if="row.purchaseSource">
            <div>
              <RouterLink
                v-if="canBrowsePurchases"
                :to="purchaseLocation(row)"
                class="source-link"
                >{{ row.purchaseSource.purchaseNo }}</RouterLink
              >
              <span v-else>{{ row.purchaseSource.purchaseNo }}</span>
            </div>
            <div v-if="row.source">
              <RouterLink
                v-if="canBrowseReceipts"
                :to="receiptLocation(row)"
                class="source-link"
                >{{ row.source.receiptNo }}</RouterLink
              >
              <span v-else>{{ row.source.receiptNo }}</span>
              <span
                v-if="row.source.isVoided"
                class="secondary-cell"
              >
                · 已作废</span
              >
            </div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="hasPurchaseSource"
        label="供应商"
        min-width="108"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.purchaseSource?.supplierName || '—' }}</template>
      </el-table-column>
      <el-table-column
        v-if="hasProductionSource"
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
        v-if="hasOriginalIssue"
        label="原领料单"
        min-width="167"
      >
        <template #default="{ row }">
          <template v-if="originalIssue(row)">
            <el-button
              v-if="canBrowseIssue"
              link
              type="primary"
              @click="openOriginalIssue(row)"
              >{{ row.productionSource.issueOrderNo }}</el-button
            >
            <span v-else>{{ row.productionSource.issueOrderNo }}</span>
            <div class="secondary-cell">第 {{ row.productionSource.issueLineNo }} 行</div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        label="库存批次"
        min-width="142"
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
        v-if="!completed || (!embedded && order.direction === 'outbound')"
        :label="completed ? '首次' + quantityLabel : '本次数量'"
        min-width="123"
        align="right"
      >
        <template #default="{ row }"
          >{{ formatInventoryQuantity(row.quantity) }} {{ row.unit }}</template
        >
      </el-table-column>
      <el-table-column
        v-if="completed"
        :label="quantityLabel"
        min-width="125"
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
        v-if="hasIssueQuantities"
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
      <el-table-column
        v-if="!embedded || order.lines.some((line) => line.remark)"
        label="备注"
        prop="remark"
        min-width="122"
        show-overflow-tooltip
      />
      <el-table-column
        v-if="browse && completed"
        label="操作"
        fixed="right"
        :width="actionColumnWidth"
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
            <el-dropdown
              v-if="canMaintainSource && canStartCorrection"
              trigger="click"
            >
              <el-button
                link
                type="primary"
                :aria-label="`入库行 ID ${row.id} 更正`"
                >更正</el-button
              >
              <template #dropdown
                ><el-dropdown-menu>
                  <el-dropdown-item @click="emit('correct', row.id, $event)"
                    >更正数量</el-dropdown-item
                  >
                  <el-dropdown-item @click="sourceLine = row">{{
                    row.purchaseSource ? '更正采购来源' : '补关联采购行'
                  }}</el-dropdown-item>
                </el-dropdown-menu></template
              >
            </el-dropdown>
            <el-button
              v-else-if="canMaintainSource"
              link
              type="primary"
              @click="sourceLine = row"
              >{{ row.purchaseSource ? '更正采购来源' : '补关联采购行' }}</el-button
            >
            <el-button
              v-else-if="canStartCorrection"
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
    <InboundPurchaseSourceDialog
      v-if="sourceLine"
      :inbound="{ order, line: sourceLine }"
      @saved="
        sourceLine = undefined;
        emit('source-changed');
      "
      @close="sourceLine = undefined"
    />
    <InventoryLineHistory
      v-if="browse && completed"
      v-model="historyLine"
      :order="order"
    />
  </div>
</template>

<script setup lang="ts">
import {
  inventoryDirections,
  inventoryItemKindLabels,
  inventoryPermissions,
  purchaseSourceMaintenancePermissions,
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
import InboundPurchaseSourceDialog from './InboundPurchaseSourceDialog.vue';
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
  embedded?: boolean;
  filters?: InboundFilters;
  showCorrections?: boolean;
}>();
const emit = defineEmits<{
  'open-batch': [id: string, transactionId?: string];
  'source-changed': [];
  correct: [lineId: string, event: MouseEvent];
  'open-order': [direction: InventoryDirection, order: OrderLocation];
}>();
const auth = useAuthStore();
const sourceLine = shallowRef<InventoryLineDto>();
const canMaintainSource = computed(
  () =>
    props.order.direction === 'inbound' &&
    props.order.kind === 'material' &&
    ['other', 'purchase'].includes(props.order.sourceType) &&
    purchaseSourceMaintenancePermissions.some(auth.hasPermission),
);
const historyLine = shallowRef<InventoryLineDto>();
watch(
  [() => props.order.id, () => props.lineId, () => props.showCorrections],
  () => {
    historyLine.value =
      props.browse && props.showCorrections && props.order.status === 'completed'
        ? props.order.lines.find((line) => line.id === props.lineId && isPostedInventoryLine(line))
        : undefined;
  },
  { immediate: true },
);
const detailsTable = useTemplateRef<TableInstance>('detailsTable');
const canBrowseStock = computed(
  () => props.browse && auth.hasPermission(inventoryPermissions.view),
);
const canBrowsePurchases = computed(
  () => props.browse && auth.hasPermission(purchaseOrderPermissions.view),
);
const canBrowseReceipts = computed(
  () => props.browse && auth.hasPermission(receiptPermissions.view),
);
const canBrowseTasks = computed(() => props.browse && auth.hasPermission(taskPermissions.view));
const canBrowseWorkOrders = computed(
  () => props.browse && auth.hasPermission(workOrderPermissions.view),
);
const canBrowseIssue = computed(
  () => props.browse && auth.hasPermission(productionIssuePermissions.view),
);
const hasPurchaseSource = computed(
  () =>
    props.order.sourceType === 'purchase' || props.order.lines.some((line) => line.purchaseSource),
);
const hasProductionSource = computed(() => props.order.lines.some((line) => line.productionSource));
const hasOriginalIssue = computed(() => props.order.lines.some(originalIssue));
const hasIssueQuantities = computed(() =>
  props.order.lines.some((line) => line.productionSource?.issuedQuantity != null),
);
const completed = computed(() => props.order.status === 'completed');
const quantityLabel = computed(() => inventoryDirectionLabels[props.order.direction] + '量');
const canStartCorrection = computed(() =>
  inventoryDirections.some((direction) =>
    canCorrectInventoryMovement(direction, props.order.sourceType, auth.hasPermission),
  ),
);
const actionColumnWidth = computed(() => {
  if (canStartCorrection.value) return 126;
  return canMaintainSource.value ? 180 : 72;
});
const groupSizes = computed(() => {
  const sizes = new Map<string, number>();
  for (const { targetMode, newBatchKey } of props.order.lines) {
    if (targetMode === 'new' && newBatchKey)
      sizes.set(newBatchKey, (sizes.get(newBatchKey) ?? 0) + 1);
  }
  return sizes;
});

async function locateLine(): Promise<void> {
  if (!props.lineId) return;
  await nextTick();
  const table = detailsTable.value?.$el as HTMLElement | undefined;
  table
    ?.querySelector('.located-inventory-line')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

onMounted(() => void locateLine());
watch(
  () => [props.order, props.lineId],
  () => void locateLine(),
  { flush: 'post' },
);
defineExpose({ locateLine });

function rowClass({ row }: { row: InventoryLineDto }): string {
  const { purchaseOrderLineId, receiptLineId, receiptNo } = props.filters ?? {};
  if (row.id === props.lineId) return 'located-inventory-line';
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
  if (line.targetMode !== 'new') return '—';
  return line.newBatchKey && (groupSizes.value.get(line.newBatchKey) ?? 0) > 1
    ? '共用新批次（待确认）'
    : '新批次（待确认）';
}

function originalIssue(line: InventoryLineDto) {
  const source = line.productionSource;
  if (!source || (props.order.direction === 'outbound' && source.issueOrderId === props.order.id))
    return;
  return source;
}

function openOriginalIssue(line: InventoryLineDto): void {
  const source = originalIssue(line);
  if (!source) return;
  emit('open-order', 'outbound', {
    id: source.issueOrderId,
    lineId: source.issueDetailId,
    sourceType: 'production_issue',
  });
}
</script>

<style scoped>
.inventory-order-details {
  min-width: 0;
}
.inventory-order-details h3 {
  margin: 16px 0 10px;
}
.inventory-order-details :deep(.located-inventory-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
.inventory-order-details :deep(.located-inventory-line > td:first-child) {
  box-shadow: inset 3px 0 var(--el-color-primary);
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
