<template>
  <div class="flow-mode">
    <el-radio-group
      v-model="mode"
      size="small"
    >
      <el-radio-button
        v-for="value in flowModes"
        :key="value"
        :value="value"
        >{{ flowModeLabels[value] }}</el-radio-button
      >
    </el-radio-group>
    <span v-if="mode === 'current'"
      >按最后到站的工序统计。本站已报工，等下一站到站或登记产出时仍计在本站。</span
    >
    <span v-else>{{ range.startDate }} 至 {{ range.endDate }} · 跟随顶部日期范围</span>
  </div>
  <DashboardPeriodFlow
    v-if="mode === 'period'"
    ref="periodPanel"
    :task-id="taskId"
    :range="range"
  />
  <template v-else>
    <div class="flow-toolbar">
      <strong>{{ flow.state.data?.task.workOrderNo }} {{ flow.state.data?.task.taskNo }}</strong
      ><span v-if="flow.state.data?.routeCode">路线 {{ flow.state.data.routeCode }}</span
      ><el-button
        size="small"
        :disabled="!taskId"
        :loading="flow.state.loading"
        @click="load"
        >刷新工序</el-button
      >
    </div>
    <el-empty
      v-if="!taskId"
      description="请选择查看任务，也可从甘特图快捷查看工序"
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
      <template v-if="flow.state.data">
        <DashboardFlowRoute
          v-if="flow.state.data.steps.length"
          :steps="flow.state.data.steps"
          :selected-step="selectedStep"
          :unit="flow.state.data.task.unit"
          :as-of="flow.state.data.asOf"
          :output-quantity="flow.state.data.outputQuantity"
          @select="selectStep"
        />
        <el-empty
          v-else
          description="暂无任务工序。批量任务下达后才会显示工序。"
          :image-size="50"
        />
        <div class="summary">
          <span
            >订单数量 <b>{{ quantity(flow.state.data.task.plannedQuantity) }}</b>
            {{ flow.state.data.task.unit }}</span
          ><span
            >未到站 <b>{{ quantity(flow.state.data.unusedQuantity) }}</b></span
          ><span
            >当前在制 <b>{{ quantity(flow.state.data.inProgressQuantity) }}</b></span
          ><span
            >已确认产出 <b>{{ quantity(flow.state.data.outputQuantity) }}</b></span
          >
        </div>
        <template v-if="selectedStep">
          <div class="details-heading">
            <strong>{{ selectedName }} · 在制明细</strong>
            <span
              >追踪卡报工 {{ quantity(selectedStepData?.reportedQuantity ?? 0) }}
              · 辅助报工
              {{ quantity(selectedStepData?.auxiliaryQuantity ?? 0) }}
              · 按到站时间排序</span
            >
          </div>
          <el-alert
            v-if="cards.state.error"
            :title="cards.state.error"
            type="error"
            :closable="false"
            ><el-button
              link
              @click="loadCards"
              >重试</el-button
            ></el-alert
          >
          <el-table
            v-else
            v-loading="cards.state.loading"
            :data="cards.state.data?.items ?? []"
            empty-text="该工序暂无在制追踪卡"
          >
            <el-table-column
              prop="cardNo"
              label="追踪卡号"
              min-width="220"
            />
            <el-table-column
              label="剩余盘量"
              width="110"
              ><template #default="{ row }"
                >{{ quantity(row.quantity) }} {{ flow.state.data.task.unit }}</template
              ></el-table-column
            >
            <el-table-column
              label="本站报工"
              width="104"
            >
              <template #default="{ row }">
                <span
                  v-if="row.completedAt"
                  :title="formatBeijingDateTime(row.completedAt)"
                  >已报工</span
                >
                <span v-else>待报工</span>
              </template>
            </el-table-column>
            <el-table-column
              prop="personnelName"
              label="到站登记组长"
              min-width="110"
            />
            <el-table-column
              label="停留时间"
              min-width="130"
              ><template #default="{ row }">{{
                dwell(row.arrivedAt, flow.state.data.asOf)
              }}</template></el-table-column
            >
            <el-table-column
              prop="abnormalityCount"
              label="随盘异常"
              width="120"
            />
            <el-table-column
              v-if="canTrace"
              label="操作"
              width="90"
              ><template #default="{ row }"
                ><el-button
                  link
                  type="primary"
                  @click="trace(row.id)"
                  >查看</el-button
                ></template
              ></el-table-column
            >
          </el-table>
          <PaginationFooter
            :total="cards.state.data?.total ?? 0"
            :current-page="page"
            :page-size="pageSize"
            :disabled="cards.state.loading"
            @page-change="changePage"
            @update:page-size="changeSize"
          />
        </template>
        <p class="hint">停留时间从到站算起，包含等待时间。各工序的报工量不能相加作为成品产出。</p>
      </template>
    </div>
  </template>
  <p
    v-if="taskId"
    class="hint"
  >
    图中只统计登记在任务工序上的辅助报工。按标准工序单独登记的，请到<router-link
      :to="{ name: 'production-task-summary', query: { view: 'reports', taskId } }"
      >报工汇总</router-link
    >选日期核对。
  </p>
