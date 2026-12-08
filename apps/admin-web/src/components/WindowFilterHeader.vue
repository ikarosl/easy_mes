<template>
  <div class="window-filter-header">
    <div class="window-filter-row">
      <span
        :id="titleId"
        :class="titleClass"
        aria-level="2"
        class="window-filter-title"
        role="heading"
      >
        {{ title }}
      </span>
      <div
        v-if="filters.length"
        aria-label="已生效的筛选"
        class="window-filter-tags"
        role="group"
      >
        <div
          v-for="filter in filters"
          :key="filter.key"
          class="window-filter-tag"
        >
          <button
            :aria-label="`${filter.label}：${filter.value}（修改筛选）`"
            :disabled="disabled"
            :title="`${filter.label}：${filter.value}`"
            class="window-filter-edit"
            type="button"
            @click="$emit('edit', filter.key)"
          >
            {{ filter.label }}：{{ filter.value }}
          </button>
          <button
            :aria-label="`清除${filter.label}筛选`"
            :disabled="disabled"
            :title="`清除${filter.label}筛选`"
            class="window-filter-remove"
            type="button"
            @click="$emit('remove', filter.key)"
          >
            <el-icon aria-hidden="true"><Close /></el-icon>
          </button>
        </div>
      </div>
      <el-button
        :aria-expanded="expanded"
        :disabled="disabled"
        class="window-filter-trigger"
        size="small"
        @click="$emit('edit')"
      >
        {{ filterLabel
        }}<span
          v-if="filters.length"
          class="window-filter-count"
          >（{{ filters.length }}）</span
        >
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Close } from '@element-plus/icons-vue';
defineProps<{
  title: string;
  filterLabel: string;
  titleId?: string;
  titleClass?: string;
  filters: ReadonlyArray<{ key: string; label: string; value: string }>;
  expanded: boolean;
  disabled?: boolean;
}>();

defineEmits<{ edit: [key?: string]; remove: [key: string] }>();
</script>

<style scoped>
.window-filter-header {
  min-inline-size: 0;
  container: window-filter-header / inline-size;
}
.window-filter-row {
  display: flex;
  align-items: center;
  min-block-size: 28px;
  gap: 8px;
}
.window-filter-title {
  flex: 0 1 auto;
  min-inline-size: 0;
  margin: 0;
  overflow-wrap: anywhere;
  text-align: start;
}
.window-filter-trigger {
  flex: none;
}
.window-filter-tags {
  display: none;
  min-inline-size: 0;
  gap: 6px;
  overflow: hidden;
}
.window-filter-tag {
  display: flex;
  min-inline-size: 0;
  max-inline-size: 220px;
  border: 1px solid var(--el-color-primary-light-8);
  border-radius: var(--el-border-radius-base);
  background-color: var(--el-color-primary-light-9);
}
.window-filter-tag button {
  min-block-size: 24px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--el-color-primary-dark-2);
  font-family: inherit;
  font-size: var(--el-font-size-small);
}
.window-filter-tag button:enabled {
  cursor: pointer;
}
.window-filter-tag button:enabled:hover {
  background-color: var(--el-color-primary-light-8);
}
.window-filter-tag button:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}
.window-filter-tag button:disabled {
  color: var(--el-text-color-disabled);
}
.window-filter-edit {
  min-inline-size: 0;
  padding: 0 4px 0 6px;
  overflow: hidden;
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.window-filter-remove {
  display: inline-grid;
  flex: none;
  place-items: center;
  inline-size: 24px;
  padding: 0;
}
@container window-filter-header (width > 760px) {
  .window-filter-title:has(+ .window-filter-tags) {
    flex: none;
    max-inline-size: 45%;
  }
  .window-filter-tags {
    display: flex;
  }
  .window-filter-count {
    display: none;
  }
}
</style>
