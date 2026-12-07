<template>
  <div class="inventory-order-details">
    <el-descriptions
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
    <h3>单据明细</h3>
    <el-table
      ref="detailsTable"
      :data="order.lines"
      row-key="id"
      :row-class-name="rowClass"
      empty-text="暂无有效明细"
    >
      <el-table-column
        label="行号"
        prop="lineNo"
        width="70"
        align="center"
      />
      <el-table-column
        :label="inventoryItemKindLabels[order.kind]"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.name }}
          <div class="secondary-cell">{{ row.code }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="hasPurchaseSource"
        label="采购与到货"
        min-width="180"
      >
        <template #default="{ row }">
          <template v-if="row.source">
            <div>
              <RouterLink
                v-if="canBrowsePurchases"
                :to="purchaseLocation(row)"
                class="source-link"
                >{{ row.source.purchaseNo }}</RouterLink
              >
              <span v-else>{{ row.source.purchaseNo }}</span>
            </div>
            <div>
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
            <div class="secondary-cell">{{ row.source.supplierName }}</div>
          </template>
          <span v-else>—</span>
        </template>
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
        min-width="154"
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
        label="本次数量"
        min-width="123"
        align="right"
      >
        <template #default="{ row }"
          >{{ formatInventoryQuantity(row.quantity) }} {{ row.unit }}</template
        >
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
        label="备注"
        prop="remark"
        min-width="122"
        show-overflow-tooltip
      />
      <el-table-column
        v-if="hasLineActions"
        label="数量更正"
        min-width="160"
      >
        <template #default="{ row }">
          <el-button
            v-if="row.correctsTransactionId && row.batchId && canBrowseStock"
            link
            type="primary"
            @click="$emit('open-batch', row.batchId, row.correctsTransactionId)"
            >查看原流水</el-button
          >
          <span v-else-if="row.correctsTransactionId">数量更正</span>
          <template v-else-if="row.transactionId && row.batchId">
            <el-button
              v-if="canBrowseStock"
              link
              type="primary"
              @click="$emit('open-batch', row.batchId, undefined, row.transactionId)"
              >更正记录</el-button
            >
            <el-dropdown
              v-if="correctionDirections.length"
              trigger="click"
              @command="openCorrection($event, row)"
            >
              <el-button
                link
                type="primary"
                >发起更正</el-button
              >
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    v-for="direction in correctionDirections"
                    :key="direction"
                    :command="direction"
                  >
                    {{ correctionLabel(direction, order.direction) }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import {
  inventoryDirections,
  inventoryItemKindLabels,
  inventoryPermissions,
  productionIssuePermissions,
  type InventoryDirection,
} from '@mes/contracts/inventory';
import { purchaseOrderPermissions, receiptPermissions } from '@mes/contracts/procurement';
import { taskPermissions, workOrderPermissions } from '@mes/contracts/production';
import { computed, nextTick, onMounted, useTemplateRef, watch } from 'vue';
import type { TableInstance } from 'element-plus';
import { RouterLink } from 'vue-router';
import type { InventoryLineDto, InventoryOrderDetailDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';
import {
  inventoryOrderPermissions,
  type CorrectionLocation,
  type OrderLocation,
} from './inventory-navigation';
import {
  correctionLabel,
  formatInventoryQuantity,
  formatInventoryTime,
  inventoryOrderTypeLabel,
  orderStatusMeta,
} from './inventory-presentation';

const props = defineProps<{ order: InventoryOrderDetailDto; lineId?: string; browse: boolean }>();
const emit = defineEmits<{
  'open-batch': [id: string, transactionId?: string, correctsTransactionId?: string];
  'open-correction': [direction: InventoryDirection, source: CorrectionLocation];
  'open-order': [direction: InventoryDirection, order: OrderLocation];
}>();
const auth = useAuthStore();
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
  () => props.order.sourceType === 'purchase' || props.order.lines.some((line) => line.source),
);
const hasProductionSource = computed(() => props.order.lines.some((line) => line.productionSource));
const hasOriginalIssue = computed(() => props.order.lines.some(originalIssue));
const hasIssueQuantities = computed(() =>
  props.order.lines.some((line) => line.productionSource?.issuedQuantity != null),
);
const correctionDirections = computed(() =>
  props.browse && props.order.status === 'completed'
    ? inventoryDirections.filter((direction) => {
        const permissions = inventoryOrderPermissions(direction, props.order.sourceType);
        return auth.hasPermission(permissions.view) && auth.hasPermission(permissions.create);
      })
    : [],
);
const hasLineActions = computed(
  () =>
    props.browse &&
    (props.order.lines.some((line) => line.correctsTransactionId) ||
      (props.order.status === 'completed' &&
        (canBrowseStock.value || correctionDirections.value.length > 0))),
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
  return row.id === props.lineId ? 'located-inventory-line' : '';
}

function purchaseLocation(line: InventoryLineDto) {
  return {
    name: 'procurement-orders',
    query: {
      purchaseOrderId: line.source?.purchaseOrderId,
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

function openCorrection(direction: unknown, row: InventoryLineDto): void {
  const target = correctionDirections.value.find((candidate) => candidate === direction);
  if (target && row.transactionId && row.batchId && !row.correctsTransactionId) {
    emit('open-correction', target, {
      direction: props.order.direction,
      orderId: props.order.id,
      lineId: row.id,
      sourceType: props.order.sourceType,
    });
  }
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
.el-dropdown {
  margin-left: 9px;
  vertical-align: middle;
}
</style>
