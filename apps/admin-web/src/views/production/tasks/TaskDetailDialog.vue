<template>
  <RouteDialog
    :model-value="visible"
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
      :inert="submitting"
    >
      <div class="detail-toolbar">
        <div class="task-identity">
          <strong>{{ task.taskNo }}</strong>
          <el-tag :type="typeOfTask(task.taskType).type">{{
            typeOfTask(task.taskType).label
          }}</el-tag>
          <el-tag :type="taskStatusMeta(task.status).type">{{
            taskStatusMeta(task.status).label
          }}</el-tag>
        </div>
        <div class="task-actions">
          <el-button
            v-if="canTransition && primaryTaskCommand(task)"
            type="primary"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="runPrimary(task)"
            >{{ primaryLabel(task) }}</el-button
          >
          <el-button
            v-if="canUpdate && canOpenTaskEditor(task)"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="$emit('edit', task)"
            >编辑</el-button
          >
          <el-button
            v-if="task.status !== 'draft'"
            type="primary"
            plain
            :disabled="failed"
            @click="$emit('outputs', task)"
            >产出与成品入库</el-button
          >
          <el-button
            v-if="canViewTracking && task.taskType === 'mass_production' && task.status !== 'draft'"
            :disabled="loading || failed || hasCustomStepOrder"
            @click="$emit('open-tracking', task.id)"
            >追踪卡与报工历史</el-button
          >
        </div>
      </div>

      <InlineHint
        v-if="task.status === 'draft' && task.taskType === 'mass_production'"
        class="detail-note"
      >
        下达时勾选必做工序，下达后可拖动调整顺序。每张卡从上到下依次办理勾选的工序。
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
        <el-descriptions-item label="负责人">{{ taskOwnerName(task) }}</el-descriptions-item>
        <el-descriptions-item label="成品"
          >{{ task.productCode }} / {{ task.productName }}</el-descriptions-item
        >
        <el-descriptions-item label="计划数量">{{
          formatQuantity(task.plannedQuantity, task.unit)
        }}</el-descriptions-item>
        <el-descriptions-item label="已确认产出">
          {{ formatQuantity(task.finalOutput.availableQuantity, task.unit) }}
          （{{ task.finalOutput.confirmedOutputCount }} 盘）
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
        <el-descriptions-item label="用料情况">
          <el-button
            link
            type="primary"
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
        v-if="task.steps.length"
        class="detail-section"
        aria-label="任务工序"
      >
        <div class="step-section-header">
          <h3>任务工序</h3>
          <div class="step-section-actions">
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
        <ol
          ref="stepList"
          class="step-list"
          aria-label="任务工序列表"
          @dragover="handleStepDragOver"
          @dragleave="handleStepDragLeave"
          @drop="handleStepDrop"
        >
          <li
            v-for="(step, index) in displayedSteps"
            :key="step.id"
            class="task-step-item"
            :class="stepItemClassName(step)"
          >
            <div class="step-item-leading">
              <button
                type="button"
                class="step-drag-handle"
                :disabled="stepChangeLocked"
                :draggable="!stepChangeLocked"
                :data-step-id="step.id"
                :aria-label="stepDragLabel(step, index)"
                title="拖动调整任务工序顺序，也可使用方向键、Home 和 End"
                @dragstart="handleStepDragStart($event, step.id)"
                @dragend="finishStepDrag"
                @keydown="handleStepKeydown($event, step.id)"
              >
                <span
                  class="step-drag-dots"
                  aria-hidden="true"
                ></span>
              </button>
              <span
                class="step-display-index"
                :aria-label="`显示序号 ${index + 1}`"
                >{{ index + 1 }}</span
              >
            </div>
            <div class="step-item-content">
              <div class="step-item-heading">
                <span class="step-item-name">{{ step.stepName }}</span>
                <span class="step-item-code">编码 {{ step.stepCode }}</span>
              </div>
              <div class="step-item-details">
                <span
                  v-if="hasCustomStepOrder"
                  class="step-original-order"
                  >原序号 {{ step.stepOrder }}</span
                >
                <span class="step-item-remark"
                  ><span class="step-item-remark-label">备注</span>{{ step.remark || '—' }}</span
                >
              </div>
            </div>
            <div class="step-required">
              <span>必做</span>
              <el-switch
                :model-value="step.enabled"
                :disabled="stepChangeLocked || hasCustomStepOrder"
                :loading="submitting && changingStepId === step.id"
                :aria-label="`原序号 ${step.stepOrder}，${step.stepName}必做`"
                @change="toggleRequiredStep(step)"
              />
            </div>
          </li>
        </ol>
        <span
          class="visually-hidden"
          role="status"
          aria-live="polite"
          >{{ stepOrderAnnouncement }}</span
        >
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
      <AuxiliaryReportRecords
        v-if="task.status !== 'draft'"
        :scope="scope"
        :task-id="task.id"
        :visible="visible"
      />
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
</template>

