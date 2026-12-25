<script setup lang="ts">
import { computed } from 'vue';
import type { ReportGroup, ReportGrouping } from '../tracking/report-groups';
import ReportSummaryChart from '../tracking/ReportSummaryChart.vue';
import type { StepReportSummaryDto } from '../../../api/generated/api.schemas';

const props = defineProps<{
  rows: StepReportSummaryDto[];
  groups: ReportGroup[];
  grouping: ReportGrouping;
  showDaily: boolean;
  showComparison: boolean;
}>();
const days = computed(() => {
  const totals = new Map<string, { trackingQuantity: number; auxiliaryQuantity: number }>();
  for (const row of props.rows) {
    const day = totals.get(row.reportDate) ?? { trackingQuantity: 0, auxiliaryQuantity: 0 };
    day.trackingQuantity += row.trackingQuantity;
    day.auxiliaryQuantity += row.auxiliaryQuantity;
    totals.set(row.reportDate, day);
  }
  const fullDate =
    props.rows[0]?.reportDate.slice(0, 4) !== props.rows.at(-1)?.reportDate.slice(0, 4);
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, quantities]) => ({
      title: fullDate ? date : date.slice(5),
      subtitle: '',
      ...quantities,
    }));
});
const comparisonTitle = computed(() =>
  props.grouping === 'operator' ? '操作员报工量对比' : '任务工序报工量对比',
);
const columnWidth = computed(() => (props.grouping === 'operator' ? 76 : 116));
</script>

<template>
  <div class="report-charts">
    <section
      v-if="showDaily"
      aria-label="每日报工量"
    >
      <h3>每日报工量</h3>
      <div
        role="img"
        :aria-label="
          days
            .map((d) => d.title + ' 报工量 ' + (d.trackingQuantity + d.auxiliaryQuantity))
            .join('，')
        "
      >
        <ReportSummaryChart
          :groups="days"
          :column-width="days[0]?.title.length > 5 ? 90 : 60"
        />
      </div>
    </section>
    <section
      v-if="showComparison"
      :aria-label="comparisonTitle"
      :style="{ flexBasis: Math.max(360, groups.length * columnWidth + 48) + 'px' }"
    >
      <h3>{{ comparisonTitle }}</h3>
      <ReportSummaryChart
        :key="grouping"
        :groups="groups"
        :column-width="columnWidth"
      />
    </section>
  </div>
</template>

<style scoped>
.report-charts {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 0 16px 8px;
}
section {
  min-width: 0;
  flex: 1 1 360px;
}
h3 {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 500;
  color: var(--el-text-color-regular);
}
</style>