</template>
<script setup lang="ts">
import { formatBeijingDateTime } from '@mes/utils';
import type {
  DashboardCardPageDto,
  DashboardFlowDto,
  GetDashboardPeriodFlowParams,
} from '../../../api/generated/api.schemas';
import { getDashboardCards, getDashboardFlow } from '../../../api/generated/production-dashboard';
import { useAuthStore } from '../../../stores/auth';
import { trackingPermissions } from '@mes/contracts/production';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import DashboardPeriodFlow from './DashboardPeriodFlow.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useDashboardRead } from './use-dashboard-read';
import {
  dwell,
  quantity,
  flowModes,
  flowModeLabels,
  type FlowMode,
} from './dashboard-presentation';
import DashboardFlowRoute from './DashboardFlowRoute.vue';
const props = defineProps<{ taskId: string | null; range: GetDashboardPeriodFlowParams }>();
const mode = defineModel<FlowMode>('mode', { default: 'current' });
const periodPanel = ref<{ refresh: () => Promise<void> }>();
const router = useRouter();
const auth = useAuthStore();
const canTrace = computed(() => auth.hasPermission(trackingPermissions.view));
const flow = useDashboardRead<DashboardFlowDto>();
const cards = useDashboardRead<DashboardCardPageDto>();
const selectedStep = ref<string | null>(null);
const page = ref(1);
const pageSize = ref(10);
const selectedStepData = computed(() =>
  flow.state.data?.steps.find((step) => step.id === selectedStep.value),
);
const selectedName = computed(() => selectedStepData.value?.name);
async function load(): Promise<void> {
  cards.clear();
  selectedStep.value = null;
  flow.clear();
  if (!props.taskId || mode.value !== 'current') return;
  const id = props.taskId;
  const data = await flow.load((signal) =>
    getDashboardFlow(id, { signal, skipErrorHandling: true }),
  );
  if (!data) return;
  selectedStep.value =
    data.steps.find((step) => step.cardCount > 0)?.id ?? data.steps[0]?.id ?? null;
  page.value = 1;
  await loadCards();
}
async function loadCards(): Promise<void> {
  if (!props.taskId || !selectedStep.value) return;
  const id = props.taskId;
  const stepId = selectedStep.value;
  await cards.load((signal) =>
    getDashboardCards(
      id,
      { page: page.value, pageSize: pageSize.value, stepId },
      { signal, skipErrorHandling: true },
    ),
  );
}
function selectStep(id: string): void {
  selectedStep.value = id;
  page.value = 1;
  void loadCards();
}
function changePage(value: number): void {
  page.value = value;
  void loadCards();
}
function changeSize(value: number): void {
  pageSize.value = value;
  changePage(1);
}
function trace(cardId: string): void {
  void router.push({
    name: 'production-tracking',
    query: { taskId: props.taskId ?? undefined, cardId },
  });
}
watch(
  () => [props.taskId, mode.value],
  () => {
    void load();
  },
  { immediate: true },
);
async function refresh(): Promise<void> {
  if (mode.value === 'period') await periodPanel.value?.refresh();
  else await load();
}
defineExpose({ refresh });
</script>
<style scoped>
.flow-mode {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}
.flow-mode > span {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.flow-toolbar {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.flow-toolbar span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.flow-toolbar .el-button {
  margin-left: auto;
}
.flow-body {
  min-height: 110px;
}
.summary {
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
  padding: 12px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  font-size: 13px;
}
.details-heading {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: space-between;
  padding: 16px 0 8px;
}
.details-heading span,
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.hint {
  margin-bottom: 0;
}
.hint a {
  color: var(--el-color-primary);
}
</style>
