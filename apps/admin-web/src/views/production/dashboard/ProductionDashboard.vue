<template>
  <section class="dashboard">
    <div class="toolbar">
      <h1>生产看板</h1>
      <span class="toolbar-note">{{ refreshedAt ? `排期更新于 ${refreshedAt}` : '' }}</span
      ><el-button @click="openSettings">自定义看板</el-button
      ><el-button
        type="primary"
        plain
        @click="refresh"
        >刷新看板</el-button
      >
    </div>
    <div class="filter-panel">
      <el-form
        class="filters"
        label-position="left"
        @submit.prevent="applyFilters"
      >
        <el-form-item label="任务"
          ><DashboardSelect
            v-model="draft.taskId"
            kind="tasks"
            label="全部任务"
        /></el-form-item>
        <el-form-item label="产品"
          ><DashboardSelect
            v-model="draft.productId"
            kind="products"
            label="全部产品"
        /></el-form-item>
        <el-form-item label="任务状态"
          ><el-select
            v-model="draft.status"
            clearable
            placeholder="全部状态"
            ><el-option
              v-for="item in taskStatusOptions"
              :key="item.value"
              :value="item.value"
              :label="item.label" /></el-select
        ></el-form-item>
        <el-form-item class="filter-actions"
          ><el-button
            type="primary"
            native-type="submit"
            >查询</el-button
          ><el-button @click="resetFilters">重置</el-button></el-form-item
        >
      </el-form>
      <DashboardDateRange
        :range="query"
        @apply="applyDates"
      />
    </div>
    <div class="dashboard-grid">
      <section
        v-for="module in visibleModules"
        :key="module"
        ref="panels"
        :data-panel="module"
        class="panel inline-compact-pagination"
        :class="{ wide: !pairCharts || module === 'schedule' || module === 'flow' }"
      >
        <header
          v-if="
            module === 'flow' || (module === 'schedule' && (!tasks.length || schedule.state.error))
          "
        >
          <h2>{{ moduleLabels[module] }}</h2>
          <span v-if="module === 'flow'">当前选中任务</span>
        </header>
        <template v-if="module === 'schedule'">
          <el-alert
            v-if="schedule.state.error"
            :title="schedule.state.error"
            type="error"
            :closable="false"
            ><el-button
              link
              @click="loadSchedule"
              >重试</el-button
            ></el-alert
          >
          <div
            v-else
            v-loading="schedule.state.loading"
            :aria-busy="schedule.state.loading"
            class="schedule-body"
          >
            <DashboardGantt
              v-if="tasks.length"
              :items="tasks"
              :output-by-task-id="outputByTaskId"
              :lookup-output="lookupOutput"
              :loading-output="outputs.state.loading"
              :start-date="query.startDate"
              :end-date="query.endDate"
              :selected-id="selectedId"
              :can-view-flow="canTrack"
              @lookup="loadOutputs"
              @select="selectTask"
            >
              <h2>{{ moduleLabels.schedule }}</h2>
            </DashboardGantt>
            <el-empty
              v-else-if="schedule.state.data"
              :description="
                schedule.state.data.total ? '本页排期尚未创建任务' : '当前筛选范围没有任务'
              "
              :image-size="55"
            />
          </div>
          <el-alert
            v-if="outputs.state.error"
            type="warning"
            :closable="false"
            title="已确认产出未加载"
          >
            <el-button
              link
              @click="loadOutputs(lastLookup)"
              >重试</el-button
            >
          </el-alert>
          <div class="schedule-footer">
            <span
              v-if="unassignedCount"
              class="omitted"
              >本页有 {{ unassignedCount }} 条排期尚未创建任务，未在图中显示。</span
            >
            <PaginationFooter
              :total="schedule.state.data?.total ?? 0"
              compact
              total-suffix="条排期"
              :current-page="page"
              :page-size="pageSize"
              :page-sizes="[5, 10, 20]"
              :disabled="schedule.state.loading"
              @page-change="changePage"
              @update:page-size="changeSize"
            />
          </div>
        </template>
        <template v-else-if="module === 'flow'">
          <DashboardFlowTaskSelect
            :key="flowScopeKey"
            :model-value="selectedTask"
            :scope="flowScope"
            @update:model-value="chooseFlowTask"
          >
            <el-checkbox
              v-if="flowMode === 'current'"
              :model-value="onlyInProgress"
              :disabled="defaultTask.state.loading"
              @change="filterInProgress(Boolean($event))"
              >仅看有在制的任务</el-checkbox
            >
          </DashboardFlowTaskSelect>
          <el-alert
            v-if="defaultTask.state.error"
            :title="defaultTask.state.error"
            type="error"
            :closable="false"
          >
            <el-button
              link
              @click="loadDefaultTask()"
              >重试任务选择</el-button
            >
          </el-alert>
          <div v-loading="defaultTask.state.loading">
            <DashboardFlow
              ref="flowPanels"
              :mode="flowMode"
              :task-id="selectedId"
              :range="query"
              @update:mode="changeFlowMode"
            />
          </div>
        </template>
        <DashboardOutput
          v-else-if="module === 'output'"
          ref="outputPanels"
          :query="query"
        >
          <h2>{{ moduleLabels.output }}</h2>
        </DashboardOutput>
        <DashboardAbnormalities
          v-else
          ref="abnormalityPanels"
          :query="query"
        >
          <h2>{{ moduleLabels.abnormalities }}</h2>
        </DashboardAbnormalities>
      </section>
    </div>
    <RouteDialog
      v-model="settingsOpen"
      title="自定义看板"
      width="min(560px, calc(100% - 32px))"
    >
      <p class="settings-hint">选择要显示的内容并调整顺序。设置仅保存在本浏览器的当前账号下。</p>
      <div
        v-for="(module, index) in settingsOrder"
        :key="module"
        class="setting-row"
      >
        <el-checkbox
          :model-value="settingsVisible.includes(module)"
          @change="setModuleVisible(module, Boolean($event))"
          >{{ moduleLabels[module] }}</el-checkbox
        >
        <div>
          <el-button
            size="small"
            :disabled="index === 0"
            @click="move(index, -1)"
            >上移</el-button
          ><el-button
            size="small"
            :disabled="index === settingsOrder.length - 1"
            @click="move(index, 1)"
            >下移</el-button
          >
        </div>
      </div>
      <template #footer
        ><el-button
          @click="
            settingsOrder = [...modules];
            settingsVisible = [...modules];
          "
          >恢复默认</el-button
        ><el-button @click="settingsOpen = false">取消</el-button
        ><el-button
          type="primary"
          :disabled="!settingsVisible.length"
          @click="saveSettings"
          >保存布局</el-button
        ></template
      >
    </RouteDialog>
  </section>
