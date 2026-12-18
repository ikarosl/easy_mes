<template>
  <el-table
    :data="order.lines"
    :row-class-name="rowClass"
    row-key="id"
    empty-text="没有采购明细"
    size="small"
    border
  >
    <el-table-column
      label="采购行 ID"
      prop="id"
      width="90"
      show-overflow-tooltip
    />
    <el-table-column
      label="物料名称 / 编码"
      min-width="190"
    >
      <template #default="{ row }">
        <strong :id="lineAnchor(row.id)">{{ row.materialName || '—' }}</strong>
        <div>
          <span v-if="!canViewStock">{{ row.materialCode }}</span>
          <RouterLink
            v-else-if="inDialog"
            :to="stockLocationFromDetail(row.materialId)"
            class="receipt-history-link"
            >{{ row.materialCode }}</RouterLink
          >
          <el-button
            v-else
            link
            type="primary"
            :aria-label="`查看 ${row.materialCode} 的库存`"
            @click="stock = { materialId: row.materialId, materialView: 'available' }"
            >{{ row.materialCode }}</el-button
          >
        </div>
        <el-popover
          v-if="row.demandSources?.length"
          trigger="click"
          width="340"
        >
          <template #reference
            ><el-button
              link
              type="primary"
              >制单时的需求来源</el-button
            ></template
          >
          <strong>{{ row.materialCode }} · 制单时的未完成需求</strong>
          <el-scrollbar max-height="260px">
            <div
              v-for="source in row.demandSources"
              :key="source.demandId"
            >
              任务 {{ source.taskNo }} · 需求 ID {{ source.demandId }} ·
              {{ source.outstandingQuantity }} {{ row.unit }}
            </div>
          </el-scrollbar>
        </el-popover>
      </template>
    </el-table-column>
    <el-table-column
      label="计划量"
      width="95"
      align="right"
    >
      <template #default="{ row }">{{ row.plannedQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      label="无税 / 含税单价"
      min-width="122"
      align="right"
    >
      <template #default="{ row }">
        <div>{{ row.taxExclusiveAmount ?? '—' }} / {{ taxInclusiveUnitAmount(row) }}</div>
        <div class="muted">税率 {{ Number(row.taxRatePercent) }}%</div>
      </template>
    </el-table-column>
    <el-table-column
      label="计划含税总额"
      min-width="112"
      align="right"
    >
      <template #default="{ row }">{{ row.totalAmount ?? '待定' }}</template>
    </el-table-column>
    <el-table-column
      label="累计到货"
      min-width="130"
      align="right"
    >
      <template #default="{ row }">
        <template v-if="row.status === 'open' || row.status === 'closed'">
          <div>{{ row.receivedQuantity }} {{ row.unit }}</div>
          <span
            v-if="canViewReceipts && row.receiptCount === 0"
            class="muted"
            >暂无到货</span
          >
          <RouterLink
            v-else-if="canViewReceipts && row.receiptCount === 1"
            :to="{
              name: 'procurement-receipts',
              query: { receiptNo: row.singleReceiptNo, purchaseOrderLineId: row.id, locate: '1' },
            }"
            class="receipt-history-link"
            >{{ row.singleReceiptNo }}</RouterLink
          >
          <RelatedRecordsPopover
            v-else-if="canViewReceipts && row.receiptCount > 1"
            :key="row.id"
            :label="row.receiptCount + ' 张到货单'"
            :load-page="(page, size, signal) => loadReceipts(row.id, page, size, signal)"
            :to="receiptLocation"
            :item-label="(item) => item.receiptNo"
          >
            <template #value="{ item }">
              <span>{{ item.matchedLine?.receivedQuantity }} {{ item.matchedLine?.unit }}</span>
            </template>
            <template #default="{ item }">
              <div class="receipt-record-meta">
                <span>{{ formatBeijingDateTime(item.receivedAt) }}</span>
                <span>{{ item.isVoided ? '已作废' : '有效' }}</span>
              </div>
            </template>
          </RelatedRecordsPopover>
        </template>
        <template v-else>—</template>
      </template>
    </el-table-column>
    <el-table-column
      label="免收费 / 已入库"
      min-width="135"
      align="right"
    >
      <template #default="{ row }">
        <template v-if="row.status === 'open' || row.status === 'closed'">
          <div>{{ row.giftQuantity }} / {{ row.cumulativeInboundQuantity }} {{ row.unit }}</div>
          <el-tooltip
            v-if="giftWarning(row)"
            :content="giftWarning(row)"
          >
            <el-text
              type="warning"
              size="small"
              >请核对免收费数量</el-text
            >
          </el-tooltip>
          <div
            v-if="row.pricingNote"
            class="muted"
          >
            {{ row.pricingNote }}
          </div>
        </template>
        <template v-else>—</template>
      </template>
    </el-table-column>
    <el-table-column
      label="计价量 / 累计货款"
      min-width="140"
      align="right"
    >
      <template #default="{ row }">
        <template v-if="row.status === 'open' || row.status === 'closed'">
          {{ row.billableQuantity ?? '—' }} /
          {{ row.billableAmount ?? (row.billingStatus === 'unpriced' ? '待定' : '—') }}
        </template>
        <template v-else>—</template>
      </template>
    </el-table-column>
    <el-table-column
      label="状态"
      width="95"
    >
      <template #default="{ row }"
        ><el-tag size="small">{{ statusLabel(row) }}</el-tag></template
      >
    </el-table-column>
    <el-table-column
      label="行操作"
      :fixed="pinActions ? 'right' : false"
      min-width="148"
    >
      <template #default="{ row }">
        <div class="line-actions">
          <el-button
            type="primary"
            link
            :aria-label="`查看 ${row.materialCode} 的变更记录`"
            @click="emit('history', row)"
            >变更记录</el-button
          >
          <el-button
            v-if="canViewInbound && (row.status === 'open' || row.status === 'closed')"
            type="primary"
            link
            @click="emit('inbound', row)"
            >入库明细</el-button
          >
          <el-button
            v-else-if="canViewBatchPricing && row.status !== 'draft'"
            type="primary"
            link
            @click="emit('batches', row)"
            >批次与取价</el-button
          >
          <el-button
            v-if="canClose && row.status === 'open'"
            type="primary"
            link
            @click="emit('action', 'close-line', row)"
          >
            结束
          </el-button>
          <el-button
            v-if="canClose && row.status === 'closed'"
            type="primary"
            link
            @click="emit('action', 'reopen-line', row)"
          >
            恢复
          </el-button>
          <el-button
            v-if="canPrice && (row.status === 'open' || row.status === 'closed')"
            type="primary"
            link
            @click="emit('action', 'update-pricing', row)"
          >
            登记免收费
          </el-button>
        </div>
      </template>
    </el-table-column>
  </el-table>
  <MaterialStockDrawer
    v-if="stock"
    v-model:location="stock"
  />
