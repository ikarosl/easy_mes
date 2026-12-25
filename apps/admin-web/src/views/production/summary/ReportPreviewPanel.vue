<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { reportTypeLabels, reportTypes, type ReportType } from '@mes/contracts/production';
import { shiftDate } from '../dashboard/dashboard-presentation';
import { groupReports, type ReportGroup, type ReportGrouping } from '../tracking/report-groups';
import { formatQuantity } from '../work-orders/work-order-presentation';
import { previewTasks } from './summary-preview';
import { operators, previewReports, processNames, reportTotals, scrapRate } from './report-preview';
import ReportPreviewDetails from './ReportPreviewDetails.vue';

const ReportPreviewCharts = defineAsyncComponent(() => import('./ReportPreviewCharts.vue'));
const props = defineProps<{ taskNo: string }>();
const task = computed(() => previewTasks.find((item) => item.taskNo === props.taskNo));
const stepOptions = computed(() =>
  task.value
    ? task.value.steps.map((name, index) => ({
        value: String(index + 1),
        label: index + 1 + '. ' + name,
      }))
    : processNames.map((name) => ({ value: name, label: name })),
);

const today = previewReports[0].date;
const weekStart = shiftDate(today, -((new Date(today).getUTCDay() + 6) % 7));
const monthStart = today.slice(0, 7) + '-01';
const monthEnd = new Date(monthStart);
monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
const periods = {
  day: [today, today],
  week: [weekStart, shiftDate(weekStart, 6)],
  month: [monthStart, monthEnd.toISOString().slice(0, 10)],
};
const dateMode = ref<keyof typeof periods | 'whole' | 'custom'>('month');
const dates = ref(periods.month);
function choosePeriod() {
  if (dateMode.value !== 'whole' && dateMode.value !== 'custom') {
    dates.value = periods[dateMode.value];
  }
}
const step = ref('');
const operator = ref('');
const method = ref<ReportType | ''>('');
const scrap = ref('');
const grouping = ref<ReportGrouping>('operator');
const groupingOptions = computed<ReportGrouping[]>(() =>
  task.value ? ['taskStep', 'operator'] : ['operator', 'taskStep'],
);
const showDetails = ref(false);

function resetFilters() {
  dateMode.value = task.value ? 'whole' : 'month';
  dates.value = periods.month;
  grouping.value = task.value ? 'taskStep' : 'operator';
  step.value = '';
  operator.value = '';
  method.value = '';
  scrap.value = '';
  showDetails.value = false;
}
watch(task, resetFilters, { immediate: true });

const rows = computed(() => {
  const [start, end] = dates.value;
  return previewReports.filter(
    (row) =>
      (dateMode.value === 'whole' || (row.date >= start && row.date <= end)) &&
      (!props.taskNo || row.taskNo === props.taskNo) &&
      (!step.value || (task.value ? row.stepId : row.stepName) === step.value) &&
      (!operator.value || row.operatorId === operator.value) &&
      (!method.value || (row.cardNo ? 'tracking' : 'auxiliary') === method.value) &&
      (!scrap.value || row.scrapQuantity > 0 === (scrap.value === 'yes')),
  );
});
const metrics = computed(() => {
  const { input, scrap, tracking, auxiliary } = reportTotals(rows.value);
  return [
    { label: '报工量', value: formatQuantity(tracking + auxiliary) },
    { label: '投入量', value: formatQuantity(input) },
    { label: '报废量', value: formatQuantity(scrap) },
    { label: '报废率', value: scrapRate(scrap, input) },
    { label: '报工笔数', value: formatQuantity(rows.value.length) },
  ];
});
const inlineBars = computed(() => Boolean(task.value) && grouping.value === 'taskStep');
const showDaily = computed(
  () =>
    (!inlineBars.value || dateMode.value !== 'whole') &&
    rows.value[0]?.date !== rows.value.at(-1)?.date,
);
const reportGroups = computed<ReportGroup[]>(() => {
  const result = groupReports(rows.value, grouping.value);
  // 查看任务全程时也列出尚未报工的工序，筛选具体记录时仅显示匹配项。
  if (
    !inlineBars.value ||
    dateMode.value !== 'whole' ||
    operator.value ||
    method.value ||
    scrap.value
  )
    return result;
  const byStep = new Map(result.map((group) => [group.entries[0].stepId, group]));
  const steps = stepOptions.value
    .filter((option) => !step.value || option.value === step.value)
    .map(
      (option) =>
        byStep.get(option.value) ?? {
          key: 'empty-step-' + option.value,
          title: option.label,
          subtitle: '',
          inputQuantity: 0,
          scrapQuantity: 0,
          trackingQuantity: 0,
          auxiliaryQuantity: 0,
          entries: [],
        },
    );
  return [...steps, ...result.filter((group) => group.entries[0].stepId === null)];
});
const maxReport = computed(() =>
  Math.max(1, ...reportGroups.value.map((row) => row.trackingQuantity + row.auxiliaryQuantity)),
);
const groups = computed(() => {
  const other = grouping.value === 'operator' ? 'taskStep' : 'operator';
  return reportGroups.value.map((group) => ({
    ...group,
    children: groupReports(group.entries, other).map((child) => ({
      ...child,
      key: group.key + ':' + child.key,
    })),
  }));
});
</script>

