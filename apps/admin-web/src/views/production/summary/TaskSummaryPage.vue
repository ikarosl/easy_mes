<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { taskStatusMeta } from '../tasks/task-presentation';
import ReportPreviewPanel from './ReportPreviewPanel.vue';
import TaskProductionOverview from './TaskProductionOverview.vue';
import TaskCostSummary from './TaskCostSummary.vue';
import { previewTasks } from './summary-preview';

defineOptions({ name: 'TaskSummaryPage' });
const router = useRouter();
const route = useRoute();
const view = ref<'reports' | 'costing'>('reports');
const reportTaskNo = ref('');
const task = ref(previewTasks[0]);
const allTasks = computed(() => view.value === 'reports' && !reportTaskNo.value);
const status = computed(() => taskStatusMeta(task.value.status));
const output = computed(() => task.value.outputs.reduce((sum, row) => sum + row.quantity, 0));

watch(
  () => route.fullPath,
  () => {
    if (route.name !== 'production-task-summary') return;
    view.value = route.query.view === 'costing' ? 'costing' : 'reports';
    const selected = previewTasks.find((item) => item.taskNo === route.query.task);
    // 从全部任务切到核算时沿用上次查看的任务，返回时保留跨任务报工筛选。
    if (selected) task.value = selected;
    reportTaskNo.value = selected?.taskNo ?? '';
  },
  { immediate: true },
);

function openView(next: string | number, taskNo = reportTaskNo.value) {
  void router.replace({
    name: 'production-task-summary',
    query: { view: next === 'costing' ? 'costing' : 'reports', task: taskNo || undefined },
  });
}
</script>

<template>
  <div class="task-summary">
    <div class="summary-tabs">
      <el-tabs
        :model-value="view"
        @tab-change="openView"
      >
        <el-tab-pane
          label="报工汇总"
          name="reports"
        />
        <el-tab-pane
          label="用料与核算"
          name="costing"
        />
      </el-tabs>
      <div class="task-picker">
        <label for="summary-task">生产任务</label>
        <el-select
          id="summary-task"
          :model-value="allTasks ? '' : task.taskNo"
          filterable
          placeholder="全部任务"
          @change="openView(view, $event)"
        >
          <el-option
            v-if="view === 'reports'"
            value=""
            label="全部任务"
          />
          <el-option
            v-for="item in previewTasks"
            :key="item.taskNo"
            :value="item.taskNo"
            :label="item.taskNo + ' / ' + item.product"
          >
            {{ item.taskNo }} / {{ item.product }}
            <span class="option-status">{{ taskStatusMeta(item.status).label }}</span>
          </el-option>
        </el-select>
        <el-tag
          v-if="!allTasks"
          :type="status.type"
          size="small"
          >{{ status.label }}</el-tag
        >
      </div>
      <el-tag
        type="warning"
        size="small"
        >示例数据</el-tag
      >
    </div>

    <TaskProductionOverview
      v-if="view === 'reports' && !allTasks"
      :key="task.taskNo"
      :task="task"
      :output="output"
    />
    <KeepAlive>
      <ReportPreviewPanel
        v-if="view === 'reports'"
        :task-no="reportTaskNo"
      />
    </KeepAlive>
    <KeepAlive>
      <TaskCostSummary
        v-if="view === 'costing'"
        :key="task.taskNo"
        :task="task"
        :output="output"
      />
    </KeepAlive>
  </div>
</template>

<style scoped>
.task-summary {
  container-type: inline-size;
  font-size: var(--el-font-size-base);
  font-variant-numeric: tabular-nums;
}
.summary-tabs {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 14px;
  border-bottom: 2px solid var(--el-border-color-light);
}
.summary-tabs .el-tabs {
  flex: 1;
  min-width: 0;
  margin-bottom: -2px;
  --el-tabs-header-height: 46px;
}
.summary-tabs :deep(.el-tabs__header) {
  margin: 0;
}
.task-summary :deep(.summary-panel) {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.task-summary :deep(.detail-section-heading) {
  margin: 0;
  padding: 16px;
}
.task-summary :deep(.el-table) {
  --el-table-header-bg-color: var(--el-fill-color-light);
}
.task-summary :deep(.el-table__cell:first-child .cell) {
  padding-left: 16px;
}
.task-summary :deep(.el-table__cell:last-child .cell) {
  padding-right: 16px;
}
.task-summary :deep(.el-table__inner-wrapper::before) {
  height: 0;
}
.task-picker {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.task-picker label {
  flex: none;
  color: var(--el-text-color-regular);
}
.task-picker .el-select {
  width: 312px;
  min-width: 0;
}
.option-status {
  float: right;
  margin-left: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
@container (width < 760px) {
  .summary-tabs {
    flex-wrap: wrap;
    gap: 10px;
    padding-bottom: 12px;
  }
  .task-picker {
    order: 1;
    width: 100%;
  }
  .task-picker .el-select {
    flex: 1;
  }
}
</style>
