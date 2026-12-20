<template>
  <InventoryListPanel
    v-model:keyword="keyword"
    label="库存批次"
    :keyword-label="materialId ? undefined : '库存批次'"
    :placeholder="
      kind === 'material' ? '搜索批号、供应商、物料编码或名称' : '搜索批号、成品编码或名称'
    "
    :loading="loading"
    :error="error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    :compact="Boolean(materialId)"
    total-suffix="个批次"
    @search="search"
    @reset="reset"
    @refresh="refresh"
    @page-change="changePage"
    @page-size-change="changePageSize"
  >
    <template
      v-if="showAllocations"
      #actions
    >
      <el-button @click="$emit('open-allocations')">库存分配</el-button>
    </template>
    <template #filters>
      <el-form-item label="批次状态">
        <el-select
          v-model="status"
          clearable
          class="batch-status-filter"
          placeholder="全部"
        >
          <el-option
            v-for="item in inventoryBatchStatuses"
            :key="item"
            :label="inventoryBatchStatusLabels[item]"
            :value="item"
          />
        </el-select>
      </el-form-item>
    </template>
    <el-table
      v-loading="loading"
      :data="result?.items ?? []"
      :row-class-name="expiryRowClass"
      row-key="id"
      :empty-text="error ? '库存批次未加载' : '当前筛选下暂无库存批次'"
    >
      <el-table-column
        v-if="!materialId"
        :label="inventoryItemKindLabels[kind]"
        min-width="182"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <div>{{ row.name }}</div>
          <el-button
            v-if="row.materialId"
            link
            type="primary"
            @click="$emit('open-material', row.materialId, 'available')"
          >
            {{ row.code }}
          </el-button>
          <div
            v-else
            class="secondary-cell"
          >
            {{ row.code }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="库存批号"
        min-width="140"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-batch', row.id)"
            >{{ row.batchCode }}</el-button
          >
        </template>
      </el-table-column>
      <el-table-column
        label="有效期至"
        width="130"
      >
        <template #default="{ row }">
          {{ row.expiresOn || '—' }}
          <div
            v-if="expiryLabel(row)"
            class="expiry-label"
          >
            {{ expiryLabel(row) }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="kind === 'material'"
        label="供应商"
        min-width="120"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.supplierName ?? '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="库位"
        min-width="100"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.storageLocation || '—' }}</template>
      </el-table-column>
      <el-table-column
        label="参数"
        min-width="105"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.batchParameter || '—' }}</template>
      </el-table-column>
      <el-table-column
        label="批次备注"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.batchRemark || '—' }}</template>
      </el-table-column>
      <el-table-column
        label="批次状态"
        width="94"
      >
        <template #default="{ row }">
          <el-tag :type="batchStatusMeta(row.batchStatus).type">{{
            batchStatusMeta(row.batchStatus).label
          }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="账面数量"
        min-width="100"
        align="right"
      >
        <template #default="{ row }"
          >{{ formatInventoryQuantity(row.bookQuantity ?? '0') }} {{ row.unit }}</template
        >
      </el-table-column>
      <el-table-column
        label="可用库存"
        min-width="100"
        align="right"
      >
        <template #default="{ row }"
          >{{ formatInventoryQuantity(row.availableQuantity) }} {{ row.unit }}</template
        >
      </el-table-column>
      <el-table-column
        v-if="kind === 'material'"
        label="可分配"
        min-width="100"
        align="right"
      >
        <template #default="{ row }">
          {{ formatInventoryQuantity(row.availableToAllocateQuantity) }} {{ row.unit }}
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="82"
        align="center"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-batch', row.id)"
            >查流水</el-button
          >
        </template>
      </el-table-column>
    </el-table>
  </InventoryListPanel>
</template>

<script setup lang="ts">
import {
  inventoryExpiryWarningDays,
  inventoryBatchStatusLabels,
  inventoryBatchStatuses,
  inventoryItemKindLabels,
  type InventoryBatchStatus,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { ref } from 'vue';
import type { InventoryBatchDto } from '../../api/generated/api.schemas';
import { listInventoryBatches } from '../../api/generated/inventory';
import InventoryListPanel from './InventoryListPanel.vue';
import type { MaterialStockView } from './inventory-navigation';
import { batchStatusMeta, formatInventoryQuantity } from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

const props = withDefaults(
  defineProps<{
    kind: InventoryItemKind;
    revision: number;
    materialId?: string;
    enabled?: boolean;
    showAllocations?: boolean;
  }>(),
  { enabled: true },
);
const emit = defineEmits<{
  refresh: [];
  'open-material': [id: string, view: MaterialStockView];
  'open-batch': [id: string];
  'open-allocations': [];
}>();
const keyword = ref('');
const status = ref<InventoryBatchStatus | ''>('');
let filters: { keyword?: string; batchStatus?: InventoryBatchStatus } = {};

const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => props.revision,
    enabled: () => props.enabled,
    async fetchPage(page, signal) {
      const { data } = await listInventoryBatches(
        {
          ...page,
          ...filters,
          kind: props.kind,
          materialId: props.materialId,
          batchStatus: filters.batchStatus,
          positiveAvailableOnly: undefined,
        },
        { signal },
      );
      return data;
    },
  });

function expiryRowClass({ row }: { row: InventoryBatchDto }) {
  if (row.expiryDays === null || row.expiryDays > inventoryExpiryWarningDays) return '';
  return row.expiryDays < 0 ? 'expired' : 'expiring';
}
function expiryLabel(row: InventoryBatchDto) {
  if (row.expiryDays === null || row.expiryDays > inventoryExpiryWarningDays) return '';
  if (row.expiryDays < 0) return '已过期';
  if (row.expiryDays === 0) return '今天到期';
  return `即将到期 · 剩 ${row.expiryDays} 天`;
}

function refresh(): void {
  void load();
  emit('refresh');
}

function search(): void {
  filters = { keyword: keyword.value.trim() || undefined, batchStatus: status.value || undefined };
  changePage(1);
}

function reset(): void {
  keyword.value = '';
  status.value = '';
  search();
}
</script>

<style scoped>
.batch-status-filter {
  width: 132px;
}
.secondary-cell {
  color: var(--el-text-color-secondary);
}
.el-table :deep(.expiring) {
  --el-table-tr-bg-color: #fff6cf;
  --el-table-row-hover-bg-color: #ffefad;
}
.el-table :deep(.expired) {
  --el-table-tr-bg-color: #ffe7e6;
  --el-table-row-hover-bg-color: #ffd9d6;
}
.expiry-label {
  font-size: 12px;
  color: #835600;
}
.el-table :deep(.expired .expiry-label) {
  color: #b42318;
}
</style>
