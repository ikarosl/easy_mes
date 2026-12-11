<template>
  <ElDrawer
    :model-value="enabled"
    :title="title"
    size="min(900px, 100%)"
    append-to="body"
    :append-to-body="false"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :before-close="() => emit('close')"
    modal-class="route-dialog-overlay"
    class="purchase-inbound-drawer"
  >
    <div class="source-heading">
      <span>{{ line.materialName || line.materialCode }} · {{ line.variantCode }}</span>
      <span class="muted">采购行 ID {{ line.id }}</span>
      <InventoryListRefresh
        label="刷新采购入库明细"
        :loading="loading"
        @refresh="load"
      />
    </div>
    <InlineHint
      v-if="error"
      tone="danger"
      >{{ error }}</InlineHint
    >
    <div
      v-loading="loading"
      class="records"
    >
      <template v-if="result">
        <dl class="summary">
          <div>
            <dt>计划采购量</dt>
            <dd>{{ quantity(result.line.plannedQuantity) }}</dd>
          </div>
          <div>
            <dt>累计到货</dt>
            <dd>{{ quantity(result.line.receivedQuantity) }}</dd>
          </div>
          <div>
            <dt>累计入库</dt>
            <dd>{{ quantity(result.records.cumulativeInboundQuantity) }}</dd>
          </div>
          <div>
            <dt>免收费数量</dt>
            <dd>{{ quantity(result.line.giftQuantity) }}</dd>
          </div>
          <div>
            <dt>含税单价</dt>
            <dd>
              {{ batchUnitPriceLabel(result.price.taxInclusiveUnitPrice, line.unit, '待定') }}
            </dd>
          </div>
          <div>
            <dt>计价量</dt>
            <dd>
              {{
                result.line.billableQuantity === null
                  ? '待核对'
                  : quantity(result.line.billableQuantity)
              }}
            </dd>
          </div>
          <div>
            <dt>累计货款</dt>
            <dd>{{ amountLabel }}</dd>
          </div>
          <div v-if="canPrice">
            <dt>分摊单价</dt>
            <dd>{{ priceLabel }}</dd>
          </div>
        </dl>
        <div class="detail-section-heading">
          <div class="detail-section-label">
            <span>已确认入库</span>
            <small>{{ result.records.batchCount }} 个库存批次</small>
          </div>
          <div class="inline-actions">
            <button
              v-if="canMaintain"
              type="button"
              class="text-action"
              @click="attach = true"
            >
              补关联入库行
            </button>
            <RouterLink
              v-if="readablePurchaseSourceOrders(auth.hasPermission).length"
              class="text-action"
              :to="allOrders"
              >查看全部入库单</RouterLink
            >
          </div>
        </div>
        <el-table
          :data="result.records.items"
          row-key="id"
          empty-text="该采购行暂无已确认入库记录"
        >
          <el-table-column
            label="入库行 ID"
            prop="id"
            width="98"
            show-overflow-tooltip
          />
          <el-table-column
            label="入库单号"
            min-width="137"
          >
            <template #default="{ row }">
              <RouterLink
                v-if="
                  auth.hasPermission(
                    row.sourceType === 'other'
                      ? otherInboundPermissions.view
                      : purchaseInboundPermissions.view,
                  )
                "
                :to="orderLocation(row)"
                >{{ row.orderNo }}</RouterLink
              >
              <span v-else>{{ row.orderNo }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="到货单号"
            min-width="137"
          >
            <template #default="{ row }">
              <RouterLink
                v-if="canViewReceipts && row.receiptId && row.receiptLineId"
                :to="{
                  name: 'procurement-receipts',
                  query: { receiptId: row.receiptId, receiptLineId: row.receiptLineId },
                }"
                >{{ row.receiptNo }}</RouterLink
              >
              <span v-else>{{ row.receiptNo || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="入库量"
            min-width="112"
            align="right"
          >
            <template #default="{ row }">{{ quantity(row.effectiveQuantity) }}</template>
          </el-table-column>
          <el-table-column
            label="库存批次"
            min-width="137"
          >
            <template #default="{ row }">
              <RouterLink
                v-if="canViewStock"
                :to="{
                  ...inventoryLocation('material', 'batches', { batchId: row.batchId }),
                  state: { inventoryParent: route.fullPath },
                }"
                >{{ row.batchCode }}</RouterLink
              >
              <span v-else>{{ row.batchCode }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="确认入库时间"
            min-width="165"
          >
            <template #default="{ row }">{{ formatInventoryTime(row.confirmedAt) }}</template>
          </el-table-column>
        </el-table>
        <PaginationFooter
          :total="result.records.total"
          :current-page="result.records.page"
          :page-size="result.records.pageSize"
          :disabled="loading"
          compact
          total-suffix="条入库明细"
          @page-change="changePage"
          @update:page-size="changePage(1, $event)"
        />
      </template>
    </div>
    <template #footer>
      <el-button
        v-if="canPrice && result"
        @click="emit('batches', result.order, result.line)"
        >批次与取价</el-button
      >
      <el-button @click="emit('close')">关闭</el-button>
    </template>
  </ElDrawer>
  <InboundPurchaseSourceDialog
    v-if="attach && enabled && result"
    :purchase="{
      id: result.line.id,
      orderId: result.order.id,
      purchaseNo: result.order.purchaseNo,
      supplierName: result.order.supplierName,
      unit: result.line.unit,
    }"
    @close="attach = false"
    @saved="
      attach = false;
      load();
    "
  />
</template>

<script setup lang="ts">
import {
  batchPricingPermissions,
  inventoryPermissions,
  otherInboundPermissions,
  readablePurchaseSourceOrders,
  purchaseSourceMaintenancePermissions,
  purchaseInboundPermissions,
} from '@mes/contracts/inventory';
import { purchaseOrderPermissions, receiptPermissions } from '@mes/contracts/procurement';
import { calculatePurchaseStockAmounts } from '@mes/utils/procurement-amount';
import { ElDrawer } from 'element-plus';
import { computed, ref, shallowRef, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import type {
  PurchaseDetailDto,
  PurchaseLineDto,
  PurchaseInboundRecordDto,
  PurchaseInboundRecordPageDto,
} from '../../api/generated/api.schemas';
import { listPurchaseInboundRecords } from '../../api/generated/inventory';
import { getPurchaseOrder } from '../../api/generated/purchase-orders';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import InboundPurchaseSourceDialog from '../inventory/InboundPurchaseSourceDialog.vue';
import InventoryListRefresh from '../inventory/InventoryListRefresh.vue';
import {
  batchUnitPriceLabel,
  purchaseUnitPriceLabel,
} from '../inventory/batch-pricing-presentation';
import { inventoryLocation, inventoryOrderLocation } from '../inventory/inventory-navigation';
import { formatInventoryQuantity, formatInventoryTime } from '../inventory/inventory-presentation';
import { inventoryReadError } from '../inventory/use-inventory-list';

const props = defineProps<{ line: PurchaseLineDto; active: boolean }>();
const emit = defineEmits<{
  close: [];
  loaded: [order: PurchaseDetailDto];
  batches: [order: PurchaseDetailDto, line: PurchaseLineDto];
}>();
const auth = useAuthStore();
const route = useRoute();
const generation = auth.sessionGeneration;
const attach = ref(false);
const canMaintain = computed(() => purchaseSourceMaintenancePermissions.some(auth.hasPermission));
const enabled = computed(
  () =>
    props.active &&
    auth.sessionGeneration === generation &&
    auth.hasPermission(purchaseOrderPermissions.view) &&
    (auth.hasPermission(purchaseInboundPermissions.view) || canMaintain.value),
);
const canPrice = computed(() => auth.hasPermission(batchPricingPermissions.view));
const canViewStock = computed(() => auth.hasPermission(inventoryPermissions.view));
const canViewReceipts = computed(() => auth.hasPermission(receiptPermissions.view));
const result = shallowRef<{
  order: PurchaseDetailDto;
  line: PurchaseLineDto;
  records: PurchaseInboundRecordPageDto;
  price: ReturnType<typeof calculatePurchaseStockAmounts>;
}>();
const loading = ref(false);
const error = ref('');
const reads = useLatestReadRequest(() => (loading.value = false));
const title = computed(() =>
  result.value ? `采购入库明细 · ${result.value.order.purchaseNo}` : '采购入库明细',
);
const amountLabel = computed(() => {
  const line = result.value?.line;
  if (!line || line.billableQuantity === null) return '待核对';
  return line.billableAmount === null ? '待定' : line.billableAmount + ' 元';
});
const priceLabel = computed(() => {
  const data = result.value;
  if (!data || data.records.cumulativeInboundQuantity === '0') return '暂无入库量';
  if (data.line.billableQuantity === null) return '免收费数超过入库量';
  return data.price.purchaseUnitPrice === null
    ? '待定'
    : purchaseUnitPriceLabel(data.price.purchaseUnitPrice, data.line.unit);
});
const allOrders = computed(() => ({
  ...inventoryLocation('material', 'inbound', { purchaseOrderLineId: props.line.id }),
  state: { fromPurchase: true },
}));
function orderLocation(row: PurchaseInboundRecordDto) {
  const target = inventoryOrderLocation('material', 'inbound', {
    id: row.orderId,
    lineId: row.id,
    sourceType: row.sourceType,
  });
  return {
    ...target,
    query: {
      ...target.query,
      purchaseOrderLineId: props.line.id,
      orderNo: row.orderNo,
    },
    state: { fromPurchase: true, inventoryParent: route.fullPath },
  };
}
function quantity(value: string | number): string {
  return `${formatInventoryQuantity(value)} ${props.line.unit}`;
}

let page = 1;
let pageSize = 10;
function changePage(next: number, size = pageSize): void {
  page = next;
  pageSize = size;
  void load();
}

async function load(): Promise<void> {
  if (!enabled.value || !reads.isActive()) return;
  const read = reads.begin(() => enabled.value);
  loading.value = true;
  error.value = '';
  const options = { signal: read.signal, skipErrorHandling: true };
  try {
    const [{ data: order }, { data: records }] = await Promise.all([
      getPurchaseOrder(props.line.orderId, options),
      listPurchaseInboundRecords({ purchaseOrderLineId: props.line.id, page, pageSize }, options),
    ]);
    if (!read.isCurrent()) return;
    const line = order.lines.find((item) => item.id === props.line.id);
    if (!line || line.cumulativeInboundQuantity !== records.cumulativeInboundQuantity) {
      error.value = '采购行或入库数量已变化，请刷新后核对。';
      result.value = undefined;
      return;
    }
    const total = records.cumulativeInboundQuantity;
    const price = calculatePurchaseStockAmounts(
      total,
      total === '0' ? null : line.billableQuantity,
      line,
    );
    result.value = { order, line, records, price };
    emit('loaded', order);
  } catch (cause) {
    if (read.isCurrent()) error.value = inventoryReadError(cause, '入库明细读取失败，请刷新重试。');
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  enabled,
  (value) => {
    if (value) void load();
    else reads.invalidate();
  },
  { immediate: true, flush: 'post' },
);
</script>

<style scoped>
:global(.purchase-inbound-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.source-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}
.source-heading .muted {
  margin-right: auto;
}
.muted {
  color: var(--el-text-color-secondary);
}
.records {
  min-height: 100px;
}
.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(175px, 100%), 1fr));
  gap: 14px;
  padding: 16px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  overflow-wrap: anywhere;
}
dt {
  color: var(--el-text-color-regular);
  font-size: 13px;
}
dd {
  margin: 4px 0 0;
}
.records a {
  color: var(--el-color-primary);
}
</style>
