<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';
import { taskPermissions, trackingPermissions } from '@mes/contracts/production';
import { computed, onActivated, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type {
  ProductionTaskDetailDto,
  TrackingTaskDto,
  TrackingWorkbenchDto,
} from '../../../api/generated/api.schemas';
import {
  getProductionTask,
  listProductionTaskOptions,
} from '../../../api/generated/production-tasks';
import {
  getProductionTrackingWorkbench,
  listProductionTrackingTaskOptions,
} from '../../../api/generated/production-tracking';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { useAuthStore } from '../../../stores/auth';
import { useTabsStore } from '../../../stores/tabs';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { lastOutputChange } from '../output/output-changes';
import { lastTaskChange } from '../tasks/task-changes';
import { taskStatusMeta } from '../tasks/task-presentation';
import { trackingIdPattern } from '../tracking/tracking-requests';
import ReportSummaryPanel from './ReportSummaryPanel.vue';
import { costingPermissions } from './summary-access';
import TaskProductionOverview from './TaskProductionOverview.vue';
import TaskCostSummary from './TaskCostSummary.vue';

defineOptions({ name: 'TaskSummaryPage' });
const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const canReport = computed(() => auth.hasPermission(trackingPermissions.view));
const canCost = computed(() => costingPermissions.every(auth.hasPermission));
const canReadTask = computed(() => auth.hasPermission(taskPermissions.view));
const view = ref<'reports' | 'costing'>('reports');
const taskId = ref<string | null>(null);
const pending = ref<'dirty' | 'saving' | 'clean'>('clean');
onScopeDispose(useTabsStore().registerCloseGuard('production-task-summary', () => pending.value));

function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}
watch(pending, (state, _, onCleanup) => {
  if (state === 'clean') return;
  window.addEventListener('beforeunload', warnBeforeUnload);
  onCleanup(() => window.removeEventListener('beforeunload', warnBeforeUnload));
});

async function allowDiscard() {
  if (pending.value === 'saving') return false;
  if (pending.value === 'clean') return true;
  return RouteMessageBox.confirm(
    '继续会放弃本次试算的单价选择。如已提交，请先核对核算历史。',
    '放弃本次试算',
    { type: 'warning', confirmButtonText: '放弃', cancelButtonText: '保留' },
  ).then(
    () => true,
    () => false,
  );
}

// 从生产任务直接跳回已缓存的汇总页时，同样要保护上一张任务的试算。
onScopeDispose(
  router.beforeEach((to) => {
    if (to.name === 'production-task-summary' && (to.query.taskId || null) !== taskId.value)
      return allowDiscard();
  }),
);

async function refreshTask() {
  if (await allowDiscard()) await loadTask();
}
const task = shallowRef<ProductionTaskDetailDto | null>(null);
const trackingTask = shallowRef<(TrackingTaskDto & Pick<TrackingWorkbenchDto, 'steps'>) | null>(
  null,
);
const current = computed(() => task.value ?? trackingTask.value);
const status = computed(() => current.value && taskStatusMeta(current.value.status));
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => {
  loading.value = false;
});
const active = () =>
  auth.sessionGeneration === generation && route.name === 'production-task-summary';

function taskLabel(item: {
  taskNo: string;
  productName: string | null;
  productModel?: string | null;
}) {
  return [item.taskNo, item.productName || item.productModel].filter(Boolean).join(' / ');
}
const {
  items,
  loading: searching,
  failed: searchFailed,
  hasMore,
  open,
  search,
  refresh,
  loadMore,
} = usePagedSearchOptions<{ id: string; label: string }>({
  active,
  async fetchPage(query, signal) {
    const options = { signal, skipErrorHandling: true };
    const { data } = canReadTask.value
      ? await listProductionTaskOptions(query, options)
      : await listProductionTrackingTaskOptions({ ...query, scope: 'all' }, options);
    return {
      total: data.total,
      items: data.items.map((item) => ({ id: item.id, label: taskLabel(item) })),
    };
  },
});
const options = computed(() => items.value.map(({ id, label }) => ({ value: id, label })));