</template>
<script setup lang="ts">
import type {
  DashboardOptionDto,
  DashboardOptionPageDto,
  DashboardScheduleItemDto,
  DashboardScheduleItemPageDto,
  GetDashboardOptionsParams,
  GetDashboardScheduleParams,
} from '../../../api/generated/api.schemas';
import {
  getDashboardOptions,
  getDashboardOutput,
  getDashboardSchedule,
} from '../../../api/generated/production-dashboard';
import RouteDialog from '../../../components/RouteDialog.vue';
import { computed, reactive, ref, onMounted, watch, nextTick, useTemplateRef } from 'vue';
import { useAuthStore } from '../../../stores/auth';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { trackingPermissions } from '@mes/contracts/production';
import { taskStatusOptions } from '../tasks/task-presentation';
import type { FlowMode } from './dashboard-presentation';
import { moduleLabels, useDashboardLayout } from './use-dashboard-layout';
import { beijingDate } from './dashboard-presentation';
import DashboardDateRange from './DashboardDateRange.vue';
import { useDashboardRead } from './use-dashboard-read';
import DashboardSelect from './DashboardSelect.vue';
import DashboardGantt from './DashboardGantt.vue';
import DashboardFlow from './DashboardFlow.vue';
import DashboardFlowTaskSelect from './DashboardFlowTaskSelect.vue';
import DashboardOutput from './DashboardOutput.vue';
import DashboardAbnormalities from './DashboardAbnormalities.vue';
defineOptions({ name: 'ProductionDashboard' });
type DashboardFilter = Pick<GetDashboardScheduleParams, 'taskId' | 'productId' | 'status'>;
type Panel = { refresh: () => Promise<void> };
const auth = useAuthStore();
const canTrack = auth.hasPermission(trackingPermissions.view);
const today = beijingDate();
const monthStart = today.slice(0, 7) + '-01';
function monthEnd(start: string, months: number): string {
  const d = new Date(start + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
const initialRange = { startDate: monthStart, endDate: monthEnd(monthStart, 1) };
const draft = reactive<DashboardFilter>({});
const query = ref<GetDashboardScheduleParams>({ ...initialRange });
const page = ref(1);
const pageSize = ref(10);
const selectedTask = ref<DashboardOptionDto | null>(null);
const selectedId = computed(() => selectedTask.value?.id ?? null);
const flowMode = ref<FlowMode>('current');
const onlyInProgress = ref(false);
const flowScope = computed<GetDashboardOptionsParams>(() => ({
  taskId: query.value.taskId,
  productId: query.value.productId,
  status: query.value.status,
  onlyInProgress: onlyInProgress.value || undefined,
}));
const flowScopeKey = computed(() => JSON.stringify(flowScope.value));
const defaultTask = useDashboardRead<DashboardOptionPageDto>();
const refreshedAt = ref('');
const schedule = useDashboardRead<DashboardScheduleItemPageDto>({
  keepPreviousData: true,
});
const tasks = computed(() => schedule.state.data?.items.filter((item) => item.taskId) ?? []);
const unassignedCount = computed(
  () => (schedule.state.data?.items.length ?? 0) - tasks.value.length,
);
const outputs = useDashboardRead<Map<string, number>>({ keepPreviousData: true });
const outputByTaskId = computed(() => outputs.state.data ?? new Map<string, number>());
// 排期与产出的排序不同。超过产出接口单页上限时，按需查单个任务，避免逐页遍历。
const outputPageSize = 100;
const lookupOutput = computed(() => (schedule.state.data?.total ?? 0) > outputPageSize);
const lastLookup = ref<string>();
const panels = useTemplateRef<HTMLElement[]>('panels');
const flowPanels = ref<Panel[]>([]);
const outputPanels = ref<Panel[]>([]);
const abnormalityPanels = ref<Panel[]>([]);
const {
  modules,
  visibleModules,
  visible,
  settingsOpen,
  settingsOrder,
  settingsVisible,
  openSettings,
  setModuleVisible,
  move,
  saveSettings,
} = useDashboardLayout(canTrack);
const pairCharts = computed(() => {
  const output = visibleModules.value.indexOf('output');
  const abnormalities = visibleModules.value.indexOf('abnormalities');
  return output >= 0 && abnormalities >= 0 && Math.abs(output - abnormalities) === 1;
});
async function loadSchedule(): Promise<void> {
  if (!visibleModules.value.includes('schedule')) return;
  outputs.clear();
  const result = await schedule.load((signal) =>
    getDashboardSchedule(
      { ...query.value, page: page.value, pageSize: pageSize.value },
      { signal, skipErrorHandling: true },
    ),
  );
  if (result) {
    refreshedAt.value = new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' });
    if (!lookupOutput.value) await loadOutputs();
  }
}
async function loadOutputs(taskId?: string): Promise<void> {
  if (!tasks.value.length) return;
  lastLookup.value = taskId;
  const filter = query.value;
  await outputs.load(async (signal) => {
    const { data } = await getDashboardOutput(
      {
        ...filter,
        taskId: taskId ?? filter.taskId,
        groupBy: 'task',
        page: 1,
        pageSize: taskId ? 1 : outputPageSize,
      },
      { signal, skipErrorHandling: true },
    );
    const quantities = new Map(outputByTaskId.value);
    for (const item of data.items) quantities.set(item.key, item.outputQuantity);
    return { data: quantities };
  });
}
async function selectTask(item: DashboardScheduleItemDto): Promise<void> {
  if (!item.taskId) return;
  onlyInProgress.value = false;
  chooseFlowTask({
    id: item.taskId,
    label: [item.taskNo, item.productName, item.workOrderNo].filter(Boolean).join(' / '),
  });
  if (!visible.value.includes('flow')) visible.value = [...visible.value, 'flow'];
  await nextTick();
  panels.value?.find((panel) => panel.dataset.panel === 'flow')?.scrollIntoView({ block: 'start' });
}
function chooseFlowTask(task: DashboardOptionDto | null): void {
  defaultTask.clear();
  selectedTask.value = task;
}
async function loadDefaultTask(preferredId?: string): Promise<void> {
  if (!visibleModules.value.includes('flow')) return;
  const scope = { ...flowScope.value, page: 1, pageSize: 1 };
  if (preferredId) {
    const preferred = await defaultTask.load((signal) =>
      getDashboardOptions(
        'tasks',
        { ...scope, taskId: preferredId },
        { signal, skipErrorHandling: true },
      ),
    );
    if (!preferred) return;
    if (preferred.items[0]) {
      selectedTask.value = preferred.items[0];
      return;
    }
  }
  const result = await defaultTask.load((signal) =>
    getDashboardOptions('tasks', scope, { signal, skipErrorHandling: true }),
  );
  if (result) selectedTask.value = result.items[0] ?? null;
}
function filterInProgress(checked: boolean): void {
  const preferredId = selectedId.value ?? undefined;
  onlyInProgress.value = checked;
  chooseFlowTask(null);
  void loadDefaultTask(preferredId);
}
function changeFlowMode(mode: FlowMode): void {
  flowMode.value = mode;
  if (mode === 'period') {
    onlyInProgress.value = false;
    defaultTask.clear();
  }
}
function applyDates(range: Pick<GetDashboardScheduleParams, 'startDate' | 'endDate'>): void {
  query.value = { ...query.value, ...range };
  page.value = 1;
  schedule.clear();
  void loadSchedule();
}
function applyFilters(): void {
  query.value = {
    ...draft,
    startDate: query.value.startDate,
    endDate: query.value.endDate,
  };
  chooseFlowTask(null);
  page.value = 1;
  schedule.clear();
  void loadSchedule();
  void loadDefaultTask();
}
function resetFilters(): void {
  draft.taskId = undefined;
  draft.productId = undefined;
  draft.status = undefined;
  applyFilters();
}
function changePage(value: number): void {
  if (schedule.state.loading || value === page.value) return;
  page.value = value;
  void loadSchedule();
}
function changeSize(value: number): void {
  if (schedule.state.loading || value === pageSize.value) return;
  pageSize.value = value;
  page.value = 1;
  void loadSchedule();
}
async function refresh(): Promise<void> {
  await Promise.all([
    loadSchedule(),
    defaultTask.state.error ? loadDefaultTask() : undefined,
    ...[...flowPanels.value, ...outputPanels.value, ...abnormalityPanels.value].map((panel) =>
      panel.refresh(),
    ),
  ]);
}
watch(visibleModules, (next, previous) => {
  if (next.includes('schedule') && !previous.includes('schedule')) void loadSchedule();
  if (next.includes('flow') && !previous.includes('flow') && !selectedId.value)
    void loadDefaultTask();
});
onMounted(async () => {
  await Promise.all([loadSchedule(), loadDefaultTask()]);
});
</script>
<style scoped>
.dashboard {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.toolbar-note {
  margin-left: auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.filter-panel {
  background: var(--el-bg-color);
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1.2fr)) minmax(190px, 1fr) auto;
  gap: 12px 20px;
  margin-bottom: 12px;
}
.filters :deep(.el-form-item) {
  margin-bottom: 0;
  min-width: 0;
}
.filters :deep(.el-select) {
  width: 100%;
}
.filter-actions {
  align-self: end;
}
.dashboard-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.panel {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 16px;
  min-width: 0;
}
.wide {
  grid-column: 1/-1;
}
.panel > header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.panel h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.panel[data-panel='output'],
.panel[data-panel='abnormalities'] {
  padding-block: 12px;
}
.panel[data-panel='output'] :deep(.el-empty),
.panel[data-panel='abnormalities'] :deep(.el-empty) {
  padding: 8px 0;
}
.panel header span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.schedule-body {
  min-height: 150px;
}
.schedule-footer {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  margin: 4px -12px -8px 0;
}
.omitted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-right: auto;
}
.setting-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.settings-hint {
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
@container (width < 810px) {
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container (width < 900px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}
@container (width < 500px) {
  .filters {
    grid-template-columns: minmax(0, 1fr);
  }
  .toolbar-note {
    width: 100%;
    order: 1;
  }
}
</style>
