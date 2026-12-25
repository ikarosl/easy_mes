<template>
  <section
    v-if="keywordLabel || $slots.filters"
    class="inventory-query"
    :class="{ 'query-with-refresh': refreshInQuery, 'query-with-more': $slots.filterActions }"
    :aria-label="`${label}筛选`"
  >
    <el-form
      inline
      @submit.prevent="$emit('search')"
    >
      <el-form-item
        v-if="keywordLabel"
        :label="keywordLabel"
      >
        <el-input
          v-model="keyword"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          :placeholder="placeholder"
        />
      </el-form-item>
      <slot name="filters" />
      <el-form-item>
        <el-button
          type="primary"
          native-type="submit"
          :loading="loading"
          >查询</el-button
        >
        <el-button @click="$emit('reset')">重置</el-button>
        <slot name="filterActions" />
      </el-form-item>
      <div
        v-if="$slots.extraFilters"
        class="extra-filters"
      >
        <slot name="extraFilters" />
      </div>
    </el-form>
    <InventoryListRefresh
      v-if="refreshInQuery"
      :label="`刷新${label}`"
      :loading="loading"
      @refresh="$emit('refresh')"
    />
  </section>
  <section class="inventory-table-panel">
    <TableToolbar v-if="!refreshInQuery || $slots.actions">
      <template
        v-if="$slots.actions"
        #actions
        ><slot name="actions"
      /></template>
      <template
        v-if="!refreshInQuery"
        #tools
      >
        <InventoryListRefresh
          :label="`刷新${label}`"
          :loading="loading"
          @refresh="$emit('refresh')"
        />
      </template>
    </TableToolbar>
    <InlineHint
      v-if="error"
      tone="danger"
      >{{ error }}</InlineHint
    >
    <slot />
    <PaginationFooter
      v-if="!hidePagination"
      :total="total"
      :current-page="page"
      :page-size="pageSize"
      :disabled="loading"
      :compact="compact"
      :layout="compact ? 'prev, pager, next' : undefined"
      :total-suffix="totalSuffix"
      @page-change="$emit('page-change', $event)"
      @update:page-size="$emit('page-size-change', $event)"
    />
  </section>
</template>

<script setup lang="ts">
import { inventoryMaxLength } from '@mes/contracts/inventory';
import { textLimit } from '../../text-limit';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import InventoryListRefresh from './InventoryListRefresh.vue';

defineProps<{
  label: string;
  keywordLabel?: string;
  placeholder?: string;
  loading: boolean;
  error: string;
  page: number;
  pageSize: number;
  total?: number;
  totalSuffix?: string;
  compact?: boolean;
  hidePagination?: boolean;
  refreshInQuery?: boolean;
}>();
const keyword = defineModel<string>('keyword');
defineEmits<{
  search: [];
  reset: [];
  refresh: [];
  'page-change': [number];
  'page-size-change': [number];
}>();
</script>

<style scoped>
.extra-filters :deep(.el-form-item.is-error) {
  margin-bottom: 20px;
}
.inventory-query,
.inventory-table-panel {
  margin-bottom: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.inventory-query {
  padding: 14px 16px 4px;
}

.query-with-refresh {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.inventory-query :deep(.el-form-item) {
  margin-bottom: 10px;
}

.query-with-more :deep(.el-form-item:not(:last-child)) {
  margin-right: 14px;
}

.inventory-query :deep(.el-input) {
  width: min(260px, 100%);
}

.inventory-table-panel :deep(.inline-hint) {
  margin: 0 16px 8px;
}
</style>
