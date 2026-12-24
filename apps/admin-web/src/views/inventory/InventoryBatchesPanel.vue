<template>
  <InventoryListPanel
    label="库存批次"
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
    <template
      v-if="!materialId"
      #filters
    >
      <el-form-item label="库存批号">
        <el-input
          v-model="batchCode"
          class="batch-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="可输入部分批号"
          @clear="search"
        />
      </el-form-item>
      <el-form-item :label="inventoryItemKindLabels[kind]">
        <el-input
          v-model="itemKeyword"
          class="batch-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="编码或名称"
          @clear="search"
        />
      </el-form-item>
      <el-form-item label="批次状态">
        <el-select
          v-model="status"
          clearable
          class="batch-status-filter"
          placeholder="全部"
          @clear="search"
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
    <template
      v-if="!materialId && kind === 'material'"
      #filterActions
    >
      <el-button
        link
        type="primary"
        :aria-expanded="moreFilters"
        @click="moreFilters = !moreFilters"
      >
        {{ moreFilters ? '收起筛选' : '更多筛选'
        }}<span v-if="!moreFilters && supplierName.trim()">（1）</span>
        <el-icon class="el-icon--right"><ArrowUp v-if="moreFilters" /><ArrowDown v-else /></el-icon>
      </el-button>
    </template>
    <template
      v-if="moreFilters"
      #extraFilters
    >
      <el-form-item label="供应商">
        <el-input
          v-model="supplierName"
          class="batch-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="供应商名称"
          @clear="search"
        />
      </el-form-item>
    </template>
    <el-table
      v-loading="loading"
      :data="result?.items ?? []"
      :row-class-name="expiryRowClass"
      row-key="id"
      :empty-text="emptyText"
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
            @click="
              $emit(
                'open-material',
                row.materialId,
                row.batchStatus === 'frozen' ? 'frozen' : 'available',
              )
            "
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
            @click="$emit('open-batch', row.id, 'transactions')"
            >{{ row.batchCode }}</el-button
          >
        </template>
      </el-table-column>
      <el-table-column
        label="有效期至"
        :width="materialId ? 112 : 130"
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
        :min-width="materialId ? 100 : 120"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.supplierName ?? '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="库位"
        :min-width="materialId ? 90 : 100"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.storageLocation || '—' }}</template>
      </el-table-column>
      <el-table-column
        label="参数"
        :min-width="materialId ? 80 : 105"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.batchParameter || '—' }}</template>
      </el-table-column>
      <el-table-column
        v-if="!materialId"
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
        :label="drawerView === 'available' ? '可用库存' : '库存'"
        min-width="100"
        align="right"
      >
        <template #default="{ row }"
          >{{
            formatInventoryQuantity(
              drawerView === 'available' ? row.availableQuantity : row.bookQuantity,
            )
          }}
          {{ row.unit }}</template
        >
      </el-table-column>
      <el-table-column
        v-if="kind === 'material' && drawerView !== 'frozen'"
        label="可分配"
        :min-width="materialId ? 90 : 100"
        align="right"
      >
        <template #default="{ row }">
          {{ formatInventoryQuantity(row.availableToAllocateQuantity) }} {{ row.unit }}
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="92"
        fixed="right"
        align="center"
      >
        <template #default="{ row }">
          <button
            type="button"
            class="text-action"
            :aria-label="`查看 ${row.batchCode} 的变更记录`"
            @click="$emit('open-batch', row.id, 'history')"
          >
            变更记录
          </button>
        </template>
      </el-table-column>
    </el-table>
  </InventoryListPanel>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue';
import {
  inventoryExpiryWarningDays,
  inventoryBatchStatusLabels,
  inventoryBatchStatuses,
  inventoryItemKindLabels,
  inventoryMaxLength,
  type InventoryBatchStatus,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { computed, ref } from 'vue';
import type {
  InventoryBatchDto,
  ListInventoryBatchesParams,
} from '../../api/generated/api.schemas';
import { listInventoryBatches } from '../../api/generated/inventory';
import { textLimit } from '../../text-limit';
import InventoryListPanel from './InventoryListPanel.vue';
import type { BatchView, MaterialStockView } from './inventory-navigation';
import { batchStatusMeta, formatInventoryQuantity } from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

const props = withDefaults(
  defineProps<{
    kind: InventoryItemKind;
    revision: number;
    materialId?: string;
    materialView?: 'available' | 'frozen';
    enabled?: boolean;
    showAllocations?: boolean;
  }>(),
  { enabled: true, materialView: 'available' },
);
const emit = defineEmits<{
  refresh: [];
  'open-material': [id: string, view: MaterialStockView];
  'open-batch': [id: string, view: BatchView];
  'open-allocations': [];
}>();
const batchCode = ref('');
const itemKeyword = ref('');
const supplierName = ref('');
const moreFilters = ref(false);
const status = ref<InventoryBatchStatus | ''>('');
const drawerView = computed(() => (props.materialId ? props.materialView : undefined));
let filters: Pick<
  ListInventoryBatchesParams,
  'batchCode' | 'itemKeyword' | 'supplierName' | 'batchStatus'
> = {};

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
          batchStatus: drawerView.value ?? filters.batchStatus,
          ...(drawerView.value === 'available' ? { positiveAvailableOnly: true } : {}),
        },
        { signal },
      );
      return data;
    },
  });

const emptyText = computed(() => {
  if (error.value) return '库存批次未加载';
  if (drawerView.value === 'available') return '暂无可用批次';
  if (drawerView.value === 'frozen') return '暂无冻结批次';
  return '当前筛选下暂无库存批次';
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
  filters = {
    batchCode: batchCode.value.trim() || undefined,
    itemKeyword: itemKeyword.value.trim() || undefined,
    supplierName: supplierName.value.trim() || undefined,
    batchStatus: status.value || undefined,
  };
  changePage(1);
}

function reset(): void {
  batchCode.value = '';
  itemKeyword.value = '';
  supplierName.value = '';
  status.value = '';
  search();
}
</script>

<style scoped>
.batch-filter {
  max-width: 184px;
}
.batch-status-filter {
  width: 124px;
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
