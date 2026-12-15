<script setup lang="ts">
import { ArrowRight, Refresh } from '@element-plus/icons-vue';
import { reportTypeLabels, reportTypes, type ReportType } from '@mes/contracts/production';
import { toBeijingDateString } from '@mes/utils';
import { computed, defineAsyncComponent, onActivated, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { StepReportSummaryDto } from '../../../api/generated/api.schemas';
import { getProductionReportSummary } from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { formatQuantity } from '../work-orders/work-order-presentation';
import {
  groupReports,
  reportGroupLabel,
  type ReportGroup,
  type ReportGrouping,
} from './report-groups';
import { lastTrackingChange } from './tracking-requests';

const ReportSummaryChart = defineAsyncComponent(() => import('./ReportSummaryChart.vue'));
const router = useRouter();
const auth = useAuthStore();
const today = toBeijingDateString(Date.now());
const dateMode = ref<'day' | 'range'>('day');
const reportDates = ref<[string, string]>([today, today]);
const singleDate = computed({
  get: () => reportDates.value[1],
  set: (date: string) => {
    reportDates.value = [date, date];
  },
});
const reportType = ref<ReportType>();
const hasScrap = ref<boolean>();
const dateFilter = computed(() => ({
  reportType: reportType.value || undefined,
  hasScrap: hasScrap.value,
  startDate: dateMode.value === 'day' ? singleDate.value : reportDates.value[0],
  endDate: singleDate.value,
}));
const rows = shallowRef<StepReportSummaryDto[]>();
const allTasks = { id: '', label: '全部任务' };
const props = defineProps<{ taskId: string | null; taskLabel?: string }>();
const emit = defineEmits<{ selectTask: [id?: string] }>();
const selectedTaskId = computed({
  get: () => props.taskId ?? '',
  set: (id: string | undefined) => emit('selectTask', id || undefined),
});
const taskOptions = computed(() => {
  const options = new Map<string, typeof allTasks>();
  if (props.taskId)
    options.set(props.taskId, { id: props.taskId, label: props.taskLabel ?? '所选任务' });
  for (const { taskId, taskNo, productName } of rows.value ?? []) {
    options.set(taskId, { id: taskId, label: taskNo + ' / ' + productName });
  }
  return [...options.values()].sort((a, b) =>
    a.label.localeCompare(b.label, 'zh-CN', { numeric: true }),
  );
});
const filtered = computed(() => {
  const taskId = props.taskId;
  const reports = rows.value ?? [];
  return taskId ? reports.filter((row) => row.taskId === taskId) : reports;
});
const grouping = ref<ReportGrouping>('taskStep');
const groups = computed(() => groupReports(filtered.value, grouping.value));
const detailGrouping = computed(() => (grouping.value === 'taskStep' ? 'operator' : 'taskStep'));
function entryLabel(entry: StepReportSummaryDto) {
  const label = reportGroupLabel(entry, detailGrouping.value);
  return [label.subtitle, label.title, label.stepCode].filter(Boolean).join(' / ');
}
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
const totals = computed(() => {
  const tracking = { label: reportTypeLabels.tracking, quantity: 0, count: 0 };
  const auxiliary = { label: reportTypeLabels.auxiliary, quantity: 0, count: 0 };
  for (const row of filtered.value) {
    tracking.quantity += row.trackingQuantity;
    tracking.count += row.trackingCount;
    auxiliary.quantity += row.auxiliaryQuantity;
    auxiliary.count += row.auxiliaryCount;
  }
  const total = {
    label: '报工量合计',
    quantity: tracking.quantity + auxiliary.quantity,
    count: tracking.count + auxiliary.count,
  };
  return { total, tracking, auxiliary };
});

async function refresh() {
  const generation = auth.sessionGeneration;
  const read = reads.begin(() => auth.sessionGeneration === generation);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await getProductionReportSummary(dateFilter.value, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (read.isCurrent()) rows.value = data;
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  [dateFilter, lastTrackingChange],
  () => {
    rows.value = undefined;
    failed.value = false;
    if (reads.isActive()) void refresh();
  },
  { immediate: true },
);
onActivated(() => {
  if (!rows.value && !loading.value && !failed.value) void refresh();
});

function openHistory() {
  void router.push({
    name: 'production-tracking',
    query: {
      view: 'history',
      taskId: props.taskId || undefined,
      ...dateFilter.value,
      hasScrap: hasScrap.value?.toString(),
    },
  });
}
</script>

<template>
  <section
    class="summary"
    aria-labelledby="report-summary-title"
    :aria-busy="loading"
  >
    <header>
      <h2 id="report-summary-title">报工汇总</h2>
      <div class="filter date-filter">
        <label for="report-date">报工日期</label>
        <el-radio-group
          v-model="dateMode"
          aria-label="报工日期选择方式"
          size="small"
        >
          <el-radio-button value="day">单日</el-radio-button>
          <el-radio-button value="range">区间</el-radio-button>
        </el-radio-group>
        <el-date-picker
          v-if="dateMode === 'day'"
          id="report-date"
          v-model="singleDate"
          type="date"
          value-format="YYYY-MM-DD"
          :clearable="false"
        />
        <el-date-picker
          v-else
          :id="['report-date', 'report-end-date']"
          v-model="reportDates"
          type="daterange"
          value-format="YYYY-MM-DD"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          range-separator="至"
          :clearable="false"
        />
      </div>
      <div class="filter task-filter">
        <label for="report-task">生产任务</label>
        <el-select
          id="report-task"
          v-model="selectedTaskId"
          filterable
          :clearable="!!taskId"
          placeholder="全部任务"
          :loading="loading"
        >
          <el-option
            :value="allTasks.id"
            :label="allTasks.label"
          />
          <el-option
            v-for="task in taskOptions"
            :key="task.id"
            :value="task.id"
            :label="task.label"
          />
        </el-select>
      </div>
      <el-select
        aria-label="报工方式"
        style="width: 135px"
        v-model="reportType"
        clearable
        placeholder="全部报工方式"
      >
        <el-option
          v-for="kind in reportTypes"
          :key="kind"
          :label="reportTypeLabels[kind]"
          :value="kind"
        />
      </el-select>
      <el-select
        aria-label="报废情况"
        v-model="hasScrap"
        style="width: 135px"
        clearable
        placeholder="全部报废情况"
      >
        <el-option
          label="有报废"
          :value="true"
        /><el-option
          label="无报废"
          :value="false"
        />
      </el-select>
      <el-tooltip content="刷新报工汇总">
        <el-button
          text
          circle
          aria-label="刷新报工汇总"
          :icon="Refresh"
          :loading="loading"
          @click="refresh"
        />
      </el-tooltip>
    </header>
    <p
      v-if="failed"
      role="alert"
    >
      报工汇总未加载，请刷新重试。
    </p>
    <p
      v-else-if="!rows"
      role="status"
    >
      正在读取报工汇总…
    </p>
    <template v-else>
      <dl>
        <div
          v-for="(item, key) in totals"
          :key="key"
          :class="key"
        >
          <dt>{{ item.label }}</dt>
          <dd>
            <strong>{{ formatQuantity(item.quantity) }}</strong>
            <span>{{ formatQuantity(item.count) }} 笔</span>
          </dd>
        </div>
      </dl>
      <div class="tools">
        <el-radio-group
          v-model="grouping"
          aria-label="汇总方式"
        >
          <el-radio-button value="taskStep">任务 + 工序</el-radio-button>
          <el-radio-button value="operator">按操作员</el-radio-button>
        </el-radio-group>
        <el-button
          type="primary"
          link
          @click="openHistory"
        >
          按当前条件查明细 <el-icon><ArrowRight /></el-icon>
        </el-button>
      </div>
      <ReportSummaryChart
        v-if="groups.length"
        :key="grouping + '/' + (taskId || 'all')"
        :groups="groups"
      />
      <el-table
        :key="grouping"
        :data="groups"
        row-key="key"
        :empty-text="taskId ? '该任务在所选日期内暂无报工记录' : '所选日期内暂无报工记录'"
      >
        <el-table-column
          type="expand"
          width="36"
        >
          <template #default="{ row }: { row: ReportGroup }">
            <ul class="breakdown">
              <li
                v-for="entry in row.entries"
                :key="reportGroupLabel(entry, detailGrouping).key"
              >
                <span
                  >{{ entryLabel(entry) }} · 投入 {{ formatQuantity(entry.inputQuantity) }} · 报废
                  {{ formatQuantity(entry.scrapQuantity)
                  }}<template v-if="entry.adjustmentQuantity">
                    · 复点增减 {{ formatQuantity(entry.adjustmentQuantity) }}</template
                  ></span
                >
                <span
                  >{{ reportTypeLabels.tracking }}
                  {{ formatQuantity(entry.trackingQuantity) }}</span
                >
                <span
                  >{{ reportTypeLabels.auxiliary }}
                  {{ formatQuantity(entry.auxiliaryQuantity) }}</span
                >
                <strong
                  >合计
                  {{ formatQuantity(entry.trackingQuantity + entry.auxiliaryQuantity) }}</strong
                >
              </li>
            </ul>
          </template>
        </el-table-column>
        <el-table-column
          :label="grouping === 'taskStep' ? '工序 / 任务号' : '操作员'"
          min-width="175"
        >
          <template #default="{ row }">
            {{ row.title }}
            <div class="code">
              {{ row.subtitle }}<template v-if="row.stepCode"> / {{ row.stepCode }}</template>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="投入量"
          min-width="90"
          align="right"
          ><template #default="{ row }">{{
            formatQuantity(row.inputQuantity)
          }}</template></el-table-column
        >
        <el-table-column
          label="报废量"
          min-width="90"
          align="right"
          ><template #default="{ row }">{{
            formatQuantity(row.scrapQuantity)
          }}</template></el-table-column
        >
        <el-table-column
          v-if="groups.some((group) => group.adjustmentQuantity !== 0)"
          label="复点增减"
          min-width="95"
          align="right"
          ><template #default="{ row }">{{
            formatQuantity(row.adjustmentQuantity)
          }}</template></el-table-column
        >
        <el-table-column
          label="报废率"
          min-width="88"
          align="right"
          ><template #default="{ row }">{{
            row.inputQuantity
              ? ((row.scrapQuantity * 100) / row.inputQuantity).toFixed(2) + '%'
              : '—'
          }}</template></el-table-column
        >
        <el-table-column
          :label="reportTypeLabels.tracking"
          min-width="110"
          align="right"
        >
          <template #default="{ row }">{{ formatQuantity(row.trackingQuantity) }}</template>
        </el-table-column>
        <el-table-column
          :label="reportTypeLabels.auxiliary"
          min-width="96"
          align="right"
        >
          <template #default="{ row }">{{ formatQuantity(row.auxiliaryQuantity) }}</template>
        </el-table-column>
        <el-table-column
          label="报工量"
          min-width="84"
          align="right"
        >
          <template #default="{ row }">
            <strong>{{ formatQuantity(row.trackingQuantity + row.auxiliaryQuantity) }}</strong>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <footer>报废率按报废量除以投入量计算。同一件产品经过多道工序时，每道工序分别计量。</footer>
  </section>
