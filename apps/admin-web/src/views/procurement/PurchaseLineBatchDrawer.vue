<template>
  <ElDrawer
    :model-value="enabled"
    :title="title"
    size="min(860px, 100%)"
    append-to="body"
    :append-to-body="false"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :before-close="close"
    modal-class="route-dialog-overlay"
    class="purchase-line-batch-drawer"
  >
    <div class="purchase-line-batches">
      <div class="reconciliation-heading">
        <RouterLink
          v-if="selected && canViewStock"
          :to="inventoryLocation('material', 'batches', { batchId: selected.batchId })"
          class="batch-link"
          >{{ selected.batchCode }} · 查看库存流水</RouterLink
        >
        <strong v-else-if="selected">{{ selected.batchCode }}</strong>
        <strong v-else>入库与批次</strong>
        <el-tooltip
          content="刷新数量核对"
          placement="top"
        >
          <el-button
            text
            circle
            :icon="Refresh"
            :loading="loading"
            aria-label="刷新数量核对"
            @click="load"
          />
        </el-tooltip>
      </div>
      <InlineHint
        v-if="error"
        tone="danger"
        >{{ error }}</InlineHint
      >
      <div
        v-else-if="!result && loading"
        class="loading-state"
        role="status"
      >
        正在读取批次数量…
      </div>
      <PurchaseLineInventorySummary
        v-if="result"
        :result="result"
      />
      <BatchPricingPanel
        v-if="selected"
        :key="selected.batchId"
        ref="editor"
        :batch-id="selected.batchId"
        :unit="context.unit"
        :enabled="enabled"
        :start-in-edit="canUpdate"
        :read-only="!canUpdate"
        :attach-purchase-line="selected.attach ? result?.purchasePrice : undefined"
        hide-purchase-link
        @saved="refreshAfterSave"
      />
      <template v-else>
        <el-form
          v-if="canUpdate && result"
          label-position="top"
          @submit.prevent
        >
          <el-form-item label="补关联历史批次">
            <RemoteSearchSelect
              :model-value="null"
              :options="candidateOptions"
              :loading="candidates.loading.value"
              :error="candidates.failed.value"
              :has-more="candidates.hasMore.value"
              placeholder="搜索同一物料版本的批号"
              paginated
              @open="candidates.open"
              @search="candidates.search"
              @refresh="candidates.refresh"
              @load-more="candidates.loadMore"
              @update:model-value="attachBatch"
            />
          </el-form-item>
        </el-form>
        <el-table
          v-loading="loading"
          :data="result?.batches.items ?? []"
          row-key="batchId"
          :empty-text="error ? '关联库存批次未加载' : '暂无关联库存批次'"
        >
          <el-table-column
            label="库存批次"
            min-width="158"
          >
            <template #default="{ row }">
              <RouterLink
                v-if="canViewStock"
                :to="inventoryLocation('material', 'batches', { batchId: row.batchId })"
                class="batch-link"
                >{{ row.batchCode }}</RouterLink
              >
              <span v-else>{{ row.batchCode }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="批次累计入库量"
            min-width="125"
            align="right"
          >
            <template #default="{ row }">
              {{ formatInventoryQuantity(row.batchInboundQuantity) }} {{ row.unit }}
            </template>
          </el-table-column>
          <el-table-column
            label="手动单价"
            min-width="120"
            align="right"
            show-overflow-tooltip
          >
            <template #default="{ row }">{{
              batchUnitPriceLabel(row.manualUnitPrice, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="默认采用"
            min-width="112"
          >
            <template #default="{ row }">{{
              row.priceSource
                ? batchPriceSourceLabels[row.priceSource as BatchPriceSource]
                : '未选择'
            }}</template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="84"
            fixed="right"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                @click="selectBatch(row)"
                >{{ canUpdate ? '编辑' : '查看' }}</el-button
              >
            </template>
          </el-table-column>
        </el-table>
        <PaginationFooter
          :total="result?.batches.total"
          :current-page="page"
          :page-size="pageSize"
          :disabled="loading"
          compact
          total-suffix="个关联批次"
          @page-change="changePage"
          @update:page-size="changePageSize"
        />
      </template>
    </div>
    <template #footer>
      <el-button
        v-if="selected"
        @click="back"
        >返回批次列表</el-button
      >
      <el-button @click="close">关闭</el-button>
    </template>
  </ElDrawer>
</template>

