<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue';
import { reportTypeLabels, reportTypes, type ReportType } from '@mes/contracts/production';
import { groupReports, type ReportGrouping } from '../tracking/report-groups';
import { formatQuantity } from '../work-orders/work-order-presentation';
import { previewTasks } from './summary-preview';
import { operators, previewReports, processNames, reportTotals, scrapRate } from './report-preview';
import ReportPreviewDetails from './ReportPreviewDetails.vue';

const ReportPreviewCharts = defineAsyncComponent(() => import('./ReportPreviewCharts.vue'));
const props = defineProps<{ taskNo: string; step: string }>();
const emit = defineEmits<{ selectScope: [taskNo: string, step: string] }>();
const task = computed(() => previewTasks.find((item) => item.taskNo === props.taskNo));
const stepOptions = computed(() =>
  task.value
    ? task.value.steps.map((name, index) => ({
        value: String(index + 1),
        label: index + 1 + '. ' + name,
      }))
    : processNames.map((name) => ({ value: name, label: name })),
);

function changeTask(taskNo: string) {
  const name = task.value?.steps[Number(props.step) - 1] ?? props.step;
  const next = previewTasks.find((item) => item.taskNo === taskNo);
  if (!next) return emit('selectScope', '', name);
  // 同一道工序在不同任务中的序号可能不同，出现多次时由用户重新选。
  const index = next.steps.indexOf(name);
  const unique = index >= 0 && index === next.steps.lastIndexOf(name);
  emit('selectScope', taskNo, unique ? String(index + 1) : '');
}

function allDates(): [string, string] {
  return [previewReports[previewReports.length - 1].date, previewReports[0].date];
}
const dateMode = ref('range');
const dates = ref(allDates());
const operator = ref('');
const method = ref<ReportType | ''>('');
const scrap = ref('');
const grouping = ref<ReportGrouping>('operator');
const showDetails = ref(false);

function reset() {
  dateMode.value = 'range';
  dates.value = allDates();
  operator.value = '';
  method.value = '';
  scrap.value = '';
  emit('selectScope', '', '');
}

const rows = computed(() => {
  const [start, end] = dates.value;
  return previewReports.filter(
    (row) =>
      row.date >= (dateMode.value === 'day' ? end : start) &&
      row.date <= end &&
      (!props.taskNo || row.taskNo === props.taskNo) &&
      (!props.step || (props.taskNo ? row.stepId : row.stepName) === props.step) &&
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
const groups = computed(() => {
  const other = grouping.value === 'operator' ? 'taskStep' : 'operator';
  return groupReports(rows.value, grouping.value).map((group) => ({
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
          >
            <el-radio-button value="day">单日</el-radio-button>
            <el-radio-button value="range">区间</el-radio-button>
          </el-radio-group>
          <el-date-picker
            v-if="dateMode === 'range'"
            :id="['preview-report-date', 'preview-report-end']"
            v-model="dates"
            type="daterange"
            range-separator="至"
            value-format="YYYY-MM-DD"
            :clearable="false"
          />
          <el-date-picker
            v-else
            id="preview-report-date"
            :model-value="dates[1]"
            type="date"
            value-format="YYYY-MM-DD"
            :clearable="false"
            @update:model-value="dates = [$event, $event]"
          />
        </div>
        <div>
          <label for="preview-report-task">生产任务</label>
          <el-select
            id="preview-report-task"
            :model-value="taskNo"
            filterable
            placeholder="全部任务"
            @change="changeTask"
          >
            <template #label="{ value, label }">{{ value || label }}</template>
            <el-option
              value=""
              label="全部任务"
            />
            <el-option
              v-for="item in previewTasks"
              :key="item.taskNo"
              :value="item.taskNo"
              :label="item.taskNo + ' / ' + item.product"
            />
          </el-select>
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
            :model-value="step"
            placeholder="全部工序"
            @change="emit('selectScope', taskNo, $event)"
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
        <el-button @click="reset">重置筛选</el-button>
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
          <strong>报工汇总</strong>
          <el-radio-group
            v-model="grouping"
            size="small"
            aria-label="汇总方式"
          >
            <el-radio-button value="operator">按操作员</el-radio-button>
            <el-radio-button value="taskStep">按任务工序</el-radio-button>
          </el-radio-group>
          <div
            v-if="rows.length"
            class="legend"
          >
            <span>{{ reportTypeLabels.tracking }}</span>
            <span>{{ reportTypeLabels.auxiliary }}</span>
          </div>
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
        v-if="rows.length"
        :rows="rows"
        :groups="groups"
        :grouping="grouping"
        :show-daily="dateMode === 'range' && dates[0] !== dates[1]"
      />
      <el-table
        :key="grouping"
        :data="groups"
        row-key="key"
        empty-text="当前筛选条件下没有报工记录"
      >
        <el-table-column
          :label="grouping === 'operator' ? '操作员 / 任务工序' : '任务工序 / 操作员'"
          min-width="223"
        >
          <template #default="{ row }">
            <span
              v-if="row.subtitle"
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
          min-width="84"
        >
          <template #default="{ row }"
            ><strong>{{
              formatQuantity(row.trackingQuantity + row.auxiliaryQuantity)
            }}</strong></template
          >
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
  grid-template-columns: 1fr 1fr 1.25fr 1fr;
  gap: 12px 20px;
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
  grid-column: span 2;
}
.date-field .el-radio-group {
  flex: none;
}
.date-field :deep(.el-date-editor) {
  flex: 1;
  min-width: 0;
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
.legend span + span::before {
  background: var(--auxiliary-color);
}
.code {
  color: var(--el-text-color-secondary);
}
.reports :deep(.el-table__row--level-1) {
  background: var(--el-fill-color-lighter);
}
@container (max-width: 935px) {
  .filters {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@container (max-width: 700px) {
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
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
  .date-field {
    grid-column: span 1;
    flex-wrap: wrap;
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
