<template>
  <el-form
    class="compact-filter-panel"
    :class="`compact-filter-panel--${layout}`"
    :aria-label="label"
    :disabled="disabled"
    label-position="top"
    :size="layout === 'dialog' ? 'small' : 'default'"
    @keydown.esc="cancelOnEscape"
    @submit.prevent="apply"
  >
    <div class="filter-fields"><slot /></div>
    <div class="filter-actions">
      <el-button @click="emit('clear')">{{ clearLabel }}</el-button>
      <el-button
        v-if="cancelLabel"
        @click="emit('cancel')"
        >{{ cancelLabel }}</el-button
      >
      <el-button
        native-type="submit"
        type="primary"
        :loading="loading"
        >{{ applyLabel }}</el-button
      >
    </div>
  </el-form>
</template>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string;
    applyLabel?: string;
    clearLabel?: string;
    cancelLabel?: string;
    loading?: boolean;
    disabled?: boolean;
    layout?: 'page' | 'dialog';
  }>(),
  {
    applyLabel: '应用筛选',
    clearLabel: '清空筛选',
    layout: 'page',
  },
);
const emit = defineEmits<{ apply: []; clear: []; cancel: [] }>();

function apply(): void {
  if (!props.disabled && !props.loading) emit('apply');
}

function cancelOnEscape(event: KeyboardEvent): void {
  if (!props.cancelLabel || props.disabled || event.isComposing || event.defaultPrevented) return;
  event.preventDefault();
  event.stopPropagation();
  emit('cancel');
}
</script>

<style scoped>
.compact-filter-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-block-size: 0;
  padding: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
  background: var(--el-bg-color);
}
.compact-filter-panel--dialog {
  max-block-size: min(320px, 45dvh);
  margin-block-end: 8px;
}
.filter-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 175px), 1fr));
  align-items: start;
  gap: 6px 10px;
  min-block-size: 0;
}
.compact-filter-panel--dialog .filter-fields {
  overflow: auto;
  overscroll-behavior: contain;
}
.compact-filter-panel--page .filter-fields {
  display: flex;
  flex-wrap: wrap;
}
.compact-filter-panel--page .filter-fields > :deep(.el-form-item) {
  flex: 0 1 var(--filter-field-width, 10rem);
  max-inline-size: 100%;
}
.filter-fields > :deep(.el-form-item) {
  min-inline-size: 0;
  margin: 0;
}
.filter-fields :deep(.el-form-item__label) {
  height: auto;
  margin-bottom: 2px;
  line-height: 1.4;
  white-space: normal;
}
.filter-actions {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}
.filter-actions > .el-button {
  margin: 0;
}
</style>
