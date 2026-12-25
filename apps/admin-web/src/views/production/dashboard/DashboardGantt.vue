<template>
  <div class="gantt-tools">
    <slot />
    <div class="legend">
      <span><i class="planned" />计划</span>
      <span><i class="actual" />实际</span>
      <span><i class="delayed" />延期区段</span>
    </div>
    <span class="scope-hint">计划或实际生产时间与所选日期有重叠，计划日期不全的任务也显示。</span>
    <div class="controls">
      <el-button-group size="small">
        <el-button
          :disabled="zoomLevel <= minZoom"
          @click="zoomLevel--"
          >缩小</el-button
        >
        <el-button
          :disabled="zoomLevel >= 4"
          @click="zoomLevel++"
          >放大</el-button
        >
      </el-button-group>
      <el-button
        size="small"
        :disabled="!includesToday"
        @click="today"
        >回到今天</el-button
      >
    </div>
  </div>
  <div
    ref="viewport"
    class="gantt-scroll"
    tabindex="0"
    aria-label="任务排期时间轴"
    @scroll.passive="syncScroll"
  >
    <div
      class="chart"
      :class="{ 'has-flow': canViewFlow }"
      :style="{
        '--label-width': labelWidth + 'px',
        '--tick-width': tickDays * zoom + 'px',
        '--today': todayPosition + 'px',
        width: labelWidth + timelineWidth + 'px',
      }"
    >
      <div class="timeline-row head">
        <div class="fixed-label">
          <span class="task-name">任务号 / 产品</span>
          <span class="status">任务状态</span>
          <span
            class="output"
            title="已确认产出按任务累计，不限所选日期"
            >累计产出 / 订单数量</span
          >
          <span
            v-if="canViewFlow"
            class="flow"
            >工序</span
          >
        </div>
        <div class="axis">
          <span
            v-for="tick in ticks"
            :key="tick.date"
            :style="{ left: tick.left + 'px' }"
            :title="tick.date"
            >{{ tick.date.slice(5) }}</span
          >
          <span
            v-if="includesToday"
            class="today"
            :style="{ left: todayLabelLeft + 'px' }"
            :title="beijingDate()"
            >今天</span
          >
        </div>
      </div>
      <div
        v-for="row in rows"
        :key="row.item.taskId ?? undefined"
        class="timeline-row task"
        :class="{ selected: canViewFlow && selectedId && row.item.taskId === selectedId }"
      >
        <div class="fixed-label">
          <div class="task-name">
            <strong :title="row.item.taskNo ?? ''">{{ row.item.taskNo }}</strong>
            <small :title="row.item.productName">{{ row.item.productName }}</small>
          </div>
          <div class="status">
            <span :class="row.item.status">{{ taskStatus(row.item) }}</span>
            <small
              v-if="row.delayLabel"
              class="delay-label"
              >{{ row.delayLabel }}</small
            >
          </div>
          <div class="output">
            <button
              v-if="
                lookupOutput &&
                row.output === undefined &&
                row.item.taskId &&
                row.item.unit &&
                row.item.status !== 'cancelled'
              "
              type="button"
              class="text-action"
              :disabled="loadingOutput"
              :aria-label="row.item.taskNo + ' 查询已确认产出'"
              @click="$emit('lookup', row.item.taskId)"
            >
              查询
            </button>
            <strong v-else>{{ row.output === undefined ? '—' : quantity(row.output) }}</strong>
            <span class="divider"> / </span>{{ quantity(row.item.plannedQuantity) }}
            <small>{{ row.item.unit }}</small>
          </div>
          <button
            v-if="canViewFlow"
            type="button"
            class="flow text-action"
            :aria-label="
              row.item.taskNo +
              (row.item.taskId === selectedId ? ' 当前任务，查看工序' : ' 查看工序')
            "
            @click="$emit('select', row.item)"
          >
            {{ row.item.taskId === selectedId ? '当前任务' : '查看工序' }}
          </button>
        </div>
        <div
          class="track"
          :class="{ 'show-today': includesToday }"
        >
          <template v-if="row.planBar">
            <div
              class="bar planned"
              :style="row.planBar.style"
              :title="row.planBar.title"
            />
            <span
              v-if="planLabels.has(row.planBar)"
              class="plan-label"
              :style="planLabels.get(row.planBar)"
              :title="row.planBar.title"
              >{{ row.planBar.label }}</span
            >
          </template>
          <span
            v-else
            class="missing"
            :style="noticePosition"
            :title="planDates(row.item.planStartDate, row.item.planEndDate)"
            >{{ planNotice(row.item) }}</span
          >
          <div
            v-if="row.actualBar"
            class="bar actual"
            :style="row.actualBar"
            :title="actualDates(row.item)"
          />
          <div
            v-if="row.delayedBar"
            class="bar actual delayed"
            :style="row.delayedBar"
            :title="row.delayLabel + ' · ' + actualDates(row.item)"
          />
        </div>
      </div>
    </div>
  </div>
  <span
    ref="shortLabelMeasure"
    class="plan-label label-measure"
    aria-hidden="true"
    >00-00 至 00-00</span
  >
  <span
    ref="longLabelMeasure"
    class="plan-label label-measure"
    aria-hidden="true"
    >0000-00-00 至 0000-00-00</span
  >
  <p class="hint">已确认产出按任务累计。实际时段从开工算到结束或当前时间，包含等待时间。</p>