</template>

<script setup lang="ts">
import { purchaseLineStatusLabels, receiptPermissions } from '@mes/contracts/procurement';
import {
  batchPricingPermissions,
  inventoryPermissions,
  purchaseInboundRecordPermissions,
} from '@mes/contracts/inventory';
import { formatBeijingDateTime } from '@mes/utils';
import { calculatePurchaseLineAmount } from '@mes/utils/procurement-amount';
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { showReceiptControls } from './receipt-visibility';
import MaterialStockDrawer from '../inventory/MaterialStockDrawer.vue';
import {
  materialStockLocation,
  type MaterialStockSelection,
} from '../inventory/inventory-navigation';
import RelatedRecordsPopover from '../../components/RelatedRecordsPopover.vue';
import { listPurchaseReceipts } from '../../api/generated/procurement-receipts';
import type {
  PurchaseDetailDto,
  PurchaseLineDto,
  ReceiptListItemDto,
} from '../../api/generated/api.schemas';
import { giftQuantityWarning } from './purchase-order-form';
import { useAuthStore } from '../../stores/auth';

const props = defineProps<{
  order: PurchaseDetailDto;
  canClose: boolean;
  canPrice: boolean;
  focusLineId?: string;
  focusDemandId?: string;
  anchorPrefix: string;
  pinActions?: boolean;
  inDialog?: boolean;
}>();

const emit = defineEmits<{
  history: [line: PurchaseLineDto];
  inbound: [line: PurchaseLineDto];
  batches: [line: PurchaseLineDto];
  action: [action: 'close-line' | 'reopen-line' | 'update-pricing', line: PurchaseLineDto];
}>();
const auth = useAuthStore();
const route = useRoute();
const stock = ref<MaterialStockSelection>();
const canViewStock = computed(() => auth.hasPermission(inventoryPermissions.view));
const canViewInbound = computed(() => purchaseInboundRecordPermissions.some(auth.hasPermission));
const canViewReceipts = computed(
  () => showReceiptControls && auth.hasPermission(receiptPermissions.view),
);
const canViewBatchPricing = computed(() => auth.hasPermission(batchPricingPermissions.view));

function stockLocationFromDetail(materialId: string) {
  return {
    ...materialStockLocation(materialId),
    state: { inventoryParent: route.fullPath },
  };
}

async function loadReceipts(
  purchaseOrderLineId: string,
  page: number,
  pageSize: number,
  signal: AbortSignal,
) {
  const { data } = await listPurchaseReceipts(
    { purchaseOrderLineId, page, pageSize },
    { signal, skipErrorHandling: true },
  );
  return data;
}

function receiptLocation(receipt: ReceiptListItemDto) {
  return {
    name: 'procurement-receipts',
    query: {
      receiptNo: receipt.receiptNo,
      focusLineId: receipt.matchedLine?.receiptLineId,
      locate: '1',
    },
  };
}

function statusLabel(row: PurchaseLineDto): string {
  return purchaseLineStatusLabels[row.status];
}

function taxInclusiveUnitAmount(row: PurchaseLineDto): string {
  return calculatePurchaseLineAmount(row).effectiveTaxInclusiveAmount ?? '—';
}

function rowClass({ row }: { row: PurchaseLineDto }): string {
  const focused = props.focusLineId
    ? row.id === props.focusLineId
    : props.focusDemandId &&
      row.demandSources?.some((source) => source.demandId === props.focusDemandId);
  return focused ? 'focused-purchase-line' : '';
}

function lineAnchor(id: string): string {
  return `${props.anchorPrefix}-purchase-line-${id}`;
}

function giftWarning(row: PurchaseLineDto): string {
  return giftQuantityWarning(row.plannedQuantity, row.giftQuantity, row.billableQuantity);
}
</script>

<style scoped>
.muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.receipt-history-link {
  color: var(--el-color-primary);
}

.receipt-record-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 22px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.line-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 9px;
}

.line-actions :deep(.el-button + .el-button) {
  margin-inline-start: 0;
}

:deep(.focused-purchase-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
