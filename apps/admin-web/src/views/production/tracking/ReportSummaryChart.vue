<script setup lang="ts">
import { reportTypeLabels } from '@mes/contracts/production';
import { BarChart, type BarSeriesOption } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  type GridComponentOption,
  type TooltipComponentOption,
} from 'echarts/components';
import { init, use, type ComposeOption, type ECharts } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { ReportGroup } from './report-groups';

use([BarChart, GridComponent, TooltipComponent, SVGRenderer]);
type ChartOptions = ComposeOption<BarSeriesOption | GridComponentOption | TooltipComponentOption>;
type ChartGroup = Pick<
  ReportGroup,
  'title' | 'subtitle' | 'stepCode' | 'trackingQuantity' | 'auxiliaryQuantity'
>;
const props = withDefaults(defineProps<{ groups: ChartGroup[]; columnWidth?: number }>(), {
  columnWidth: 116,
});
const plot = useTemplateRef('plot');
let chart: ECharts | undefined;
let observer: ResizeObserver;

function draw() {
  const element = plot.value;
  if (!element?.clientWidth) return;
  chart ??= init(element, undefined, { renderer: 'svg' });
  chart.resize();
  const colors = getComputedStyle(element);
  const { groups } = props;
  const labelWidth = Math.floor((element.clientWidth - 48) / groups.length) - 4;
  chart.setOption<ChartOptions>(
    {
      animation: false,
      grid: { top: 24, bottom: groups.some((g) => g.stepCode) ? 65 : 48, left: 40, right: 8 },
      tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'shadow' } },
      xAxis: {
        type: 'category',
        data: groups.map((g) => [g.title, g.subtitle, g.stepCode].filter(Boolean).join('\n')),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#dcdfe6' } },
        axisLabel: {
          interval: 0,
          width: labelWidth,
          overflow: 'truncate',
          lineHeight: 17,
          color: '#606266',
        },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitNumber: 4,
        splitLine: { lineStyle: { type: 'dashed', color: '#e4e7ed' } },
      },
      series: [
        {
          name: reportTypeLabels.tracking,
          type: 'bar',
          stack: 'quantity',
          barMaxWidth: 48,
          color: colors.getPropertyValue('--tracking-color').trim(),
          data: groups.map((g) => g.trackingQuantity),
        },
        {
          name: reportTypeLabels.auxiliary,
          type: 'bar',
          stack: 'quantity',
          barMaxWidth: 48,
          color: colors.getPropertyValue('--auxiliary-color').trim(),
          data: groups.map((g) => g.auxiliaryQuantity),
          label: {
            show: true,
            position: 'top',
            fontWeight: 600,
            color: '#303133',
            formatter: ({ dataIndex }) => {
              const row = groups[dataIndex]!;
              return formatQuantity(row.trackingQuantity + row.auxiliaryQuantity);
            },
          },
        },
      ],
    },
    true,
  );
}

onMounted(() => {
  observer = new ResizeObserver(draw);
  observer.observe(plot.value!);
});
watch(() => props.groups, draw, { flush: 'post' });
onBeforeUnmount(() => {
  observer.disconnect();
  chart?.dispose();
});
</script>

<template>
  <div
    class="chart-scroll"
    aria-hidden="true"
  >
    <div
      ref="plot"
      class="chart"
      :style="{ minWidth: groups.length * columnWidth + 48 + 'px' }"
    ></div>
  </div>
</template>

<style scoped>
.chart-scroll {
  overflow-x: auto;
  overflow-y: hidden;
}
.chart {
  height: 218px;
  overflow: hidden;
}
</style>
