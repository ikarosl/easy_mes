<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';
import { computed, defineAsyncComponent, onActivated, ref, shallowRef, watch } from 'vue';
import { reportTypeLabels, reportTypes, type ReportType } from '@mes/contracts/production';
import type {
  GetProductionReportSummaryParams,
  StepReportSummaryDto,
} from '../../../api/generated/api.schemas';
import { getProductionReportSummary } from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { beijingDate, shiftDate } from '../dashboard/dashboard-presentation';
import { groupReports, type ReportGrouping } from '../tracking/report-groups';
import { lastTrackingChange } from '../tracking/tracking-requests';
import { formatQuantity } from '../work-orders/work-order-presentation';
import {
  allOperators,
  allSteps,
  matchReport,
  operatorOptions,
  reportGroups,
  reportTotals,
  scrapRate,
  stepOptions,
  type ReportTask,
} from './report-summary';
import ReportSummaryDetails from './ReportSummaryDetails.vue';

const ReportSummaryCharts = defineAsyncComponent(() => import('./ReportSummaryCharts.vue'));
const props = defineProps<{ taskId: string | null; task: ReportTask | null }>();
const auth = useAuthStore();
const summary = shallowRef<StepReportSummaryDto[]>();
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
const dateMode = ref<'day' | 'week' | 'month' | 'whole' | 'custom'>('month');
const dates = ref<[string, string]>([beijingDate(), beijingDate()]);

function choosePeriod() {
  const today = beijingDate();
  if (dateMode.value === 'day') dates.value = [today, today];
  if (dateMode.value === 'week') {
    const weekStart = shiftDate(today, -((new Date(today).getUTCDay() + 6) % 7));
    dates.value = [weekStart, shiftDate(weekStart, 6)];
  }
  if (dateMode.value === 'month') {
    const monthStart = today.slice(0, 7) + '-01';
    const monthEnd = new Date(monthStart);
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    dates.value = [monthStart, monthEnd.toISOString().slice(0, 10)];
  }
}
const step = shallowRef(allSteps);
const operator = shallowRef(allOperators);
const method = ref<ReportType | ''>('');
const scrap = ref('');
const grouping = ref<ReportGrouping>('operator');
const groupingOptions = computed<ReportGrouping[]>(() =>
  props.taskId ? ['taskStep', 'operator'] : ['operator', 'taskStep'],
);
const showDetails = ref(false);
function resetFilters() {
  dateMode.value = props.taskId ? 'whole' : 'month';
  choosePeriod();
  grouping.value = props.taskId ? 'taskStep' : 'operator';
  step.value = allSteps;
  operator.value = allOperators;
  method.value = '';
  scrap.value = '';
  showDetails.value = false;
}
watch(() => props.taskId, resetFilters, { immediate: true });

