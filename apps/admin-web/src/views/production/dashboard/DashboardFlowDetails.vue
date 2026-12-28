<template>
  <div class="details-heading">
    <strong>{{ String(step.order).padStart(2, '0') }} {{ step.name }} · {{ title }}明细</strong>
    <span v-if="metric === 'reports'">追踪卡报工和辅助报工 · 按报工时间统计</span>
    <span v-else-if="metric === 'abnormalities'">按异常登记时间统计</span>
    <span v-else>按到站时间排序，停留时间含等待时间</span>
  </div>
  <el-alert
    v-if="state.error"
    :title="state.error"
    type="error"
    :closable="false"
  >
    <el-button
      link
      @click="loadDetails"
      >重试</el-button
    >
  </el-alert>
  <el-table
    v-else
    :key="metric"
    v-loading="state.loading"
    :data="state.data?.items ?? []"
    :empty-text="emptyText"
    row-key="id"
  >
    <el-table-column
      v-if="metric === 'reports'"
      label="报工方式"
      width="106"
    >
      <template #default="{ row }: { row: DashboardStepReportDto }">{{
        reportTypeLabels[row.reportType]
      }}</template>
    </el-table-column>
    <el-table-column
      label="追踪卡号"
      min-width="175"
    >
      <template #default="{ row }">
        <router-link
          v-if="row.cardNo && canTrace"
          class="text-action"
          :to="{ name: 'production-tracking', query: { taskId, cardId: row.cardId ?? row.id } }"
          >{{ row.cardNo }}</router-link
        >
        <span v-else>{{ row.cardNo ?? '—' }}</span>
      </template>
    </el-table-column>
    <template v-if="metric === 'reports'">
      <el-table-column
        label="操作员"
        min-width="100"
      >
        <template #default="{ row }">{{ row.operatorName ?? '—' }}</template>
      </el-table-column>
      <el-table-column
        label="投入量"
        align="right"
        min-width="80"
      >
        <template #default="{ row }">{{ quantity(row.inputQuantity) }}</template>
      </el-table-column>
      <el-table-column
        label="报废量"
        align="right"
        min-width="80"
      >
        <template #default="{ row }">{{ quantity(row.scrapQuantity) }}</template>
      </el-table-column>
      <el-table-column
        label="报工量"
        align="right"
        min-width="80"
      >
        <template #default="{ row }">{{ quantity(row.reportedQuantity) }}</template>
      </el-table-column>
      <el-table-column
        label="报工时间"
        width="180"
        align="right"
      >
        <template #default="{ row }">{{ formatBeijingDateTime(row.completedAt) }}</template>
      </el-table-column>
    </template>
    <template v-else-if="metric === 'abnormalities'">
      <el-table-column
        label="异常描述"
        prop="description"
        min-width="250"
      />
      <el-table-column
        label="登记时间"
        width="180"
        align="right"
      >
        <template #default="{ row }">{{ formatBeijingDateTime(row.createdAt) }}</template>
      </el-table-column>
    </template>
    <template v-else>
      <el-table-column
        label="剩余盘量"
        min-width="105"
      >
        <template #default="{ row }">{{ quantity(row.quantity) }} {{ unit }}</template>
      </el-table-column>
      <el-table-column
        label="当前状态"
        width="100"
      >
        <template #default="{ row }: { row: DashboardCardDto }">
          <span
            :title="
              row.completedAt ? '报工时间 ' + formatBeijingDateTime(row.completedAt) : undefined
            "
            >{{ flowMetricLabels[row.stage] }}</span
          >
        </template>
      </el-table-column>
      <el-table-column
        prop="personnelName"
        label="到站登记组长"
        min-width="120"
      />
      <el-table-column
        label="停留时间"
        min-width="115"
      >
        <template #default="{ row }">
          <span :title="'到站时间 ' + formatBeijingDateTime(row.arrivedAt)">{{
            dwell(row.arrivedAt, asOf)
          }}</span>
        </template>
      </el-table-column>
      <el-table-column
        prop="abnormalityCount"
        label="本盘累计异常"
        width="115"
        align="right"
      />
    </template>
  </el-table>
  <PaginationFooter
    v-if="state.data?.total"
    :total="state.data.total"
    :current-page="page"
    :page-size="pageSize"
    :disabled="state.loading"
    @page-change="changePage"
    @update:page-size="changeSize"
  />
</template>
<script setup lang="ts">
import { reportTypeLabels, trackingPermissions } from '@mes/contracts/production';
import { formatBeijingDateTime } from '@mes/utils';
import { computed, ref, watch } from 'vue';
import type {
  DashboardCardDto,
  DashboardCardPageDto,
  DashboardStepReportDto,
  DashboardStepReportPageDto,
  DashboardStepAbnormalityPageDto,
  DashboardStepDto,
  GetDashboardFlowParams,
} from '../../../api/generated/api.schemas';
import {
  getDashboardCards,
  getDashboardStepReports,
  getDashboardStepAbnormalities,
} from '../../../api/generated/production-dashboard';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useAuthStore } from '../../../stores/auth';
import { dwell, flowMetricLabels, quantity, type FlowMetric } from './dashboard-presentation';
import { useDashboardRead } from './use-dashboard-read';

const props = defineProps<{
  taskId: string;
  step: DashboardStepDto;
  metric: FlowMetric;
  unit: string;
  asOf: string;
  range: GetDashboardFlowParams;
}>();
const auth = useAuthStore();
const canTrace = computed(() => auth.hasPermission(trackingPermissions.view));
const page = ref(1);
const pageSize = ref(10);
const details = useDashboardRead<
  DashboardCardPageDto | DashboardStepReportPageDto | DashboardStepAbnormalityPageDto
>();
const { state } = details;
const title = computed(() =>
  props.metric === 'reports' ? '报工' : flowMetricLabels[props.metric],
);
const emptyText = computed(() => {
  if (props.metric === 'reports') return '该工序在所选日期内暂无报工记录';
  if (props.metric === 'abnormalities') return '该工序在所选日期内暂无随盘异常';
  return '该工序暂无' + title.value + '的追踪卡';
});
function loadDetails() {
  const { taskId, step, range, metric } = props;
  const query = { page: page.value, pageSize: pageSize.value, stepId: step.id };
  const { startDate, endDate } = range;
  // 全部报废时，报工量为零也可能有报工记录。
  const counts = {
    all: step.cardCount,
    pending: step.pendingCount,
    transfer: step.transferCount,
    output: step.outputCount,
    abnormalities: step.abnormalityCount,
  };
  if (metric !== 'reports' && !counts[metric]) {
    details.clear();
    return;
  }
  void details.load((signal) => {
    const options = { signal, skipErrorHandling: true };
    if (metric === 'reports')
      return getDashboardStepReports(taskId, { ...query, startDate, endDate }, options);
    if (metric === 'abnormalities')
      return getDashboardStepAbnormalities(taskId, { ...query, startDate, endDate }, options);
    return getDashboardCards(
      taskId,
      { ...query, stage: metric === 'all' ? undefined : metric },
      options,
    );
  });
}
function changePage(value: number) {
  page.value = value;
  loadDetails();
}
function changeSize(value: number) {
  pageSize.value = value;
  changePage(1);
}
watch([() => props.step.id, () => props.metric], () => changePage(1), { immediate: true });
</script>
<style scoped>
.details-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
  margin: 2px 0 8px;
  font-size: 14px;
}
.details-heading span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.el-table .text-action {
  overflow-wrap: anywhere;
}
</style>