async function loadTask() {
  reads.invalidate();
  pending.value = 'clean';
  stale = false;
  task.value = null;
  trackingTask.value = null;
  failed.value = false;
  const id = taskId.value;
  if (!id || !active()) return;
  const read = reads.begin(active);
  loading.value = true;
  const options = { signal: read.signal, skipErrorHandling: true };
  try {
    if (canReadTask.value) {
      const { data } = await getProductionTask(id, options);
      if (read.isCurrent()) task.value = data;
    } else {
      const { data } = await getProductionTrackingWorkbench(id, { includeSummary: false }, options);
      if (read.isCurrent()) trackingTask.value = { ...data.task, steps: data.steps };
    }
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

let stale = false;
watch(
  () => route.fullPath,
  () => {
    if (!active()) return;
    view.value =
      canCost.value && (!canReport.value || route.query.view === 'costing') ? 'costing' : 'reports';
    const id = route.query.taskId;
    const next = typeof id === 'string' && trackingIdPattern.test(id) ? id : null;
    if (taskId.value !== next) {
      taskId.value = next;
      void loadTask();
    }
  },
  { immediate: true },
);
watch([lastTaskChange, lastOutputChange], ([change, output], [previous]) => {
  if (!taskId.value || (change !== previous ? change : output)?.taskId !== taskId.value) return;
  if (active() && pending.value === 'clean') void loadTask();
  else stale = true;
});
onActivated(() => {
  if (taskId.value && pending.value === 'clean' && (stale || (!current.value && !loading.value)))
    void loadTask();
});

function openView(next: string | number, id = taskId.value) {
  void router.replace({
    name: 'production-task-summary',
    query: { view: next === 'costing' ? 'costing' : 'reports', taskId: id || undefined },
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
          v-if="canReport"
          label="报工汇总"
          name="reports"
        />
        <el-tab-pane
          v-if="canCost"
          label="用料与核算"
          name="costing"
        />
      </el-tabs>
      <div class="task-picker">
        <label for="summary-task">生产任务</label>
        <RemoteSearchSelect
          id="summary-task"
          :model-value="taskId"
          :disabled="pending === 'saving'"
          :options="options"
          :selected-label="current ? taskLabel(current) : undefined"
          :missing-selection-label="failed ? '无法读取所选任务' : '正在加载任务…'"
          :loading="searching"
          :error="searchFailed"
          :has-more="hasMore"
          :placeholder="view === 'reports' ? '全部任务' : '请选择生产任务'"
          paginated
          @search="search"
          @open="open"
          @refresh="refresh"
          @load-more="loadMore"
          @update:model-value="openView(view, $event)"
        />
        <el-tag
          v-if="status"
          :type="status.type"
          size="small"
          >{{ status.label }}</el-tag
        >
        <el-tooltip
          v-if="taskId"
          content="刷新任务数据"
        >
          <el-button
            :icon="Refresh"
            :loading="loading"
            aria-label="刷新任务数据"
            :disabled="pending === 'saving'"
            @click="refreshTask"
          />
        </el-tooltip>
      </div>
    </div>
    <el-alert
      v-if="failed"
      type="error"
      :closable="false"
      title="无法读取所选任务，请刷新或重新选择。"
    />
    <el-skeleton
      v-else-if="loading"
      :rows="4"
      animated
    />
    <TaskProductionOverview
      v-if="view === 'reports' && canReport && task"
      :key="task.id"
      :task="task"
    />
    <KeepAlive>
      <ReportSummaryPanel
        v-if="view === 'reports' && canReport && (!taskId || current)"
        :task-id="taskId"
        :task="current"
      />
    </KeepAlive>
    <KeepAlive v-if="canCost && task">
      <TaskCostSummary
        v-if="view === 'costing'"
        :key="task.id"
        :task-id="task.id"
        @pending="pending = $event"
        @refresh="refreshTask"
      />
    </KeepAlive>
    <el-empty
      v-if="view === 'costing' && !taskId"
      class="summary-panel"
      description="请选择一张生产任务，查看用料与材料费核算记录。"
    />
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
