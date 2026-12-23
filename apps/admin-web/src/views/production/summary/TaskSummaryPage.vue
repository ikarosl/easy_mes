<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { taskStatusMeta } from '../tasks/task-presentation';
import { formatQuantity } from '../work-orders/work-order-presentation';
import TaskProductionOverview from './TaskProductionOverview.vue';
import TaskMaterialSummary from './TaskMaterialSummary.vue';
import TaskCostSummary from './TaskCostSummary.vue';
import { previewTasks } from './summary-preview';

defineOptions({ name: 'TaskSummaryPage' });
const router = useRouter();
const route = useRoute();
const view = ref('overview');
const taskNo = ref(previewTasks[0].taskNo);
const task = computed(() => previewTasks.find((item) => item.taskNo === taskNo.value)!);
const status = computed(() => taskStatusMeta(task.value.status));
const output = computed(() => task.value.outputs.reduce((sum, row) => sum + row.quantity, 0));
const inbound = computed(() =>
  task.value.outputs.reduce((sum, row) => sum + (row.inboundNo ? row.quantity : 0), 0),
);
const quantities = computed(() => [
  { label: '订单数量', value: task.value.planned },
  { label: '已确认产出', value: output.value },
  { label: '已入库', value: inbound.value },
  { label: '待入库', value: output.value - inbound.value },
]);

watch(
  () => [route.name, route.query.view],
  ([name, next]) => {
    if (name === 'production-task-summary')
      view.value = next === 'materials' || next === 'costing' ? next : 'overview';
  },
  { immediate: true },
);

function changeView(next: string | number) {
  void router.replace({
    name: 'production-task-summary',
    query: { view: next === 'overview' ? undefined : next },
  });
}
</script>

<template>
  <div class="task-summary">
    <section
      class="context summary-panel"
      aria-label="任务和产出"
    >
      <div class="task-picker">
        <div class="task-label">
          <label for="summary-task">生产任务</label>
          <el-tag
            :type="status.type"
            size="small"
            >{{ status.label }}</el-tag
          >
          <el-tag
            type="warning"
            size="small"
            >示例数据</el-tag
          >
        </div>
        <el-select
          id="summary-task"
          v-model="taskNo"
          filterable
        >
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
      </div>
      <dl>
        <div
          v-for="entry in quantities"
          :key="entry.label"
        >
          <dt>{{ entry.label }}</dt>
          <dd>{{ formatQuantity(entry.value) }} <small>pcs</small></dd>
        </div>
      </dl>
    </section>

    <el-tabs
      :model-value="view"
      @tab-change="changeView"
    >
      <el-tab-pane
        label="生产概况"
        name="overview"
      >
        <TaskProductionOverview
          :key="taskNo"
          :task="task"
        />
      </el-tab-pane>
      <el-tab-pane
        label="用料汇总"
        name="materials"
        lazy
      >
        <TaskMaterialSummary
          :key="taskNo"
          class="summary-panel"
          :materials="task.materials"
        />
      </el-tab-pane>
      <el-tab-pane
        label="成品核算"
        name="costing"
        lazy
      >
        <KeepAlive>
          <TaskCostSummary
            :key="taskNo"
            :task="task"
            :output="output"
          />
        </KeepAlive>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.task-summary {
  container-type: inline-size;
  font-size: var(--el-font-size-base);
  font-variant-numeric: tabular-nums;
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
.context {
  display: grid;
  grid-template-columns: minmax(285px, 34%) 1fr;
  gap: 24px;
  align-items: center;
  padding: 16px 20px;
  margin-bottom: 10px;
}
.task-label {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}
.task-label,
dt {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.option-status {
  float: right;
  margin-left: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
dl {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  margin: 0;
  border-left: 1px solid var(--el-border-color-lighter);
}
dl > div {
  padding-left: clamp(12px, 3cqw, 44px);
}
dd {
  margin: 6px 0 0;
  color: var(--el-text-color-primary);
  font-weight: 600;
  font-size: 24px;
}
dl > div:nth-child(2) dd {
  color: var(--el-color-primary);
}
dd small {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  font-weight: 400;
}
@container (max-width: 745px) {
  .context {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  dl {
    border: 0;
  }
  dl > div {
    padding: 0;
  }
  dd {
    font-size: 20px;
  }
}
@container (max-width: 400px) {
  dl {
    grid-template-columns: repeat(2, 1fr);
    row-gap: 12px;
  }
}
</style>
