<template>
  <InventoryListPanel
    v-model:keyword="keyword"
    label="库存汇总"
    keyword-label="物料"
    placeholder="搜索物料编码或名称"
    :loading="loading"
    :error="error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    total-suffix="种物料"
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
      <el-button
        type="primary"
        @click="$emit('open-allocations')"
        >库存分配</el-button
      >
    </template>
    <el-table
      v-loading="loading"
      :data="result?.items ?? []"
      row-key="materialId"
      :empty-text="error ? '库存汇总未加载' : '当前筛选下暂无库存和未完成需求'"
    >
      <el-table-column
        label="物料编码 / 名称"
        min-width="200"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-material', row.materialId, 'available')"
          >
            {{ row.code }}
          </el-button>
          <div class="secondary-cell">{{ row.name }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="可用库存"
        min-width="115"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            class="quantity-link"
            link
            type="primary"
            @click="$emit('open-material', row.materialId, 'available')"
          >
            {{ formatInventoryQuantity(row.availableQuantity) }} {{ row.unit }}
          </el-button>
          <div
            v-if="!row.issuable"
            class="secondary-cell"
          >
            当前不可领用
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="冻结库存"
        min-width="125"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            class="quantity-link"
            link
            type="primary"
            @click="$emit('open-material', row.materialId, 'frozen')"
          >
            {{ formatInventoryQuantity(row.frozenQuantity) }} {{ row.unit }}
          </el-button>
          <div
            v-if="row.frozenQuantity && row.frozenQuantity !== '0'"
            class="secondary-cell"
          >
            未计入可用库存
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="可分配"
        min-width="110"
        align="right"
      >
        <template #default="{ row }">
          {{ formatInventoryQuantity(row.availableToAllocateQuantity) }} {{ row.unit }}
        </template>
      </el-table-column>
      <el-table-column
        label="未完成需求"
        min-width="120"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            class="quantity-link"
            link
            type="primary"
            @click="$emit('open-material', row.materialId, 'demand')"
          >
            {{ formatInventoryQuantity(row.outstandingQuantity) }} {{ row.unit }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column
        label="库存缺口"
        min-width="115"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            class="quantity-link"
            link
            :type="row.shortageQuantity === '0' ? 'primary' : 'danger'"
            @click="$emit('open-material', row.materialId, 'demand')"
          >
            {{ formatInventoryQuantity(row.shortageQuantity) }} {{ row.unit }}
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
.quantity-link {
  max-width: 100%;
  height: auto;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: right;
}
.secondary-cell {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
</style>