const filter = computed<GetProductionReportSummaryParams>(() => ({
  taskId: props.taskId ?? undefined,
  startDate: dateMode.value === 'whole' ? undefined : dates.value[0],
  endDate: dateMode.value === 'whole' ? undefined : dates.value[1],
  reportType: method.value || undefined,
  hasScrap: scrap.value ? scrap.value === 'yes' : undefined,
}));
async function refresh() {
  const generation = auth.sessionGeneration;
  const read = reads.begin(() => auth.sessionGeneration === generation);
  loading.value = true;
  failed.value = false;
  summary.value = undefined;
  try {
    const { data } = await getProductionReportSummary(filter.value, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (read.isCurrent()) summary.value = data;
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  [filter, () => props.task, lastTrackingChange],
  () => {
    summary.value = undefined;
    failed.value = false;
    showDetails.value = false;
    if (reads.isActive()) void refresh();
  },
  { immediate: true },
);
onActivated(() => {
  if (!summary.value && !failed.value && !loading.value) void refresh();
});

const operators = computed(() => operatorOptions(summary.value ?? [], operator.value));
const steps = computed(() =>
  stepOptions(summary.value ?? [], Boolean(props.taskId), props.task, step.value),
);
const detailFilter = computed(() => ({
  ...filter.value,
  ...step.value.filter,
  ...operator.value.filter,
}));
const rows = computed(() =>
  (summary.value ?? []).filter((row) => matchReport(row, detailFilter.value)),
);
const totals = computed(() => reportTotals(rows.value));
const metrics = computed(() => {
  const { input, scrap, tracking, auxiliary, count } = totals.value;
  return [
    { label: '报工量', value: formatQuantity(tracking + auxiliary) },
    { label: '投入量', value: formatQuantity(input) },
    { label: '报废量', value: formatQuantity(scrap) },
    { label: '报废率', value: scrapRate(scrap, input) },
    { label: '报工笔数', value: formatQuantity(count) },
  ];
});

const inlineBars = computed(() => Boolean(props.taskId) && grouping.value === 'taskStep');
const showDaily = computed(
  () =>
    (!inlineBars.value || dateMode.value !== 'whole') &&
    rows.value[0]?.reportDate !== rows.value.at(-1)?.reportDate,
);
const groups = computed(() => {
  // 单任务全程默认列出尚未报工的工序，筛选具体报工后仅显示匹配项。
  const showEmpty =
    summary.value &&
    inlineBars.value &&
    dateMode.value === 'whole' &&
    !operator.value.key &&
    !method.value &&
    !scrap.value;
  const taskSteps = showEmpty
    ? props.task?.steps.filter((s) => !step.value.key || step.value.key === s.id)
    : [];
  const other = grouping.value === 'operator' ? 'taskStep' : 'operator';
  return reportGroups(rows.value, grouping.value, taskSteps ?? []).map((group) => ({
    ...group,
    children: groupReports(group.entries, other).map((child) => ({
      ...child,
      key: group.key + ':' + child.key,
    })),
  }));
});
const maxReport = computed(() =>
  groups.value.reduce((max, row) => Math.max(max, row.trackingQuantity + row.auxiliaryQuantity), 1),
);
</script>

<template>
  <div class="reports">
    <section
      class="summary-panel"
      aria-label="报工筛选与合计"
    >
      <div class="filters">
        <div class="date-field">
          <label for="summary-report-date">报工日期</label>
          <el-radio-group
            v-model="dateMode"
            aria-label="报工日期范围"
            size="small"
            @change="choosePeriod"
          >
            <el-radio-button
              v-if="taskId"
              value="whole"
              >任务全程</el-radio-button
            >
            <el-radio-button value="day">本日</el-radio-button>
            <el-radio-button value="week">本周</el-radio-button>
            <el-radio-button value="month">本月</el-radio-button>
            <el-radio-button value="custom">自定义</el-radio-button>
          </el-radio-group>
          <el-date-picker
            v-if="dateMode !== 'whole'"
            :id="['summary-report-date', 'summary-report-end']"
            v-model="dates"
            type="daterange"
            range-separator="至"
            value-format="YYYY-MM-DD"
            :clearable="false"
            @change="dateMode = 'custom'"
          />
          <span class="date-hint">按北京时间统计</span>
          <el-tooltip content="刷新报工汇总">
            <el-button
              :icon="Refresh"
              :loading="loading"
              aria-label="刷新报工汇总"
              @click="refresh"
            />
          </el-tooltip>
        </div>
        <div>
          <label for="summary-operator">操作员</label>
          <el-select
            id="summary-operator"
            v-model="operator"
            value-key="key"
            filterable
            placeholder="全部操作员"
          >
            <el-option
              v-for="item in operators"
              :key="item.key"
              :value="item"
              :label="item.label"
            />
          </el-select>
        </div>
        <div>
          <label for="summary-report-step">工序</label>
          <el-select
            id="summary-report-step"
            v-model="step"
            value-key="key"
            filterable
            placeholder="全部工序"
          >
            <el-option
              v-for="item in steps"
              :key="item.key"
              :value="item"
              :label="item.label"
            />
          </el-select>
        </div>
        <div>
          <label for="summary-report-type">报工方式</label>
          <el-select
            id="summary-report-type"
            v-model="method"
            placeholder="全部"
          >
            <el-option
              value=""
              label="全部"
            />
            <el-option
              v-for="kind in reportTypes"
              :key="kind"
              :value="kind"
              :label="reportTypeLabels[kind]"
            />
          </el-select>
        </div>
        <div>
          <label for="summary-report-scrap">报废情况</label>
          <el-select
            id="summary-report-scrap"
            v-model="scrap"
            placeholder="全部"
          >
            <el-option
              value=""
              label="全部"
            />
            <el-option
              value="yes"
              label="有报废"
            />
            <el-option
              value="no"
              label="无报废"
            />
          </el-select>
        </div>
        <el-button @click="resetFilters">重置筛选</el-button>
      </div>
      <dl aria-label="报工合计">
        <div
          v-for="item in metrics"
          :key="item.label"
        >
          <dt>{{ item.label }}</dt>
          <dd>{{ summary ? item.value : '—' }}</dd>
        </div>
      </dl>
    </section>
    <section
      class="summary-panel"
      v-loading="loading"
      aria-label="报工汇总"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <el-radio-group
            v-model="grouping"
            size="small"
            aria-label="汇总方式"
          >
            <el-radio-button
              v-for="option in groupingOptions"
              :key="option"
              :value="option"
            >
              {{ option === 'operator' ? '按操作员' : '按任务工序' }}
            </el-radio-button>
          </el-radio-group>
          <div
            v-if="rows.length"
            class="legend"
          >
            <span>{{ reportTypeLabels.tracking }}</span>
            <span>{{ reportTypeLabels.auxiliary }}</span>
          </div>
          <small v-if="taskId">每道工序分别统计报工量，成品产出以登记为准。</small>
        </div>
        <el-button
          type="primary"
          link
          :disabled="!rows.length"
          @click="showDetails = true"
          >查看报工明细（{{ summary ? formatQuantity(totals.count) : '—' }} 笔）</el-button
        >
      </div>
      <ReportSummaryCharts
        v-if="rows.length && (!inlineBars || showDaily)"
        :rows="rows"
        :groups="groups"
        :grouping="grouping"
        :show-daily="showDaily"
        :show-comparison="!inlineBars"
      />
      <el-table
        :key="(taskId ?? '') + grouping"
        :data="groups"
        row-key="key"
        :empty-text="failed ? '报工汇总未加载，请刷新' : '当前筛选条件下没有报工记录'"
      >
        <el-table-column
          :label="grouping === 'operator' ? '操作员 / 任务工序' : '任务工序 / 操作员'"
          :min-width="taskId ? 180 : 223"
        >
          <template #default="{ row }">
            <span
              v-if="row.subtitle && row.subtitle !== task?.taskNo"
              class="code"
              >{{ row.subtitle }} /
            </span>
            <span>{{ row.title }}</span>
            <span
              v-if="row.stepCode"
              class="code"
            >
              / {{ row.stepCode }}</span
            >
          </template>
        </el-table-column>
        <el-table-column
          prop="inputQuantity"
          label="投入量"
          align="right"
          min-width="78"
        />
        <el-table-column
          prop="scrapQuantity"
          label="报废量"
          align="right"
          min-width="78"
        />
        <el-table-column
          label="报废率"
          align="right"
          min-width="84"
        >
          <template #default="{ row }">{{
            scrapRate(row.scrapQuantity, row.inputQuantity)
          }}</template>
        </el-table-column>
        <el-table-column
          prop="trackingQuantity"
          label="追踪卡报工"
          align="right"
          min-width="108"
        />
        <el-table-column
          prop="auxiliaryQuantity"
          label="辅助报工"
          align="right"
          min-width="96"
        />
        <el-table-column
          label="报工量"
          align="right"
          :min-width="inlineBars ? 184 : 84"
        >
          <template #default="{ row }">
            <div :class="{ reported: inlineBars }">
              <div
                v-if="inlineBars"
                class="bar"
                aria-hidden="true"
              >
                <i :style="{ width: (row.trackingQuantity / maxReport) * 100 + '%' }" />
                <i :style="{ width: (row.auxiliaryQuantity / maxReport) * 100 + '%' }" />
              </div>
              <strong>{{ formatQuantity(row.trackingQuantity + row.auxiliaryQuantity) }}</strong>
            </div>
          </template>
        </el-table-column>
      </el-table>
    </section>
    <ReportSummaryDetails
      v-if="showDetails"
      :filter="detailFilter"
      @close="showDetails = false"
    />
  </div>