</template>

<style scoped>
.summary {
  min-width: 0;
  container-type: inline-size;
  --tracking-color: var(--el-color-primary);
  --auxiliary-color: #15ad98;
  padding: 18px 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
header,
.tools,
dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.filter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter label {
  white-space: nowrap;
}
.date-filter :deep(.el-date-editor) {
  width: 154px;
}
.date-filter :deep(.el-date-editor--daterange) {
  width: 266px;
}
.task-filter {
  width: 336px;
  margin-left: 8px;
}
@container (max-width: 915px) {
  .filter {
    order: 1;
    width: 100%;
    margin: 4px 0 0;
  }
  .date-filter :deep(.el-date-editor) {
    flex: 1;
    min-width: 0;
  }
}
@container (max-width: 440px) {
  .date-filter {
    flex-wrap: wrap;
  }
  .date-filter :deep(.el-date-editor--daterange) {
    flex-basis: 100%;
  }
}
h2 {
  font-size: 17px;
  color: var(--el-text-color-primary);
  margin: 0 auto 0 0;
}
dl {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 24px 0 14px;
  gap: 8px;
}
dd {
  align-items: baseline;
  margin: 6px 0 0;
  overflow-wrap: anywhere;
}
dd strong {
  font-size: 30px;
  color: var(--el-text-color-primary);
}
.tracking dt::before {
  background: var(--tracking-color);
}
.auxiliary dt::before {
  background: var(--auxiliary-color);
}
.tracking dt::before,
.auxiliary dt::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 7px;
  border-radius: 50%;
}
.tools {
  justify-content: space-between;
  border-top: 1px solid var(--el-border-color-lighter);
  padding: 16px 0 12px;
}
.breakdown {
  margin: 0;
  padding: 0 12px 0 36px;
  font-size: 13px;
  list-style: none;
}
.breakdown li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 16px;
  padding: 6px 0;
}
.breakdown li span:first-child {
  margin-right: auto;
  overflow-wrap: anywhere;
}
.code,
footer,
dd span {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
footer {
  margin-top: 16px;
}
</style>