<template>
  <div class="reports">
    <section
      class="summary-panel"
      aria-label="报工筛选与合计"
    >
      <div class="filters">
        <div class="date-field">
          <label for="preview-report-date">报工日期</label>
          <el-radio-group
            v-model="dateMode"
            aria-label="报工日期范围"
            size="small"
            @change="choosePeriod"
          >
            <el-radio-button
              v-if="task"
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
            :id="['preview-report-date', 'preview-report-end']"
            v-model="dates"
            type="daterange"
            range-separator="至"
            value-format="YYYY-MM-DD"
            :clearable="false"
            @change="dateMode = 'custom'"
          />
          <span class="date-hint">示例以 {{ today }} 为本日</span>
        </div>
        <div>
          <label for="preview-operator">操作员</label>
          <el-select
            id="preview-operator"
            v-model="operator"
            filterable
            placeholder="全部操作员"
          >
            <el-option
              value=""
              label="全部操作员"
            />
            <el-option
              v-for="item in operators"
              :key="item.id"
              :value="item.id"
              :label="item.id + ' / ' + item.name"
            />
          </el-select>
        </div>
        <div>
          <label for="preview-report-step">工序</label>
          <el-select
            id="preview-report-step"
            v-model="step"
            placeholder="全部工序"
          >
            <el-option
              value=""
              label="全部工序"
            />
            <el-option
              v-for="item in stepOptions"
              :key="item.value"
              :value="item.value"
              :label="item.label"
            />
          </el-select>
        </div>
        <div>
          <label for="preview-report-type">报工方式</label>
          <el-select
            id="preview-report-type"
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
          <label for="preview-report-scrap">报废情况</label>
          <el-select
            id="preview-report-scrap"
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
          <dd>{{ item.value }}</dd>
        </div>
      </dl>
    </section>
    <section
      class="summary-panel"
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
          <small v-if="task">每道工序分别统计报工量，成品产出以登记为准。</small>
        </div>
        <el-button
          type="primary"
          link
          :disabled="!rows.length"
          @click="showDetails = true"
          >查看报工明细（{{ rows.length }} 笔）</el-button
        >
      </div>
      <ReportPreviewCharts
        v-if="rows.length && (!inlineBars || showDaily)"
        :rows="rows"
        :groups="groups"
        :grouping="grouping"
        :show-daily="showDaily"
        :show-comparison="!inlineBars"
      />
      <el-table
        :key="taskNo + grouping"
        :data="groups"
        row-key="key"
        empty-text="当前筛选条件下没有报工记录"
      >
        <el-table-column
          :label="grouping === 'operator' ? '操作员 / 任务工序' : '任务工序 / 操作员'"
          :min-width="task ? 180 : 223"
        >
          <template #default="{ row }">
            <span
              v-if="row.subtitle && row.subtitle !== taskNo"
              class="code"
              >{{ row.subtitle }} /
            </span>
            <span>{{ row.title }}</span>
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
    <ReportPreviewDetails
      v-if="showDetails"
      :rows="rows"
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
.filters .el-button {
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
  grid-template-columns: 1fr 44px;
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
  .filters .el-button {
    grid-column: 3;
    grid-row: 2 / 4;
    align-self: end;
  }
}
@container (max-width: 700px) {
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .filters .el-button {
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