<script setup lang="ts">
import { taskFinishModeLabels } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { computed, nextTick, ref, watch } from 'vue';
import { configureProductionTaskSteps } from '../../../api/generated/production-tasks';
import { publishTaskChange } from './task-changes';
import { useTaskSubmission } from './use-task-submission';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import AuxiliaryReportRecords from '../tracking/AuxiliaryReportRecords.vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionHistory } from '../history/use-production-history';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import {
  canOpenTaskEditor,
  primaryTaskCommand,
  taskCommands,
  taskMaterialLabel,
  taskOwnerName,
  taskStatusMeta,
  typeOfTask,
  type TaskCommand,
} from './task-presentation';
import type { ProductionTask } from './task-requests';

type TaskStep = ProductionTask['steps'][number];
type StepDropPosition = 'before' | 'after';
interface StepDropTarget {
  id: string;
  position: StepDropPosition;
}

const props = defineProps<{
  visible: boolean;
  task?: ProductionTask;
  history: ProductionHistory;
  scope: WorkOrderPageScope;
  loading: boolean;
  failed: boolean;
  canUpdate: boolean;
  canTransition: boolean;
  canViewWorkOrder: boolean;
  canViewTracking: boolean;
}>();
const emit = defineEmits<{
  close: [];
  refresh: [];
  edit: [task: ProductionTask];
  command: [task: ProductionTask, command: TaskCommand];
  outputs: [task: ProductionTask];
  materials: [task: ProductionTask];
  'open-work-order': [id: string];
  'open-tracking': [id: string];
}>();

const stepList = ref<HTMLElement>();
const displayStepIds = ref<string[]>([]);
const draggingStepId = ref<string>();
const stepDropTarget = ref<StepDropTarget>();
const stepOrderAnnouncement = ref('');

const originalStepIds = computed(() => props.task?.steps.map(({ id }) => id) ?? []);
const stepsById = computed(() => new Map(props.task?.steps.map((step) => [step.id, step]) ?? []));
const canConfigureSteps = computed(
  () =>
    props.canUpdate &&
    props.task !== undefined &&
    props.task.taskType === 'mass_production' &&
    ['pending', 'doing'].includes(props.task.status),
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

async function toggleRequiredStep(step: TaskStep): Promise<void> {
  const task = props.task;
  if (!task || stepChangeLocked.value) return;
  const routeStepIds = task.steps
    .filter((item) => (item.id === step.id ? !item.enabled : item.enabled))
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
      clearFailure();
      const ownChange = task && task.id === previousTask?.id && task.version === savedVersion;
      savedVersion = undefined;
      if (ownChange) return;
    } else {
      if (visible && savedVersion !== undefined) emit('refresh');
      return;
    }
    displayStepIds.value = task?.steps.map(({ id }) => id) ?? [];
    finishStepDrag();
    stepOrderAnnouncement.value = '';
  },
  { immediate: true },
);

function stepDragLabel(step: TaskStep, index: number): string {
  return `拖动 ${step.stepCode} / ${step.stepName}，当前第 ${index + 1} 位`;
}

function stepItemClassName(step: TaskStep): string {
  const classNames: string[] = [];
  if (step.id === draggingStepId.value) classNames.push('is-dragging');
  if (step.id === stepDropTarget.value?.id) {
    classNames.push(`is-drop-${stepDropTarget.value.position}`);
  }
  return classNames.join(' ');
}

function stepItems(): HTMLElement[] {
  return Array.from(stepList.value?.querySelectorAll<HTMLElement>('.task-step-item') ?? []);
}

function stepIdOfItem(item: HTMLElement): string | undefined {
  return item.querySelector<HTMLElement>('[data-step-id]')?.dataset.stepId;
}

function findStepDropTarget(event: DragEvent): StepDropTarget | undefined {
  const target = event.target;
  const item = target instanceof Element ? target.closest<HTMLElement>('.task-step-item') : null;
  const itemStepId = item ? stepIdOfItem(item) : undefined;
  if (item && itemStepId && itemStepId !== draggingStepId.value) {
    const { top, height } = item.getBoundingClientRect();
    return {
      id: itemStepId,
      position: event.clientY < top + height / 2 ? 'before' : 'after',
    };
  }

  const items = stepItems().filter((candidate) => stepIdOfItem(candidate) !== draggingStepId.value);
  for (const candidate of items) {
    const stepId = stepIdOfItem(candidate);
    if (!stepId) continue;
    const { top, height } = candidate.getBoundingClientRect();
    if (event.clientY < top + height / 2) return { id: stepId, position: 'before' };
  }
  const lastItem = items[items.length - 1];
  const lastStepId = lastItem ? stepIdOfItem(lastItem) : undefined;
  if (lastStepId) return { id: lastStepId, position: 'after' };
  return undefined;
}

function handleStepDragStart(event: DragEvent, stepId: string): void {
  draggingStepId.value = stepId;
  stepDropTarget.value = undefined;
  if (!event.dataTransfer) return;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', stepId);
}

