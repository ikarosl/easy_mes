<template>
  <div class="flow-toolbar">
    <slot />
    <span
      v-if="data?.routeCode"
      class="route-code"
      >工艺路线 {{ data.routeCode }}</span
    >
    <el-button
      size="small"
      :disabled="!taskId"
      :loading="flow.state.loading"
      @click="refresh"
      >刷新工序</el-button
    >
  </div>
  <el-empty
    v-if="!taskId"
    description="请选择任务，也可以从任务排期查看工序"
    :image-size="60"
  />
  <el-alert
    v-else-if="flow.state.error"
    :title="flow.state.error"
    type="error"
    :closable="false"
    show-icon
  />
  <div
    v-else
    v-loading="flow.state.loading"
    class="flow-body"
  >
    <template v-if="data">
      <dl
        class="summary"
        :aria-label="`${data.task.taskNo} 任务进度`"
      >
        <div
          v-for="item in summary"
          :key="item.label"
        >
          <dt>{{ item.label }}</dt>
          <dd>
            {{ quantity(item.value) }} <small>{{ data.task.unit }}</small>
          </dd>
        </div>
      </dl>
      <DashboardFlowRoute
        v-if="data.steps.length"
        :steps="data.steps"
        :selected-step="selectedStep"
        :selected-metric="selectedMetric"
        :unit="data.task.unit"
        @select="selectMetric"
      />
      <el-empty
        v-else
        description="这张任务尚无任务工序"
        :image-size="50"
      />
      <DashboardFlowDetails
        v-if="step"
        :task-id="taskId"
        :step="step"
        :metric="selectedMetric"
        :unit="data.task.unit"
        :as-of="data.asOf"
        :range="range"
      />
      <p class="hint">
        在制按最后到站工序统计。报工量包含该任务工序的追踪卡报工和辅助报工。按标准工序单独登记的辅助报工请到<router-link
          class="text-action"
          :to="{ name: 'production-task-summary', query: { view: 'reports', taskId } }"
          >报工汇总</router-link
        >核对。
      </p>
    </template>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { DashboardFlowDto, GetDashboardFlowParams } from '../../../api/generated/api.schemas';
import { getDashboardFlow } from '../../../api/generated/production-dashboard';
import { useDashboardRead } from './use-dashboard-read';
import {
  defaultFlowMetric,
  showsCardCounts,
  quantity,
  type FlowMetric,
} from './dashboard-presentation';
import DashboardFlowRoute from './DashboardFlowRoute.vue';
import DashboardFlowDetails from './DashboardFlowDetails.vue';

const props = defineProps<{ taskId: string | null; range: GetDashboardFlowParams }>();
const flow = useDashboardRead<DashboardFlowDto>();
const data = computed(() => flow.state.data);
const selectedStep = ref<string | null>(null);
const selectedMetric = ref<FlowMetric>(defaultFlowMetric);
const step = computed(() => data.value?.steps.find((item) => item.id === selectedStep.value));
const summary = computed(() => {
  const d = data.value;
  return d
    ? [
        { label: '订单数量', value: d.task.plannedQuantity },
        { label: '未到站', value: d.unusedQuantity },
        { label: '当前在制', value: d.inProgressQuantity },
        { label: '累计已确认产出', value: d.outputQuantity },
      ]
    : [];
});
function selectMetric(id: string, metric: FlowMetric) {
  selectedStep.value = id;
  selectedMetric.value = metric;
}
async function refresh() {
  const id = props.taskId;
  if (!id) {
    flow.clear();
    return;
  }
  const { startDate, endDate } = props.range;
  const result = await flow.load((signal) =>
    getDashboardFlow(id, { startDate, endDate }, { signal, skipErrorHandling: true }),
  );
  if (!result) return;
  const current = result.steps.find((item) => item.id === selectedStep.value);
  if (
    current &&
    (showsCardCounts(current) ||
      selectedMetric.value === 'reports' ||
      selectedMetric.value === 'abnormalities')
  )
    return;
  selectedStep.value = current?.id ?? result.steps[0]?.id ?? null;
  selectedMetric.value = defaultFlowMetric;
}
watch(
  [() => props.taskId, () => props.range.startDate, () => props.range.endDate],
  ([id], [previous]) => {
    if (id !== previous) selectedStep.value = null;
    void refresh();
  },
  { immediate: true },
);
defineExpose({ refresh });
</script>
<style scoped>
.flow-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-bottom: 14px;
}
.route-code,
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.flow-toolbar .el-button {
  margin-left: auto;
}
.flow-body {
  min-height: 110px;
}
.summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  padding: 12px 0;
  margin: 0 0 16px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}
.summary div {
  padding: 0 20px;
  overflow-wrap: anywhere;
}
.summary div + div {
  border-left: 1px solid var(--el-border-color);
}
.summary dt {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.summary dd {
  margin: 4px 0 0;
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.summary small {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-regular);
}
.hint {
  margin: 12px 0 0;
  line-height: 1.65;
}
.hint a {
  margin: 0 3px;
}
@container (width < 610px) {
  .summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: 14px;
  }
  .summary div {
    padding: 0 12px;
  }
  .summary div:nth-child(3) {
    border-left: 0;
  }
}
</style>