</template>
<script setup lang="ts">
import { formatBeijingDateTime } from '@mes/utils';
import type { DashboardScheduleItemDto } from '../../../api/generated/api.schemas';
import { computed, ref, watch } from 'vue';
import type { CSSProperties } from 'vue';
import {
  beijingDate,
  dateValue,
  shiftDate,
  dayMilliseconds,
  taskScheduleDelay,
  taskStatus,
  quantity,
} from './dashboard-presentation';
const props = defineProps<{
  items: DashboardScheduleItemDto[];
  outputByTaskId: ReadonlyMap<string, number>;
  lookupOutput: boolean;
  loadingOutput: boolean;
  startDate: string;
  endDate: string;
  selectedId: string | null;
  canViewFlow: boolean;
}>();
defineEmits<{ select: [item: DashboardScheduleItemDto]; lookup: [taskId: string] }>();
const zoomLevel = ref(0);
const viewport = ref<HTMLDivElement>();
const shortLabelMeasure = ref<HTMLSpanElement>();
const longLabelMeasure = ref<HTMLSpanElement>();
const shortLabelWidth = ref(0);
const longLabelWidth = ref(0);
const viewportWidth = ref(0);
const scrollLeft = ref(0);
const labelGap = 6;
const labelWidth = computed(() => {
  const fullWidth = props.canViewFlow ? 484 : 414;
  if (viewportWidth.value >= 750) return fullWidth;
  return Math.max(185, Math.min(280, Math.floor(viewportWidth.value * 0.55)));
});
const visibleWidth = computed(() => Math.max(130, viewportWidth.value - labelWidth.value));
const noticePosition = computed(() => ({ left: `${scrollLeft.value + 10}px` }));
function syncScroll(): void {
  scrollLeft.value = viewport.value?.scrollLeft ?? 0;
}
watch(
  viewport,
  (element, _, onCleanup) => {
    if (!element) return;
    const measure = () => {
      viewportWidth.value = element.clientWidth;
      shortLabelWidth.value = Math.ceil(
        shortLabelMeasure.value?.getBoundingClientRect().width ?? 0,
      );
      longLabelWidth.value = Math.ceil(longLabelMeasure.value?.getBoundingClientRect().width ?? 0);
      syncScroll();
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (shortLabelMeasure.value) observer.observe(shortLabelMeasure.value);
    if (longLabelMeasure.value) observer.observe(longLabelMeasure.value);
    onCleanup(() => observer.disconnect());
  },
  { flush: 'post' },
);
const days = computed(() =>
  Math.max(
    1,
    Math.round((dateValue(props.endDate) - dateValue(props.startDate)) / dayMilliseconds) + 1,
  ),
);
// 首页按整月适配，长区间留出每周日期的宽度。
const fitDayWidth = computed(() => visibleWidth.value / days.value);
const minZoom = computed(() => (fitDayWidth.value < 12 ? -1 : 0));
const zoom = computed(() =>
  Math.max(fitDayWidth.value, Math.max(12, fitDayWidth.value) * 1.5 ** zoomLevel.value),
);
const timelineWidth = computed(() => days.value * zoom.value);
const tickDays = computed(() => (zoom.value >= 56 ? 1 : zoom.value >= 20 ? 3 : 7));
const todayPosition = computed(
  () => ((dateValue(beijingDate()) - dateValue(props.startDate)) / dayMilliseconds) * zoom.value,
);
const includesToday = computed(
  () => todayPosition.value >= 0 && todayPosition.value < timelineWidth.value,
);
const todayLabelLeft = computed(() =>
  Math.max(0, Math.min(todayPosition.value - 18, timelineWidth.value - 36)),
);
const ticks = computed(() =>
  Array.from({ length: Math.ceil(days.value / tickDays.value) }, (_, index) => ({
    date: shiftDate(props.startDate, index * tickDays.value),
    left: index * tickDays.value * zoom.value,
  })).filter(
    (tick) =>
      tick.left + 43 <= timelineWidth.value &&
      (!includesToday.value ||
        tick.left + 48 < todayLabelLeft.value ||
        tick.left > todayLabelLeft.value + 36),
  ),
);
type BarBounds = { left: number; width: number };
type PlannedBar = BarBounds & {
  style: CSSProperties;
  label: string;
  title: string;
  showsYears: boolean;
};
const rows = computed(() => {
  const now = Date.now();
  return props.items.map((item) => {
    const delay = taskScheduleDelay(item, now);
    const actualStart = Date.parse(item.startedAt ?? '');
    const actualEnd = item.endedAt ? Date.parse(item.endedAt) : now;
    return {
      item,
      output: item.taskId ? props.outputByTaskId.get(item.taskId) : undefined,
      planBar: plannedBar(item.planStartDate, item.planEndDate),
      actualBar: bar(actualStart, actualEnd),
      delayedBar:
        delay && delay.overdueFrom < actualEnd
          ? bar(Math.max(actualStart, delay.overdueFrom), actualEnd)
          : undefined,
      delayLabel: delay?.label,
    };
  });
});
const planLabels = computed(() => {
  const labels = new Map<PlannedBar, CSSProperties>();
  for (const { planBar } of rows.value) {
    if (!planBar) continue;
    const style = placePlanLabel(planBar);
    if (style) labels.set(planBar, style);
  }
  return labels;
});
function placePlanLabel(plan: PlannedBar): CSSProperties | undefined {
  const left = scrollLeft.value;
  const right = Math.min(timelineWidth.value, left + visibleWidth.value);
  const width = plan.showsYears ? longLabelWidth.value : shortLabelWidth.value;
  const barEnd = plan.left + plan.width;
  const visibleStart = Math.max(left, plan.left);
  const visibleEnd = Math.min(right, barEnd);
  if (!width || visibleEnd <= visibleStart || right - left < width) return;

  if (visibleEnd - visibleStart >= width) {
    return {
      left: `${(visibleStart + visibleEnd - width) / 2}px`,
    };
  }
  if (right - barEnd >= width + labelGap) return { left: `${barEnd + labelGap}px` };
  if (plan.left - left >= width + labelGap) return { left: `${plan.left - width - labelGap}px` };
  // 窄屏优先完整展示计划条，悬停时可查日期。
  return undefined;
}
function barBounds(start: number, end: number): BarBounds | undefined {
  const rangeStart = dateValue(props.startDate);
  const rangeEnd = dateValue(props.endDate) + dayMilliseconds;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= rangeStart ||
    start >= rangeEnd ||
    end < start
  )
    return;
  return {
    left: Math.max(0, ((start - rangeStart) / dayMilliseconds) * zoom.value),
    width: Math.max(
      3,
      ((Math.min(end, rangeEnd) - Math.max(start, rangeStart)) / dayMilliseconds) * zoom.value,
    ),
  };
}
function barStyle({ left, width }: BarBounds): CSSProperties {
  return { left: `${left}px`, width: `${width}px` };
}
function bar(start: number, end: number): CSSProperties | undefined {
  const bounds = barBounds(start, end);
  if (bounds) return barStyle(bounds);
}
function plannedBar(start: string | null, end: string | null): PlannedBar | undefined {
  if (!start || !end) return;
  const bounds = barBounds(dateValue(start), dateValue(end) + dayMilliseconds);
  if (!bounds) return;
  const showsYears = start.slice(0, 4) !== end.slice(0, 4);
  const label = showsYears ? `${start} 至 ${end}` : `${start.slice(5)} 至 ${end.slice(5)}`;
  return { ...bounds, style: barStyle(bounds), label, title: planDates(start, end), showsYears };
}
function actualDates(item: DashboardScheduleItemDto): string {
  if (!item.startedAt) return '未开工';
  const end = item.endedAt ? formatBeijingDateTime(item.endedAt) : '当前';
  return `实际 ${formatBeijingDateTime(item.startedAt)} 至 ${end}`;
}
function planDates(start: string | null, end: string | null): string {
  if (start && end) return `计划 ${start} 至 ${end}`;
  if (start) return `计划开始 ${start}，结束未设置`;
  if (end) return `计划结束 ${end}，开始未设置`;
  return '未设置计划日期';
}
function planNotice(item: DashboardScheduleItemDto): string {
  if (item.planStartDate && item.planEndDate) return '计划在所选日期外';
  if (item.planStartDate) return `${item.planStartDate.slice(5)} 开始，未设结束日`;
  if (item.planEndDate) return `未设开始日，${item.planEndDate.slice(5)} 结束`;
  return '未设计划日期';
}
function today(): void {
  viewport.value?.scrollTo({
    left: Math.max(0, todayPosition.value - visibleWidth.value / 2),
    behavior: 'smooth',
  });
}
</script>
<style scoped>
.gantt-tools,
.controls,
.legend,
.legend span {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gantt-tools {
  gap: 12px 24px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.controls {
  margin-left: auto;
}
.legend {
  gap: 18px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.legend i {
  width: 20px;
  height: 10px;
  border-radius: 3px;
}
.gantt-scroll {
  container-type: inline-size;
  overflow: auto;
  max-height: 570px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.timeline-row {
  display: grid;
  grid-template-columns: var(--label-width) minmax(0, 1fr);
  --row-color: var(--el-bg-color);
  background-color: var(--row-color);
}
.timeline-row + .timeline-row {
  min-height: 50px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.task:hover {
  --row-color: var(--el-fill-color-lighter);
}
.task.selected {
  --row-color: var(--el-color-primary-light-9);
}
.selected .fixed-label {
  box-shadow: inset 3px 0 var(--el-color-primary);
}
.head {
  position: sticky;
  top: 0;
  z-index: 3;
  --row-color: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12px;
  font-weight: 500;
}
.fixed-label {
  position: sticky;
  left: 0;
  background: var(--row-color);
  z-index: 2;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 96px 125px;
  align-items: center;
  column-gap: 8px;
  padding: 5px 12px;
  border-right: 1px solid var(--el-border-color-lighter);
}
.has-flow .fixed-label {
  grid-template-columns: minmax(0, 1fr) 96px 125px 62px;
}
.task-name,
.status {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.task-name strong,
.task-name small {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
  line-height: 18px;
}
.task-name strong {
  font-size: 14px;
  font-weight: 500;
}
.task-name small,
.output small {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.output {
  text-align: right;
  overflow-wrap: anywhere;
}
.output strong {
  font-size: 14px;
  font-weight: 600;
}
.output small {
  margin-left: 4px;
}
.divider {
  color: var(--el-text-color-secondary);
}
.flow,
.status {
  text-align: center;
}
.status {
  font-size: 12px;
}
.status .doing {
  color: var(--el-color-primary-dark-2);
}
.status .completed {
  color: var(--el-color-success-dark-2);
}
.status .cancelled,
.status .draft {
  color: var(--el-text-color-regular);
}
.delay-label {
  color: var(--el-color-danger-dark-2);
  font-size: 12px;
}
.axis,
.track {
  position: relative;
  overflow: hidden;
  background-image: linear-gradient(
    to right,
    transparent calc(100% - 1px),
    var(--el-border-color-lighter) 0
  );
  background-size: var(--tick-width) 100%;
}
.axis {
  height: 34px;
}
.axis span {
  position: absolute;
  top: 7px;
  line-height: 20px;
  padding-left: 6px;
}
.axis .today {
  width: 36px;
  background: var(--el-color-warning-light-8);
  color: var(--el-color-warning-dark-2);
  border-radius: 4px;
  font-weight: 600;
}
.show-today::after {
  content: '';
  position: absolute;
  left: var(--today);
  height: 100%;
  border-left: 1px dashed var(--el-color-warning);
  pointer-events: none;
}
.bar {
  position: absolute;
  border-radius: 3px;
}
.planned {
  background: var(--el-color-primary-light-8);
  border: 1px solid var(--el-color-primary-light-5);
}
.bar.planned {
  top: calc(50% - 18px);
  height: 17px;
}
.plan-label {
  position: absolute;
  top: calc(50% - 18px);
  z-index: 1;
  width: max-content;
  padding: 0 4px;
  color: var(--el-text-color-primary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 17px;
  white-space: nowrap;
}
.label-measure {
  position: fixed;
  left: 0;
  visibility: hidden;
  pointer-events: none;
}
.actual {
  background: var(--el-color-primary);
}
.bar.actual {
  top: calc(50% + 3px);
  height: 13px;
}
.delayed {
  background: var(--el-color-danger);
}
.missing {
  position: absolute;
  top: calc(50% - 18px);
  white-space: nowrap;
  font-size: 12px;
  line-height: 17px;
  color: var(--el-text-color-secondary);
}
.scope-hint,
.hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hint {
  margin: 10px 0 0;
}
@container (width < 920px) {
  .scope-hint {
    order: 1;
    width: 100%;
  }
}
@container (width < 750px) {
  .fixed-label,
  .has-flow .fixed-label {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: 'name status' 'output flow';
    padding: 6px 8px;
    row-gap: 4px;
    font-size: 12px;
  }
  .task-name {
    grid-area: name;
  }
  .status {
    grid-area: status;
    text-align: right;
  }
  .output {
    grid-area: output;
    text-align: left;
  }
  .flow {
    grid-area: flow;
    text-align: right;
  }
  .head .output {
    grid-column: 1 / -1;
  }
  .head .flow {
    display: none;
  }
}
@container (width < 320px) {
  .fixed-label {
    position: static;
  }
}
</style>
