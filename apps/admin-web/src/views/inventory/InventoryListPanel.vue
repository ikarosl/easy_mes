<template>
  <CompactFilterPanel
    v-if="keywordLabel && compactFilters"
    class="inventory-compact-query"
    :label="label + '筛选'"
    :loading="loading"
    @apply="$emit('search')"
    @clear="$emit('reset')"
  >
    <el-form-item :label="keywordLabel">
      <el-input
        v-model="keyword"
        clearable
        maxlength="120"
        :placeholder="placeholder"
      />
    </el-form-item>
    <slot name="filters" />
  </CompactFilterPanel>
  <section
    v-else-if="keywordLabel"
    class="inventory-query"
    :class="{ 'query-with-refresh': refreshInQuery }"
    :aria-label="keywordLabel"
  >
    <el-form
      inline
      @submit.prevent="$emit('search')"
    >
      <el-form-item :label="keywordLabel">
        <el-input
          v-model="keyword"
          clearable
          maxlength="120"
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
      </el-form-item>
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
import CompactFilterPanel from '../../components/CompactFilterPanel.vue';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import InventoryListRefresh from './InventoryListRefresh.vue';

defineProps<{
  label: string;
  keywordLabel?: string;
  compactFilters?: boolean;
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
.inventory-compact-query {
  margin-bottom: 12px;
}
.inventory-compact-query :deep(.el-form-item) {
  --filter-field-width: 9.5rem;
}
.inventory-compact-query :deep(.el-select) {
  width: 100%;
}
.inventory-compact-query :deep(.el-form-item.is-error) {
  margin-bottom: 16px;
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

.inventory-query :deep(.el-input) {
  width: min(260px, 100%);
}

.inventory-table-panel :deep(.inline-hint) {
  margin: 0 16px 8px;
}
</style>
