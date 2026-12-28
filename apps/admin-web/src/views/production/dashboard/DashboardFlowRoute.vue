<template>
  <div
    ref="container"
    class="route-container"
  >
    <ol
      class="route-grid"
      :style="{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 224px))`,
        '--route-gap': `${routeGap}px`,
      }"
      aria-label="任务工序，按序号排列"
    >
      <li
        v-for="(step, index) in steps"
        :key="step.id"
        class="route-node"
        :class="{ selected: selectedStep === step.id }"
        :style="position(index)"
      >
        <button
          type="button"
          class="step-heading"
          @click="emit('select', step.id, defaultFlowMetric)"
        >
          <span class="step-number">{{ String(step.order).padStart(2, '0') }}</span>
          <strong :title="step.name">{{ step.name }}</strong>
          <small
            v-if="!step.required"
            class="optional"
            >不随卡</small
          >
        </button>
        <button
          v-for="row in metrics(step)"
          :key="row.key"
          type="button"
          class="metric"
          :class="row.key"
          :aria-label="`${step.order} ${step.name} · ${flowMetricLabels[row.key]} ${row.text}`"
          :aria-pressed="step.id === selectedStep && row.key === selectedMetric"
          :disabled="row.text === '—'"
          @click="emit('select', step.id, row.key)"
        >
          <span>{{ flowMetricLabels[row.key] }}</span>
          <span class="value">{{ row.text }}</span>
        </button>
        <span
          v-if="index < steps.length - 1"
          class="connector"
          :class="direction(index)"
          aria-hidden="true"
        />
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import type { DashboardStepDto } from '../../../api/generated/api.schemas';
import { computed, onBeforeUnmount, ref, watch, type CSSProperties } from 'vue';
import {
  defaultFlowMetric,
  showsCardCounts,
  flowMetricLabels,
  type FlowMetric,
  quantity,
} from './dashboard-presentation';

const props = defineProps<{
  steps: DashboardStepDto[];
  selectedStep: string | null;
  selectedMetric: FlowMetric;
  unit: string;
}>();
const emit = defineEmits<{ select: [stepId: string, metric: FlowMetric] }>();
function metrics(step: DashboardStepDto) {
  const tracked = showsCardCounts(step);
  const rows: { key: FlowMetric; text: string }[] = [];
  const amount = (key: FlowMetric, n: number, unit: string) =>
    rows.push({ key, text: tracked ? `${quantity(n)} ${unit}`.trim() : '—' });
  amount('all', step.quantity, props.unit);
  amount('pending', step.pendingCount, '盘');
  amount('transfer', step.transferCount, '盘');
  amount('output', step.outputCount, '盘');
  rows.push(
    { key: 'reports', text: quantity(step.reportedQuantity) },
    { key: 'abnormalities', text: `${quantity(step.abnormalityCount)} 条` },
  );
  return rows;
}
const container = ref<HTMLDivElement>();
const width = ref(0);
// 列数只按可用宽度计算，工序少时也保留空列，避免卡片拉伸。
const minCardWidth = 176;
const routeGap = 24;
const columns = computed(() =>
  Math.min(5, Math.max(1, Math.floor((width.value + routeGap) / (minCardWidth + routeGap)))),
);
let observer: ResizeObserver | undefined;
watch(
  container,
  (element) => {
    observer?.disconnect();
    if (!element) return;
    width.value = element.clientWidth;
    observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) width.value = entry.contentRect.width;
    });
    observer.observe(element);
  },
  { flush: 'post' },
);
onBeforeUnmount(() => observer?.disconnect());

// DOM and keyboard order follow the real route; only visual grid positions reverse.
function position(index: number): CSSProperties {
  const row = Math.floor(index / columns.value);
  const offset = index % columns.value;
  return { gridRow: row + 1, gridColumn: row % 2 ? columns.value - offset : offset + 1 };
}
function direction(index: number): 'down' | 'left' | 'right' {
  if ((index + 1) % columns.value === 0) return 'down';
  return Math.floor(index / columns.value) % 2 ? 'left' : 'right';
}
</script>

<style scoped>
.route-container {
  min-width: 0;
  padding-bottom: 12px;
}
.route-grid {
  display: grid;
  gap: var(--route-gap);
  padding: 0;
  list-style: none;
  margin: 0;
}
.route-node {
  min-width: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  padding: 8px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
}
.route-node.selected {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
button {
  display: flex;
  align-items: center;
  gap: 6px;
  border: none;
  text-align: left;
  background: none;
  cursor: pointer;
  font: inherit;
  color: inherit;
  border-radius: 4px;
  padding: 2px 4px;
  line-height: 20px;
}
button:focus-visible {
  outline: 2px solid var(--el-color-primary);
}
button:not(:disabled):hover {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}
button:disabled {
  cursor: default;
}
.step-heading {
  padding-block: 2px 4px;
  font-size: 14px;
}
.step-heading strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.step-number {
  font-size: 12px;
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
}
.selected .step-number {
  color: var(--el-color-primary);
}
.optional {
  flex-shrink: 0;
  padding: 0 4px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color);
  border-radius: 4px;
}
.metric {
  justify-content: space-between;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.metric > span:first-child {
  flex-shrink: 0;
}
.metric .value {
  min-width: 0;
  text-align: right;
  overflow-wrap: anywhere;
  color: var(--el-text-color-primary);
  font-weight: 500;
}
.metric:disabled .value {
  color: var(--el-text-color-secondary);
}
.metric.all {
  font-size: 14px;
}
.metric.all .value {
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
}
.metric.reports {
  margin-top: auto;
  position: relative;
  padding-top: 10px;
}
.metric.reports::before {
  content: '';
  position: absolute;
  left: 4px;
  right: 4px;
  top: 4px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.metric[aria-pressed='true'],
.metric[aria-pressed='true'] .value,
.metric:not(:disabled):hover .value {
  color: var(--el-color-primary-dark-2);
}
.metric[aria-pressed='true'] .value {
  font-weight: 700;
}
.connector {
  position: absolute;
  pointer-events: none;
  color: var(--el-text-color-placeholder);
}
.connector::after {
  content: '';
  position: absolute;
  width: 6px;
  height: 6px;
  border-top: 1.5px solid currentColor;
  border-right: 1.5px solid currentColor;
}
.right,
.left {
  top: 50%;
  width: calc(var(--route-gap) - 8px);
  border-top: 1.5px solid currentColor;
}
.right {
  left: calc(100% + 4px);
}
.right::after {
  right: 0;
  top: -4px;
  transform: rotate(45deg);
}
.left {
  right: calc(100% + 4px);
}
.left::after {
  left: 0;
  top: -4px;
  transform: rotate(-135deg);
}
.down {
  top: calc(100% + 4px);
  left: 50%;
  height: calc(var(--route-gap) - 8px);
  border-left: 1.5px solid currentColor;
}
.down::after {
  bottom: 0;
  left: -4px;
  transform: rotate(135deg);
}
</style>