<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';
import {
  batchPricingPermissions,
  inventoryPermissions,
  type BatchPriceSource,
} from '@mes/contracts/inventory';
import { ElDrawer } from 'element-plus';
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type {
  PurchaseLineDto,
  PurchaseLineInventoryReconciliationDto,
  ReconciliationBatchDto,
} from '../../api/generated/api.schemas';
import {
  getPurchaseLineInventoryReconciliation,
  listPurchaseLineInventoryBatchOptions,
} from '../../api/generated/inventory-pricing';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { useAuthStore } from '../../stores/auth';
import BatchPricingPanel from '../inventory/BatchPricingPanel.vue';
import PurchaseLineInventorySummary from '../inventory/PurchaseLineInventorySummary.vue';
import {
  batchPriceSourceLabels,
  batchUnitPriceLabel,
} from '../inventory/batch-pricing-presentation';
import { inventoryLocation } from '../inventory/inventory-navigation';
import { formatInventoryQuantity } from '../inventory/inventory-presentation';
import { inventoryReadError } from '../inventory/use-inventory-list';

const props = defineProps<{
  context: Pick<PurchaseLineDto, 'id' | 'variantCode' | 'unit' | 'status'> & { purchaseNo: string };
  active: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const enabled = computed(
  () =>
    props.active &&
    auth.sessionGeneration === generation &&
    auth.hasPermission(batchPricingPermissions.view),
);
const canUpdate = computed(
  () =>
    (props.context.status === 'open' || props.context.status === 'closed') &&
    auth.hasPermission(batchPricingPermissions.update),
);
const canViewStock = computed(() => auth.hasPermission(inventoryPermissions.view));
const title = computed(() =>
  [props.context.purchaseNo, props.context.variantCode, '库存批次'].join(' · '),
);
const selected = shallowRef<{ batchId: string; batchCode: string; attach?: boolean }>();
const editor = useTemplateRef('editor');
const result = shallowRef<PurchaseLineInventoryReconciliationDto>();
const page = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const error = ref('');
const read = useLatestReadRequest(() => (loading.value = false));
let pendingRead = true;
const candidates = usePagedSearchOptions<ReconciliationBatchDto & { id: string }>({
  active: () => enabled.value && canUpdate.value && !selected.value,
  async fetchPage(query, signal) {
    const { data } = await listPurchaseLineInventoryBatchOptions(props.context.id, query, {
      signal,
      skipErrorHandling: true,
    });
    return { total: data.total, items: data.items.map((item) => ({ ...item, id: item.batchId })) };
  },
});
const candidateOptions = computed(() =>
  candidates.items.value.map((item) => ({
    value: item.batchId,
    label:
      item.physicalPurchaseOrderLineId || item.purchaseOrderLineId
        ? `${item.batchCode}（已有采购来源）`
        : item.batchCode,
    disabled: Boolean(
      item.physicalPurchaseOrderLineId || item.purchaseOrderLineId === props.context.id,
    ),
  })),
);

async function load(): Promise<void> {
  if (!enabled.value || !read.isActive()) return;
  const current = read.begin(() => enabled.value);
  pendingRead = true;
  loading.value = true;
  error.value = '';
  try {
    const { data } = await getPurchaseLineInventoryReconciliation(
      props.context.id,
      { page: page.value, pageSize: pageSize.value },
      { signal: current.signal, skipErrorHandling: true },
    );
    if (current.isCurrent()) result.value = data;
  } catch (cause) {
    if (current.isCurrent())
      error.value = inventoryReadError(cause, '批次信息读取失败，请刷新重试。');
  } finally {
    if (current.isCurrent()) {
      loading.value = false;
      pendingRead = false;
    }
  }
}

function changePage(next: number): void {
  page.value = next;
  void load();
}

function changePageSize(next: number): void {
  pageSize.value = next;
  changePage(1);
}

function selectBatch(row: ReconciliationBatchDto): void {
  selected.value = { batchId: row.batchId, batchCode: row.batchCode };
}

function attachBatch(id: string | null): void {
  if (!canUpdate.value || !result.value || !id) return;
  const row = candidates.items.value.find((item) => item.batchId === id);
  if (row && !row.physicalPurchaseOrderLineId && row.purchaseOrderLineId !== props.context.id) {
    selected.value = { batchId: row.batchId, batchCode: row.batchCode, attach: true };
  }
}

function refreshAfterSave(): void {
  pendingRead = true;
  void load();
}

watch(
  enabled,
  (value) => {
    if (value && pendingRead) void load();
    else if (!value) {
      pendingRead = true;
      read.invalidate();
    }
  },
  { immediate: true },
);

async function back(): Promise<void> {
  if ((await editor.value?.discard()) !== false) selected.value = undefined;
}

async function close(): Promise<void> {
  if ((await editor.value?.discard()) !== false) emit('close');
}
</script>

<style scoped>
:global(.purchase-line-batch-drawer.el-drawer) {
  --el-drawer-padding-primary: clamp(12px, 3vw, 20px);
}
:global(.purchase-line-batch-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.purchase-line-batches > * + * {
  margin-top: 12px;
}
.reconciliation-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.batch-link {
  color: var(--el-color-primary);
}
.loading-state {
  color: var(--el-text-color-secondary);
}
</style>
