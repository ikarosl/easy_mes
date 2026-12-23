<script setup lang="ts">
import { reportTypeLabels } from '@mes/contracts/production';
import { BarChart, PieChart, type BarSeriesOption, type PieSeriesOption } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  type GridComponentOption,
  type TooltipComponentOption,
} from 'echarts/components';
import { init, use, type ComposeOption, type ECharts } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { PreviewReport } from './report-preview';

use([BarChart, PieChart, GridComponent, TooltipComponent, SVGRenderer]);
type ChartOptions = ComposeOption<
  BarSeriesOption | PieSeriesOption | GridComponentOption | TooltipComponentOption
>;
const props = defineProps<{ rows: PreviewReport[] }>();
const colors = ['#409eff', '#15ad98', '#f0ae46', '#8a80d9'];
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
const totals = computed(() => {
  const days = new Map<string, { date: string; tracking: number; auxiliary: number }>();
  const steps = new Map<string, { id: string; name: string; value: number }>();
  let sum = 0;
  for (const row of props.rows) {
    const day = days.get(row.date) ?? { date: row.date, tracking: 0, auxiliary: 0 };
    day.tracking += row.trackingQuantity;
    day.auxiliary += row.auxiliaryQuantity;
    days.set(row.date, day);
    const step = steps.get(row.processStepId) ?? {
      id: row.processStepId,
      name: row.stepName,
      value: 0,
    };
    const quantity = row.trackingQuantity + row.auxiliaryQuantity;
    step.value += quantity;
    sum += quantity;
    steps.set(row.processStepId, step);
  }
  return {
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    steps: [...steps.values()]
      .sort((a, b) => b.value - a.value)
      .map((step) => ({
        ...step,
        itemStyle: { color: colors[(Number(step.id) - 1) % colors.length] },
      })),
    sum,
  };
});

const daily = useTemplateRef('daily');
const share = useTemplateRef('share');
let bars: ECharts | undefined;
let ring: ECharts | undefined;
let observer: ResizeObserver;
function draw() {
  if (!daily.value?.clientWidth || !share.value?.clientWidth) return;
  bars ??= init(daily.value, undefined, { renderer: 'svg' });
  ring ??= init(share.value, undefined, { renderer: 'svg' });
  bars.resize();
  ring.resize();
  const { days, steps, sum } = totals.value;
  bars.setOption<ChartOptions>({
    animation: false,
    grid: { left: 42, top: 21, bottom: 32, right: 14 },
    tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'shadow' } },
    xAxis: {
      type: 'category',
      data: days.map((day) => day.date.slice(5)),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#dcdfe6' } },
      axisLabel: { color: '#606266' },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitNumber: 4,
      splitLine: { lineStyle: { type: 'dashed', color: '#e4e7ed' } },
    },
    series: [
      {
        type: 'bar',
        name: reportTypeLabels.tracking,
        color: colors[0],
        stack: 'quantity',
        barMaxWidth: 38,
        data: days.map((d) => d.tracking),
      },
      {
        type: 'bar',
        name: reportTypeLabels.auxiliary,
        color: colors[1],
        stack: 'quantity',
        barMaxWidth: 38,
        data: days.map((d) => d.auxiliary),
        label: {
          show: true,
          position: 'top',
          color: '#303133',
          fontWeight: 600,
          formatter: ({ dataIndex }) =>
            formatQuantity(days[dataIndex].tracking + days[dataIndex].auxiliary),
        },
      },
    ],
  });
  ring.setOption<ChartOptions>({
    animation: false,
    tooltip: { trigger: 'item', confine: true },
    series: [
      { type: 'pie', radius: ['62%', '88%'], label: { show: false }, data: sum ? steps : [] },
    ],
  });
}

onMounted(() => {
  observer = new ResizeObserver(draw);
  observer.observe(daily.value!);
  observer.observe(share.value!);
});
watch(totals, draw, { flush: 'post' });
onBeforeUnmount(() => {
  observer.disconnect();
  bars?.dispose();
  ring?.dispose();
});
</script>

<template>
  <div class="report-charts">
    <section
      class="summary-panel"
      aria-label="每日报工量"
    >
      <div class="detail-section-heading">
        <strong>每日报工量</strong>
        <div class="legend">
          <span><i :style="{ background: colors[0] }" />{{ reportTypeLabels.tracking }}</span>
          <span><i :style="{ background: colors[1] }" />{{ reportTypeLabels.auxiliary }}</span>
        </div>
      </div>
      <div
        ref="daily"
        class="daily"
        role="img"
        :aria-label="
          totals.days.map((d) => d.date + ' 报工量 ' + (d.tracking + d.auxiliary)).join('，')
        "
      />
    </section>
    <section
      class="summary-panel"
      aria-label="各工序报工占比"
    >
      <div class="detail-section-heading"><strong>各工序报工占比</strong></div>
      <div class="distribution">
        <div
          class="ring"
          aria-hidden="true"
        >
          <div
            ref="share"
            class="share"
          />
          <strong>{{ formatQuantity(totals.sum) }}</strong>
          报工量
        </div>
        <table aria-label="各工序报工量及占比">
          <tbody>
            <tr
              v-for="step in totals.steps"
              :key="step.id"
            >
              <th scope="row">
                <i :style="{ background: step.itemStyle.color }" />{{ step.name }}
              </th>
              <td>{{ formatQuantity(step.value) }}</td>
              <td>{{ totals.sum ? percent.format(step.value / totals.sum) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.report-charts {
  display: grid;
  grid-template-columns: 1.4fr minmax(340px, 1fr);
  gap: 16px;
}
.daily,
.distribution {
  height: 170px;
}
.legend,
.distribution {
  display: flex;
  gap: 16px;
  align-items: center;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.distribution {
  padding: 0 16px 12px;
}
i {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
}
.ring {
  position: relative;
  width: min(43%, 168px);
  aspect-ratio: 1;
  display: grid;
  place-content: center;
  text-align: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.ring strong {
  color: var(--el-text-color-primary);
  font-size: 19px;
}
.share {
  position: absolute;
  inset: 0;
}
table {
  flex: 1;
  border-collapse: collapse;
}
th,
td {
  padding: 7px 0;
}
th {
  font-weight: 400;
  text-align: left;
}
td {
  text-align: right;
}
td:last-child {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
@container (max-width: 740px) {
  .report-charts {
    grid-template-columns: 1fr;
  }
}
</style>
