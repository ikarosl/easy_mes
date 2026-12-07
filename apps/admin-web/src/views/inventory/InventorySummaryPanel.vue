<template>
  <InventoryListPanel
    v-model:keyword="keyword"
    label="库存汇总"
    keyword-label="物料"
    placeholder="搜索物料名称、基础编码或完整编码"
    :loading="loading"
    :error="error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    total-suffix="个物料版本"
    @search="search"
    @reset="reset"
    @refresh="load"
    @page-change="changePage"
    @page-size-change="changePageSize"
  >
    <template
      v-if="showAllocations"
      #actions
    >
      <el-button @click="$emit('open-allocations')">库存分配</el-button>
    </template>
    <el-table
      v-loading="loading"
      :data="result?.items ?? []"
      row-key="materialVariantId"
      :empty-text="error ? '库存汇总未加载' : '当前筛选下暂无库存和未完成需求'"
    >
      <el-table-column
        label="完整物料编码"
        min-width="200"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-material', row.materialVariantId, 'summary')"
          >
            {{ row.code }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column
        label="物料名称"
        prop="name"
        min-width="220"
        show-overflow-tooltip
      />
      <el-table-column
        label="基本单位"
        prop="unit"
        width="100"
      />
      <el-table-column
        label="可用库存"
        width="145"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-material', row.materialVariantId, 'available')"
          >
            {{ formatInventoryQuantity(row.availableQuantity) }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column
        label="其他库存"
        width="145"
        align="right"
      >
        <template #default="{ row }">{{ formatInventoryQuantity(row.otherQuantity) }}</template>
      </el-table-column>
      <el-table-column
        label="可领用账面量"
        width="145"
        align="right"
      >
        <template #default="{ row }">
          {{ formatInventoryQuantity(row.issuableQuantity) }}
          <div
            v-if="!row.issuable"
            class="issuance-state"
          >
            当前不可领用
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="可再分配量"
        width="145"
        align="right"
      >
        <template #default="{ row }">{{
          formatInventoryQuantity(row.availableToAllocateQuantity)
        }}</template>
      </el-table-column>
      <el-table-column
        label="未完成需求"
        width="145"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-material', row.materialVariantId, 'demand')"
          >
            {{ formatInventoryQuantity(row.outstandingQuantity) }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column
        label="库存缺口"
        width="145"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            link
            :type="row.shortageQuantity === '0' ? 'primary' : 'danger'"
            @click="$emit('open-material', row.materialVariantId, 'demand')"
          >
            {{ formatInventoryQuantity(row.shortageQuantity) }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </InventoryListPanel>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { listInventoryBalances } from '../../api/generated/inventory';
import InventoryListPanel from './InventoryListPanel.vue';
import type { MaterialStockView } from './inventory-navigation';
import { formatInventoryQuantity } from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

const props = defineProps<{ revision: number; showAllocations: boolean }>();
defineEmits<{
  'open-material': [id: string, view: MaterialStockView];
  'open-allocations': [];
}>();
const keyword = ref('');
let searchedKeyword: string | undefined;
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => props.revision,
    async fetchPage(page, signal) {
      const { data } = await listInventoryBalances(
        { ...page, keyword: searchedKeyword },
        { signal },
      );
      return data;
    },
  });

function search(): void {
  searchedKeyword = keyword.value.trim() || undefined;
  changePage(1);
}

function reset(): void {
  keyword.value = '';
  search();
}
</script>

<style scoped>
.issuance-state {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
</style>