function handleStepDragOver(event: DragEvent): void {
  if (!draggingStepId.value) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  stepDropTarget.value = findStepDropTarget(event);
}

function handleStepDragLeave(event: DragEvent): void {
  const table = event.currentTarget;
  if (
    table instanceof Element &&
    event.relatedTarget instanceof Node &&
    table.contains(event.relatedTarget)
  ) {
    return;
  }
  stepDropTarget.value = undefined;
}

function handleStepDrop(event: DragEvent): void {
  event.preventDefault();
  const stepId = draggingStepId.value;
  const target = findStepDropTarget(event) ?? stepDropTarget.value;
  if (stepId && target) moveStep(stepId, target);
  finishStepDrag();
}

function finishStepDrag(): void {
  draggingStepId.value = undefined;
  stepDropTarget.value = undefined;
}

function moveStep(stepId: string, target: StepDropTarget): boolean {
  if (stepChangeLocked.value || stepId === target.id) return false;
  const nextStepIds = displayStepIds.value.filter((id) => id !== stepId);
  const targetIndex = nextStepIds.indexOf(target.id);
  if (targetIndex < 0) return false;
  nextStepIds.splice(targetIndex + (target.position === 'after' ? 1 : 0), 0, stepId);
  if (nextStepIds.every((id, index) => id === displayStepIds.value[index])) return false;
  displayStepIds.value = nextStepIds;
  announceStepOrder(stepId);
  return true;
}

function announceStepOrder(stepId: string): void {
  const step = stepsById.value.get(stepId);
  const index = displayStepIds.value.indexOf(stepId);
  if (!step || index < 0) return;
  stepOrderAnnouncement.value = `已将 ${step.stepCode} / ${step.stepName} 移到第 ${index + 1} 位。`;
}

function focusStepHandle(stepId: string): void {
  void nextTick(() => {
    const handle = Array.from(
      stepList.value?.querySelectorAll<HTMLElement>('[data-step-id]') ?? [],
    ).find((element) => element.dataset.stepId === stepId);
    handle?.focus();
  });
}

function handleStepKeydown(event: KeyboardEvent, stepId: string): void {
  const index = displayStepIds.value.indexOf(stepId);
  if (index < 0) return;
  let target: StepDropTarget | undefined;
  if (event.key === 'ArrowUp') {
    target = { id: displayStepIds.value[index - 1] ?? stepId, position: 'before' };
  } else if (event.key === 'ArrowDown') {
    target = { id: displayStepIds.value[index + 1] ?? stepId, position: 'after' };
  } else if (event.key === 'Home') {
    target = { id: displayStepIds.value[0] ?? stepId, position: 'before' };
  } else if (event.key === 'End') {
    target = {
      id: displayStepIds.value[displayStepIds.value.length - 1] ?? stepId,
      position: 'after',
    };
  } else {
    return;
  }
  event.preventDefault();
  if (moveStep(stepId, target)) focusStepHandle(stepId);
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
  finishStepDrag();
  stepOrderAnnouncement.value = '已恢复工序原排列。';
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
.step-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 42vh;
  margin: 0;
  padding: 6px 4px 6px 2px;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
  container-type: inline-size;
}
.task-step-item {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.step-item-leading,
.step-item-heading,
.step-item-details,
.step-required {
  display: flex;
  align-items: center;
}
.step-item-leading {
  gap: 4px;
}
.step-drag-handle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: grab;
}
.step-drag-dots {
  width: 12px;
  height: 18px;
  background-image: radial-gradient(circle, currentColor 1.5px, transparent 1.7px);
  background-size: 6px 6px;
}
.step-drag-handle:hover {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}
.step-drag-handle:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.step-drag-handle:active {
  cursor: grabbing;
}
.step-display-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.step-item-content {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.step-item-heading,
.step-item-details {
  flex-wrap: wrap;
  gap: 4px 10px;
}
.step-item-name {
  color: var(--el-text-color-primary);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.step-item-code,
.step-item-details,
.step-required {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.step-item-code,
.step-original-order {
  overflow-wrap: anywhere;
}
.step-item-remark {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.step-item-remark-label {
  margin-right: 4px;
}
.step-required {
  flex: none;
  gap: 8px;
  white-space: nowrap;
}
.task-step-item.is-dragging {
  border-style: dashed;
  opacity: 0.55;
}
.task-step-item.is-drop-before,
.task-step-item.is-drop-after {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
}
.task-step-item.is-drop-before::before,
.task-step-item.is-drop-after::after {
  position: absolute;
  right: 8px;
  left: 8px;
  height: 3px;
  border-radius: 2px;
  background: var(--el-color-primary);
  content: '';
}
.task-step-item.is-drop-before::before {
  top: -6px;
}
.task-step-item.is-drop-after::after {
  bottom: -6px;
}
@container (max-width: 420px) {
  .task-step-item {
    gap: 8px;
    padding: 8px;
  }
  .step-display-index {
    min-width: 24px;
    height: 24px;
    padding: 0 4px;
  }
  .step-required {
    gap: 4px;
  }
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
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
