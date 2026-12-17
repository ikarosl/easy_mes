<template>
  <RouteDialog
    :model-value="visible && !showAuxiliary"
    title="任务详情"
    width="min(1160px, calc(100% - 32px))"
    body-class="detail-aside-dialog-body"
    :before-close="closeDetail"
    :show-close="!submitting"
  >
    <el-alert
      v-if="failed"
      class="detail-note"
      title="任务详情未加载，请刷新详情。"
      type="error"
      :closable="false"
    />
    <el-skeleton
      v-if="!task && loading"
      :rows="7"
      animated
    />
    <DetailAsideLayout
      v-if="task"
      :class="{ 'task-step-layout': task.steps.length }"
      :inert="submitting"
    >
      <div class="detail-toolbar">
        <div class="task-identity">
          <strong>{{ task.taskNo }}</strong>
          <el-tag :type="typeOfTask(task.taskType).type">{{
            typeOfTask(task.taskType).label
          }}</el-tag>
          <el-tag :type="taskStatusMeta(task.status).type">{{ taskStage(task) }}</el-tag>
        </div>
        <div class="task-actions">
          <el-button
            v-if="canRun(task, primaryTaskCommand(task))"
            type="primary"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="runPrimary(task)"
            >{{ primaryLabel(task) }}</el-button
          >
          <el-button
            v-if="canEdit(task, 'market')"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="$emit('edit', task, 'market')"
            >编辑市场资料</el-button
          >
          <el-button
            v-if="canEdit(task, 'assign')"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="$emit('edit', task, 'assign')"
            >{{ task.ownerId ? '重新分派' : '分派技术负责人' }}</el-button
          >
          <el-button
            v-if="canEdit(task, 'technical')"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="$emit('edit', task, 'technical')"
            >{{ task.status === 'draft' ? '技术准备' : '更正成品' }}</el-button
          >
          <el-button
            v-if="task.releasedAt"
            type="primary"
            plain
            :disabled="failed"
            @click="$emit('outputs', task)"
            >产出与成品入库</el-button
          >
          <el-button
            v-if="canViewTracking && task.taskType === 'mass_production' && task.releasedAt"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="$emit('open-tracking', task.id)"
            >追踪卡与报工历史</el-button
          >
          <el-button
            v-else-if="!canViewTracking && task.taskType === 'mass_production' && task.releasedAt"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="showAuxiliary = true"
            >查看辅助报工</el-button
          >
        </div>
      </div>

      <InlineHint
        v-if="
          task.status === 'draft' &&
          task.taskType === 'mass_production' &&
          canEdit(task, 'technical')
        "
        class="detail-note"
      >
        在「技术准备」中选择工艺路线、勾选必做工序并拖动排序。每张卡按保存的顺序办理必做工序。
      </InlineHint>
      <el-descriptions
        class="task-descriptions"
        :column="2"
        border
      >
        <el-descriptions-item label="所属工单">
          <el-button
            v-if="task.workOrderId && canViewWorkOrder"
            link
            type="primary"
            @click="$emit('open-work-order', task.workOrderId)"
            >{{ task.workOrderNo }}</el-button
          >
          <span v-else>{{ task.workOrderNo || '未关联工单' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="产品型号">{{ task.productModel || '—' }}</el-descriptions-item>
        <el-descriptions-item label="市场负责人">{{
          task.marketOwnerName || task.marketOwnerId || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="技术负责人">{{ taskOwnerName(task) }}</el-descriptions-item>
        <el-descriptions-item label="成品">{{
          task.productId ? [task.productCode, task.productName].join(' / ') : '待关联成品'
        }}</el-descriptions-item>
        <el-descriptions-item label="计划数量">{{
          formatQuantity(task.plannedQuantity, task.unit)
        }}</el-descriptions-item>
        <el-descriptions-item label="已确认产出">
          {{ formatQuantity(task.finalOutput.availableQuantity, task.unit) }}
          （{{ task.finalOutput.confirmedOutputCount }} 笔）
        </el-descriptions-item>
        <el-descriptions-item label="已入库 / 待入库">
          {{ formatQuantity(task.finalOutput.inboundQuantity, task.unit) }} /
          {{ formatQuantity(task.finalOutput.pendingInboundQuantity, task.unit) }}
        </el-descriptions-item>
        <el-descriptions-item label="计划开始">{{
          task.planStartDate || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="计划结束">{{ task.planEndDate || '—' }}</el-descriptions-item>
        <el-descriptions-item label="工艺路线">{{
          task.routeCode || (task.routeId ? '已选路线' : '无路线')
        }}</el-descriptions-item>
        <el-descriptions-item
          v-if="task.productId"
          label="用料情况"
        >
          <el-button
            link
            type="primary"
            v-if="task.productId"
            aria-label="查看任务用料需求"
            @click="$emit('materials', task)"
            >{{ taskMaterialLabel(task.materialStatus) }}</el-button
          >
        </el-descriptions-item>
        <el-descriptions-item
          label="备注"
          :span="2"
          ><span class="multiline">{{ task.remark || '—' }}</span></el-descriptions-item
        >
      </el-descriptions>

      <section
        v-if="
          task.steps.length ||
          (task.status === 'draft' && task.routeId && canEdit(task, 'technical'))
        "
        class="detail-section"
        aria-label="任务工序"
      >
        <div class="step-section-header">
          <h3>任务工序</h3>
          <div class="step-section-actions">
            <el-button
              v-if="task.status === 'draft' && canEdit(task, 'technical')"
              link
              type="primary"
              :disabled="loading || failed"
              @click="$emit('edit', task, 'technical')"
              >进入技术准备</el-button
            >
            <el-button
              v-if="canConfigureSteps"
              link
              type="primary"
              :disabled="stepChangeLocked || hasCustomStepOrder"
              @click="$emit('command', task, 'configure-steps')"
              >调整必做工序</el-button
            >
            <el-button
              v-if="hasCustomStepOrder && canConfigureSteps"
              type="primary"
              size="small"
              :disabled="stepChangeLocked"
              @click="saveStepOrder"
              >保存顺序</el-button
            >
            <el-button
              v-if="hasCustomStepOrder && canConfigureSteps"
              link
              type="primary"
              :disabled="submitting"
              @click="restoreStepOrder"
              >恢复原排列</el-button
            >
          </div>
        </div>
        <InlineHint v-if="canConfigureSteps"
          >拖动后点「保存顺序」，各盘按新顺序办理剩余的必做工序。已到站的盘先完成本站报工。</InlineHint
        >
        <el-alert
          v-if="failure"
          :closable="false"
          type="warning"
          :title="failure.message"
        >
          <el-button
            v-if="retryable"
            link
            type="primary"
            :loading="submitting"
            @click="retryStepChange"
          >
            重试原请求
          </el-button>
        </el-alert>
        <el-text
          v-if="!task.steps.length"
          type="info"
          >请在技术准备中核对并保存路线工序。</el-text
        >
        <TaskStepList
          v-else
          :steps="displayedSteps"
          :editable="canConfigureSteps"
          :disabled="stepChangeLocked"
          :toggle-disabled="hasCustomStepOrder"
          :changing-step-id="submitting ? changingStepId : undefined"
          @reorder="reorderSteps"
          @toggle="toggleRequiredStep"
        />
      </section>

      <section
        v-if="task.releasedAt || task.cancelledAt"
        class="detail-section"
        aria-label="办理记录"
      >
        <h3>办理记录</h3>
        <el-descriptions
          class="task-descriptions"
          :column="2"
          border
        >
          <template v-if="task.releasedAt">
            <el-descriptions-item label="下达人">{{
              task.releasedByName || task.releasedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="下达时间">{{
              formatOrderTime(task.releasedAt)
            }}</el-descriptions-item>
          </template>
          <template v-if="task.startedAt">
            <el-descriptions-item label="开工人">{{
              task.startedByName || task.startedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="开工时间">{{
              formatOrderTime(task.startedAt)
            }}</el-descriptions-item>
          </template>
          <template v-if="task.completedAt">
            <el-descriptions-item label="结束人">{{
              task.completedByName || task.completedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="结束时间">{{
              formatOrderTime(task.completedAt)
            }}</el-descriptions-item>
            <el-descriptions-item
              v-if="task.finishMode"
              label="结束方式"
              >{{ taskFinishModeLabels[task.finishMode] }}</el-descriptions-item
            >
            <el-descriptions-item label="结束原因"
              ><span class="multiline">{{ task.finishReason || '—' }}</span></el-descriptions-item
            >
          </template>
          <template v-if="task.cancelledAt">
            <el-descriptions-item label="取消人">{{
              task.cancelledByName || task.cancelledBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="取消时间">{{
              formatOrderTime(task.cancelledAt)
            }}</el-descriptions-item>
            <el-descriptions-item
              label="取消原因"
              :span="2"
              ><span class="multiline">{{ task.cancelReason || '—' }}</span></el-descriptions-item
            >
          </template>
        </el-descriptions>
      </section>
      <template #aside>
        <ChangeHistoryTimeline
          :state="history.state.value"
          @load-earlier="history.loadEarlier"
          @retry="history.retry"
        />
      </template>
    </DetailAsideLayout>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="closeDetail"
        >关闭</el-button
      >
      <el-button
        :loading="loading"
        :disabled="submitting"
        @click="refreshDetail"
        >刷新详情</el-button
      >
    </template>
  </RouteDialog>
  <RouteDialog
    v-if="showAuxiliary && task"
    :model-value="visible"
    :title="task.taskNo"
    width="min(1100px, calc(100% - 32px))"
    @update:model-value="showAuxiliary = $event"
  >
    <AuxiliaryReportRecords
      :scope="scope"
      :task-id="task.id"
      :visible="visible"
    />
    <template #footer>
      <el-button @click="showAuxiliary = false">返回任务详情</el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { taskFinishModeLabels } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { computed, ref, watch } from 'vue';
import { configureProductionTaskSteps } from '../../../api/generated/production-tasks';
import { publishTaskChange } from './task-changes';
import { useTaskSubmission } from './use-task-submission';
import TaskStepList from './TaskStepList.vue';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import AuxiliaryReportRecords from '../tracking/AuxiliaryReportRecords.vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionHistory } from '../history/use-production-history';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import {
  taskStage,
  primaryTaskCommand,
  taskCommands,
  taskMaterialLabel,
  taskOwnerName,
  taskStatusMeta,
  typeOfTask,
  type TaskCommand,
} from './task-presentation';
import type { ProductionTask } from './task-requests';
import { useTaskAccess, type TaskFormMode } from './use-task-access';

type TaskStep = ProductionTask['steps'][number];
const { canRun, canEdit } = useTaskAccess();
const props = defineProps<{
  visible: boolean;
  task?: ProductionTask;
  history: ProductionHistory;
  scope: WorkOrderPageScope;
  loading: boolean;
  failed: boolean;

  canViewWorkOrder: boolean;
  canViewTracking: boolean;
}>();
const emit = defineEmits<{
  close: [];
  refresh: [];
  edit: [task: ProductionTask, mode: TaskFormMode];
  command: [task: ProductionTask, command: TaskCommand];
  outputs: [task: ProductionTask];
  materials: [task: ProductionTask];
  'open-work-order': [id: string];
  'open-tracking': [id: string];
}>();

const showAuxiliary = ref(false);
const displayStepIds = ref<string[]>([]);

const originalStepIds = computed(() => props.task?.steps.map(({ id }) => id) ?? []);
const stepsById = computed(() => new Map(props.task?.steps.map((step) => [step.id, step]) ?? []));
const canConfigureSteps = computed(
  () => props.task !== undefined && canRun(props.task, 'configure-steps'),
);
const { submitting, failure, retryable, submit, retry, clearFailure } = useTaskSubmission(
  props.scope,
);
const changingStepId = ref<string>();
const stepChangeLocked = computed(
  () =>
    !canConfigureSteps.value ||
    props.loading ||
    props.failed ||
    submitting.value ||
    Boolean(failure.value && failure.value.kind !== 'rejected'),
);
let savedVersion: number | undefined;

async function toggleRequiredStep(step: TaskStep, enabled: boolean): Promise<void> {
  const task = props.task;
  if (!task || stepChangeLocked.value || hasCustomStepOrder.value) return;
  const routeStepIds = task.steps
    .filter((item) => (item.id === step.id ? enabled : item.enabled))
    .map((item) => item.routeStepId);
  if (!routeStepIds.length) {
    ElMessage.warning('请至少保留一道必做工序。');
    return;
  }
  changingStepId.value = step.id;
  const saved = await submit(
    (options) =>
      configureProductionTaskSteps(task.id, { version: task.version, routeStepIds }, options),
    task.id,
  );
  applyStepChange(saved);
}

async function saveStepOrder(): Promise<void> {
  const task = props.task;
  if (!task || stepChangeLocked.value || !hasCustomStepOrder.value) return;
  changingStepId.value = undefined;
  const orderedRouteStepIds = displayedSteps.value.map((step) => step.routeStepId);
  const routeStepIds = displayedSteps.value
    .filter((step) => step.enabled)
    .map((step) => step.routeStepId);
  applyStepChange(
    await submit(
      (options) =>
        configureProductionTaskSteps(
          task.id,
          { version: task.version, routeStepIds, orderedRouteStepIds },
          options,
        ),
      task.id,
    ),
  );
}

async function retryStepChange(): Promise<void> {
  applyStepChange(await retry());
}

function applyStepChange(saved?: ProductionTask): void {
  if (!saved) return;
  publishTaskChange(saved.id, saved.workOrderId);
  if (saved.id !== props.task?.id) return;
  savedVersion = saved.version;
  if (props.visible) emit('refresh');
}

const displayedSteps = computed(() =>
  displayStepIds.value
    .map((id) => stepsById.value.get(id))
    .filter((step): step is TaskStep => step !== undefined),
);
const hasCustomStepOrder = computed(
  () =>
    displayStepIds.value.length !== originalStepIds.value.length ||
    displayStepIds.value.some((id, index) => id !== originalStepIds.value[index]),
);

watch(
  [() => props.task, () => props.visible],
  ([task, visible], [previousTask]) => {
    if (task !== previousTask) {
      if (task?.id !== previousTask?.id) showAuxiliary.value = false;
      clearFailure();
      const ownChange = task && task.id === previousTask?.id && task.version === savedVersion;
      savedVersion = undefined;
      if (ownChange) return;
    } else {
      if (visible && savedVersion !== undefined) emit('refresh');
      return;
    }
    displayStepIds.value = task?.steps.map(({ id }) => id) ?? [];
  },
  { immediate: true },
);

function reorderSteps(steps: TaskStep[]): void {
  if (stepChangeLocked.value) return;
  displayStepIds.value = steps.map((step) => step.id);
}

async function allowDiscardOrder(): Promise<boolean> {
  if (submitting.value) return false;
  if (!hasCustomStepOrder.value || savedVersion !== undefined) return true;
  if (failure.value?.kind === 'unconfirmed' || failure.value?.kind === 'blocked') {
    return RouteMessageBox.confirm(
      '顺序是否已保存尚未确认。请重试原请求或刷新任务核对。',
      '保存结果待确认',
      { type: 'warning', confirmButtonText: '继续离开', cancelButtonText: '返回核对' },
    ).then(
      () => true,
      () => false,
    );
  }
  return RouteMessageBox.confirm('工序顺序还未保存，放弃这次调整吗？', '工序顺序未保存', {
    type: 'warning',
    confirmButtonText: '放弃调整',
    cancelButtonText: '继续调整',
  }).then(
    () => true,
    () => false,
  );
}
async function closeDetail(): Promise<void> {
  if (await allowDiscardOrder()) emit('close');
}
async function refreshDetail(): Promise<void> {
  if (await allowDiscardOrder()) emit('refresh');
}
function restoreStepOrder(): void {
  displayStepIds.value = [...originalStepIds.value];
}

function primaryLabel(task: ProductionTask): string {
  const command = primaryTaskCommand(task);
  return command ? taskCommands[command].label : '';
}

function runPrimary(task: ProductionTask): void {
  const command = primaryTaskCommand(task);
  if (command) emit('command', task, command);
}
</script>

<style scoped>
.detail-toolbar,
.task-identity,
.task-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.detail-toolbar {
  justify-content: space-between;
}
.detail-toolbar,
.detail-note {
  margin-bottom: 16px;
}
.task-identity strong {
  font-size: 16px;
}
.task-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.detail-section {
  margin-top: 20px;
}
.detail-section h3 {
  margin: 0 0 12px;
  font-size: 16px;
}
.step-section-header,
.step-section-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.step-section-header {
  justify-content: space-between;
  margin-bottom: 12px;
}
.step-section-header h3 {
  margin: 0;
}
.step-section-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.task-step-layout {
  --task-step-list-max-height: 90cqh;
  container-type: size;
  block-size: var(--route-overlay-height, 100dvh);
}
.task-descriptions :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.task-descriptions :deep(.el-descriptions__cell) {
  overflow-wrap: anywhere;
}
.task-descriptions :deep(.el-descriptions__label) {
  width: clamp(54px, 12cqw, 110px);
}
.task-descriptions :deep(.el-button.is-link) {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: left;
}
.multiline {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
