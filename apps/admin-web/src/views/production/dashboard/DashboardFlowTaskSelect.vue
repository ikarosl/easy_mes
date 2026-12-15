<template>
  <div class="flow-task-picker">
    <label for="dashboard-flow-task">查看任务</label>
    <DashboardSelect
      id="dashboard-flow-task"
      kind="tasks"
      :model-value="modelValue?.id"
      :selected-label="modelValue?.label"
      :scope="scope"
      label="搜索任务号、工单号或成品"
      @selected="emit('update:modelValue', $event)"
    />
    <slot />
    <span>任务按顶部查询条件筛选，不限排期日期。</span>
  </div>
</template>
<script setup lang="ts">
import type {
  DashboardOptionDto,
  GetDashboardOptionsParams,
} from '../../../api/generated/api.schemas';
import DashboardSelect from './DashboardSelect.vue';
defineProps<{ modelValue: DashboardOptionDto | null; scope: GetDashboardOptionsParams }>();
const emit = defineEmits<{ 'update:modelValue': [task: DashboardOptionDto | null] }>();
</script>
<style scoped>
.flow-task-picker {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}
.flow-task-picker :deep(.remote-search-select) {
  width: 360px;
  max-width: 100%;
}
.flow-task-picker > span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
