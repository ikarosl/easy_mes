<template>
  <section class="dashboard">
    <div class="toolbar">
      <h1>生产看板</h1>
      <span class="toolbar-note">{{
        refreshedAt ? `排期更新于 ${refreshedAt}` : '按工单和任务查看生产情况'
      }}</span
      ><el-button @click="openSettings">自定义看板</el-button
      ><el-button
        type="primary"
        plain
        @click="refresh"
        >刷新看板</el-button
      >
    </div>
    <el-form
      class="filters"
      label-position="top"
      @submit.prevent="applyFilters"
    >
      <el-form-item label="任务">
        <DashboardFilterField
          v-model="draft.taskNo"
          v-model:selected-id="draft.taskId"
          kind="tasks"
          :scope="taskScope"
          @clear="applyFilters"
        />
      </el-form-item>
      <el-form-item label="产品">
        <DashboardFilterField
          v-model="draft.productKeyword"
          v-model:selected-id="draft.productId"
          kind="products"
          @clear="applyFilters"
        />
      </el-form-item>
      <el-form-item label="任务状态"
        ><el-select
          v-model="draft.status"
          clearable
          placeholder="全部状态"
          @clear="applyFilters"
          ><el-option
            v-for="item in taskStatusOptions"
            :key="item.value"
            :value="item.value"
            :label="item.label" /></el-select
      ></el-form-item>
      <el-form-item class="filter-actions">
        <el-button
          type="primary"
          native-type="submit"
          >查询</el-button
        >
        <el-button @click="resetFilters">重置</el-button>
        <el-button
          link
          type="primary"
          :aria-expanded="moreFilters"
          @click="moreFilters = !moreFilters"
        >
          {{ moreFilters ? '收起筛选' : '更多筛选'
          }}<span v-if="!moreFilters && extraFilterCount">（{{ extraFilterCount }}）</span>
          <el-icon class="el-icon--right"
            ><ArrowUp v-if="moreFilters" /><ArrowDown v-else
          /></el-icon>
        </el-button>
      </el-form-item>
      <el-form-item
        v-show="moreFilters"
        label="工单"
      >
        <DashboardFilterField
          v-model="draft.workOrderNo"
          v-model:selected-id="draft.workOrderId"
          kind="work-orders"
          @changed="clearSelectedTask"
          @clear="applyFilters"
        />
      </el-form-item>
      <el-form-item
        v-if="moreFilters"
        label="产品型号"
      >
        <el-input
          v-model="draft.productModel"
          clearable
          v-bind="textLimit(workOrderMaxLength.keyword)"
          placeholder="可输入部分型号"
          @clear="applyFilters"
        />
      </el-form-item>
    </el-form>
    <DashboardDateRange
      :range="query"
      @apply="applyDates"
    />
    <div class="dashboard-grid">
      <section
        v-for="module in visibleModules"
        :key="module"
        ref="panels"
        :data-panel="module"
        class="panel"
        :class="{ wide: module === 'schedule' || module === 'flow' }"
      >
        <header>
          <h2>{{ moduleLabels[module] }}</h2>
          <span v-if="module === 'schedule'">按任务分页</span
          ><span v-else-if="module === 'flow'">当前选中任务</span>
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
              v-if="schedule.state.data?.items.length"
              :items="schedule.state.data.items"
              :start-date="query.startDate"
              :end-date="query.endDate"
              :selected-id="selectedId"
              :can-view-flow="canTrack"
              @select="selectTask"
            /><el-empty
              v-else-if="schedule.state.data"
              description="当前筛选范围没有排期记录"
              :image-size="55"
            />
          </div>
          <PaginationFooter
            :total="schedule.state.data?.total ?? 0"
            :current-page="page"
            :page-size="pageSize"
            :page-sizes="[3, 5, 10]"
            :disabled="schedule.state.loading"
            @page-change="changePage"
            @update:page-size="changeSize"
          />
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
        />
        <DashboardAbnormalities
          v-else
          ref="abnormalityPanels"
          :query="query"
        />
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
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue';
import { textLimit } from '../../../text-limit';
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
  getDashboardSchedule,
} from '../../../api/generated/production-dashboard';
import RouteDialog from '../../../components/RouteDialog.vue';
import { computed, reactive, ref, onMounted, watch, nextTick, useTemplateRef } from 'vue';
import { useAuthStore } from '../../../stores/auth';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { trackingPermissions, workOrderMaxLength } from '@mes/contracts/production';
import { taskStatusOptions } from '../tasks/task-presentation';
import type { FlowMode } from './dashboard-presentation';
import { moduleLabels, useDashboardLayout } from './use-dashboard-layout';
import { beijingDate } from './dashboard-presentation';
import DashboardDateRange from './DashboardDateRange.vue';
import { useDashboardRead } from './use-dashboard-read';
import DashboardFilterField from './DashboardFilterField.vue';
import DashboardGantt from './DashboardGantt.vue';
import DashboardFlow from './DashboardFlow.vue';
import DashboardFlowTaskSelect from './DashboardFlowTaskSelect.vue';
import DashboardOutput from './DashboardOutput.vue';
import DashboardAbnormalities from './DashboardAbnormalities.vue';
defineOptions({ name: 'ProductionDashboard' });
type DashboardFilter = Omit<
  GetDashboardScheduleParams,
  'startDate' | 'endDate' | 'page' | 'pageSize'
