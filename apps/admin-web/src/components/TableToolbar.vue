<template>
  <div class="table-toolbar">
    <div
      v-if="$slots.actions"
      class="toolbar-actions"
    >
      <slot name="actions" />
    </div>
    <div
      v-if="$slots.tools"
      class="toolbar-tools"
    >
      <slot name="tools" />
    </div>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'TableToolbar' });
</script>

<style scoped>
.table-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  min-height: 32px;
  padding: 6px 16px;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex: 1 1 0;
  min-width: 0;
}

.toolbar-tools {
  display: flex;
  align-items: center;
  margin-inline-start: auto;
  gap: 8px;
  flex-shrink: 0;
  white-space: nowrap;
}
</style>