</template>

<style scoped>
.reports {
  --tracking-color: var(--el-color-primary);
  --auxiliary-color: #15ad98;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
.filters {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr)) auto;
  gap: 12px 16px;
  padding: 16px 20px;
}
.filters > div {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.filters > div > label {
  flex: 0 0 56px;
  color: var(--el-text-color-regular);
}
.filters > .el-button {
  justify-self: end;
}
.date-field {
  grid-column: 1 / -1;
  flex-wrap: wrap;
}
.date-field :deep(.el-date-editor) {
  flex: 0 1 256px;
  min-width: 0;
}
.date-field .el-button {
  margin-left: auto;
}
.date-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
dl {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  margin: 0;
  padding: 14px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
dl > div {
  padding-left: 20px;
}
dl > div + div {
  border-left: 1px solid var(--el-border-color-lighter);
}
dt,
.code {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
dd {
  margin: 4px 0 0;
  font-size: 23px;
  font-weight: 600;
}
dl > div:first-child dd {
  color: var(--el-color-primary);
}
.detail-section-label {
  gap: 12px;
}
.legend {
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.legend span::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
  background: var(--tracking-color);
}
.reported {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 10px;
  align-items: center;
  padding-left: 8px;
}
.bar {
  display: flex;
  overflow: hidden;
  height: 8px;
  border-radius: 4px;
  background: var(--el-fill-color);
}
.bar i:first-child {
  background: var(--tracking-color);
}
.legend span + span::before,
.bar i:last-child {
  background: var(--auxiliary-color);
}
.code {
  color: var(--el-text-color-secondary);
}
.reports :deep(.el-table__row--level-1) {
  background: var(--el-fill-color-lighter);
}
@container (max-width: 895px) {
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr)) auto;
  }
  .filters > .el-button {
    grid-column: 3;
    grid-row: 2 / 4;
    align-self: end;
  }
}
@container (max-width: 700px) {
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .filters > .el-button {
    grid-column: 1 / -1;
    grid-row: auto;
  }
  dl > div {
    padding-left: 12px;
  }
  dd {
    font-size: 19px;
  }
}
@container (max-width: 480px) {
  .filters {
    grid-template-columns: minmax(0, 1fr);
  }
  .date-field :deep(.el-date-editor) {
    flex-basis: 100%;
  }
  dl {
    grid-template-columns: repeat(3, 1fr);
    row-gap: 12px;
  }
}
</style>