>;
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
const moreFilters = ref(false);
const extraFilterCount = computed(
  () =>
    [draft.workOrderId || draft.workOrderNo?.trim(), draft.productModel?.trim()].filter(Boolean)
      .length,
);
const taskScope = computed<GetDashboardOptionsParams>(() => ({
  workOrderId: draft.workOrderId,
  workOrderNo: draft.workOrderId ? undefined : draft.workOrderNo?.trim() || undefined,
}));
const query = ref<GetDashboardScheduleParams>({ ...initialRange });
const page = ref(1);
const pageSize = ref(3);
const selectedTask = ref<DashboardOptionDto | null>(null);
const selectedId = computed(() => selectedTask.value?.id ?? null);
const flowMode = ref<FlowMode>('current');
const onlyInProgress = ref(false);
const flowScope = computed<GetDashboardOptionsParams>(() => ({
  workOrderId: query.value.workOrderId,
  taskId: query.value.taskId,
  productId: query.value.productId,
  status: query.value.status,
  taskNo: query.value.taskNo,
  workOrderNo: query.value.workOrderNo,
  productKeyword: query.value.productKeyword,
  productModel: query.value.productModel,
  onlyInProgress: onlyInProgress.value || undefined,
}));
const flowScopeKey = computed(() => JSON.stringify(flowScope.value));
const defaultTask = useDashboardRead<DashboardOptionPageDto>();
const refreshedAt = ref('');
const schedule = useDashboardRead<DashboardScheduleItemPageDto>({
  keepPreviousData: true,
});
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
async function loadSchedule(): Promise<void> {
  if (!visibleModules.value.includes('schedule')) return;
  const result = await schedule.load((signal) =>
    getDashboardSchedule(
      { ...query.value, page: page.value, pageSize: pageSize.value },
      { signal, skipErrorHandling: true },
    ),
  );
  if (result) {
    refreshedAt.value = new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' });
  }
}
async function selectTask(item: DashboardScheduleItemDto): Promise<void> {
  if (!item.taskId) return;
  onlyInProgress.value = false;
  chooseFlowTask({
    id: item.taskId,
    code: item.taskNo,
    label: [
      item.taskNo,
      item.productName,
      item.workOrderNo,
      item.status === 'cancelled' ? '已取消' : undefined,
    ]
      .filter(Boolean)
      .join(' / '),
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
function clearSelectedTask(): void {
  if (!draft.taskId) return;
  draft.taskId = undefined;
  draft.taskNo = undefined;
}
function applyFilters(): void {
  query.value = {
    ...taskScope.value,
    taskId: draft.taskId,
    taskNo: draft.taskId ? undefined : draft.taskNo?.trim() || undefined,
    productId: draft.productId,
    productKeyword: draft.productId ? undefined : draft.productKeyword?.trim() || undefined,
    productModel: draft.productModel?.trim() || undefined,
    status: draft.status,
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
  draft.workOrderId = undefined;
  draft.taskId = undefined;
  draft.productId = undefined;
  draft.status = undefined;
  draft.workOrderNo = undefined;
  draft.taskNo = undefined;
  draft.productKeyword = undefined;
  draft.productModel = undefined;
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
  display: flex;
  flex-direction: column;
  gap: 16px;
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
.filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr)) minmax(125px, 0.55fr) auto;
  gap: 0 16px;
  background: var(--el-bg-color);
  padding: 14px 16px 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.filters :deep(.el-form-item) {
  min-width: 0;
  margin-bottom: 14px;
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
  gap: 16px;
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
.panel header span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.schedule-body {
  min-height: 150px;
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
@media (max-width: 1180px) {
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 1050px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 760px) {
  .filters {
    grid-template-columns: minmax(0, 1fr);
  }
  .toolbar-note {
    width: 100%;
    order: 1;
  }
}
</style>
