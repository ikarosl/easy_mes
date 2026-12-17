<template>
  <TaskMutationDialog
    :visible="visible"
    :title="action.label"
    :confirm-label="action.label"
    :submitting="submitting"
    :failure="failure"
    :retryable="retryable"
    :dirty="dirty"
    :danger="mode === 'cancel' || (mode === 'finish' && finishMode === 'early')"
    :disabled="
      locked ||
      Boolean(blockedReason) ||
      selectionInvalid ||
      (closesMaterials && (!materials.loaded.value || needsMaterialReview))
    "
    @close="$emit('close')"
    @confirm="save"
    @retry="retrySave"
  >
    <el-alert
      v-if="blockedReason"
      class="task-warning"
      :title="blockedReason"
      type="warning"
      :closable="false"
      show-icon
    />
    <el-descriptions
      :column="2"
      border
    >
      <el-descriptions-item label="任务号"
        ><strong>{{ currentTask.taskNo }}</strong></el-descriptions-item
      >
      <el-descriptions-item label="状态">{{ taskStage(currentTask) }}</el-descriptions-item>
      <el-descriptions-item label="成品">{{
        currentTask.productId
          ? [currentTask.productCode, currentTask.productName].join(' / ')
          : '待关联成品'
      }}</el-descriptions-item>
      <el-descriptions-item label="计划数量">{{
        formatQuantity(currentTask.plannedQuantity, currentTask.unit)
      }}</el-descriptions-item>
      <el-descriptions-item label="所属工单">{{
        currentTask.workOrderNo || '未关联工单'
      }}</el-descriptions-item>
      <el-descriptions-item label="产品型号">{{
        currentTask.productModel || '—'
      }}</el-descriptions-item
      ><el-descriptions-item label="技术负责人">{{
        taskOwnerName(currentTask)
      }}</el-descriptions-item>
      <el-descriptions-item
        v-if="mode === 'release'"
        label="工艺路线"
        :span="2"
      >
        {{ currentTask.routeCode || (currentTask.routeId ? '已选路线' : '未选择') }}
      </el-descriptions-item>
      <template v-if="mode === 'release'">
        <el-descriptions-item label="计划开始">{{
          currentTask.planStartDate || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="计划结束">{{
          currentTask.planEndDate || '—'
        }}</el-descriptions-item>
        <el-descriptions-item
          label="备注"
          :span="2"
          ><span class="multiline">{{ currentTask.remark || '—' }}</span></el-descriptions-item
        >
      </template>
    </el-descriptions>
    <section
      v-if="mode === 'release' && currentTask.taskType === 'mass_production' && !blockedReason"
      class="instruction"
    >
      <strong>任务工序（必做 {{ initialIds.length }} / {{ currentTask.steps.length }}）</strong>
      <TaskStepList :steps="currentTask.steps" />
    </section>
    <section
      v-if="selectingSteps && !blockedReason"
      class="instruction"
    >
      <strong>必做工序（已选 {{ selectedIds.length }} / {{ currentTask.steps.length }}）</strong>
      <el-checkbox-group
        v-model="selectedIds"
        class="required-steps"
        :disabled="locked"
      >
        <el-checkbox
          v-for="step in currentTask.steps"
          :key="step.routeStepId"
          :value="step.routeStepId"
          >{{ step.stepOrder }}. {{ step.stepCode }} / {{ step.stepName }}</el-checkbox
        >
      </el-checkbox-group>
      <el-text
        v-if="selectionInvalid"
        type="danger"
        >请至少勾选一道工序</el-text
      >
    </section>
    <InlineHint
      v-if="instruction && !blockedReason"
      class="instruction"
      >{{ instruction }}</InlineHint
    >

    <section
      v-if="closesMaterials && !blockedReason"
      class="instruction"
      aria-label="本次将关闭的剩余需求"
    >
      <div class="material-close-heading">
        <h3>本次将关闭的剩余需求</h3>
        <el-button
          link
          type="primary"
          :disabled="submitting"
          :loading="materials.loading.value"
          @click="refreshMaterials"
          >刷新用料</el-button
        >
      </div>
      <TaskOpenMaterialTable
        :rows="materials.rows.value"
        :loading="materials.loading.value"
        :empty-text="
          materials.failed.value ? '未能核对剩余需求，请刷新用料' : '没有待关闭的剩余需求'
        "
      />
    </section>

    <el-form
      v-if="needsReason"
      class="task-confirm-form"
      label-position="top"
      :disabled="locked"
      @submit.prevent="save"
    >
      <el-form-item
        v-if="mode === 'finish'"
        label="结束方式"
        required
      >
        <el-radio-group v-model="finishMode">
          <el-radio
            v-for="value in taskFinishModes"
            :key="value"
            :value="value"
            :disabled="value === 'normal' && currentTask.status !== 'doing'"
            >{{ taskFinishModeLabels[value] }}</el-radio
          >
        </el-radio-group>
      </el-form-item>
      <el-form-item
        :label="reasonLabel"
        :error="reasonError"
        required
      >
        <el-input
          v-model="reason"
          type="textarea"
          :rows="3"
          :maxlength="workOrderMaxLength.reason"
          show-word-limit
          @update:model-value="reasonError = undefined"
        />
      </el-form-item>
    </el-form>

    <template #recovery>
      <el-button
        v-if="failure && failure.kind !== 'rejected' && !retryable"
        :loading="refreshing"
        :disabled="submitting"
        @click="refreshTask"
        >刷新任务</el-button
      >
    </template>
  </TaskMutationDialog>
</template>

<script setup lang="ts">
import {
  taskFinishModeLabels,
  taskFinishModes,
  taskStatusLabels,
  workOrderMaxLength,
  type TaskFinishMode,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef } from 'vue';
import type { CloseTaskWithMaterialsDto } from '../../../api/generated/api.schemas';
import {
  cancelProductionTask,
  configureProductionTaskSteps,
  finishProductionTask,
  releaseProductionTask,
  reopenProductionTask,
  startProductionTask,
} from '../../../api/generated/production-tasks';
import InlineHint from '../../../components/InlineHint.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskStepList from './TaskStepList.vue';
import TaskMutationDialog from './TaskMutationDialog.vue';
import TaskOpenMaterialTable from './TaskOpenMaterialTable.vue';
import { taskMaterialDecisionRequired, useTaskOpenDemands } from './task-material-demand';
import {
  canChangeTaskWorkOrder,
  taskCommands,
  taskMaterialLabel,
  taskOwnerName,
  taskStage,
  taskStatusMeta,
  type TaskCommand,
} from './task-presentation';
import { readProductionTask, showTaskReadError, type ProductionTask } from './task-requests';
import { useTaskSubmission } from './use-task-submission';

const props = defineProps<{
  visible: boolean;
  task: ProductionTask;
  mode: TaskCommand;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{
  close: [];
  saved: [task: ProductionTask, previousWorkOrderId?: string | null];
}>();
const currentTask = shallowRef(props.task);
const selectingSteps = computed(() => props.mode === 'configure-steps');
const initialIds = computed(() =>
  currentTask.value.steps.filter((step) => step.enabled).map((step) => step.routeStepId),
);
const selectedIds = ref([...initialIds.value]);
const selectionInvalid = computed(() => selectingSteps.value && !selectedIds.value.length);
const selectionChanged = computed(
  () =>
    selectingSteps.value &&
    (selectedIds.value.length !== initialIds.value.length ||
      initialIds.value.some((id) => !selectedIds.value.includes(id))),
);
const reason = ref('');
const reasonError = ref<string>();
const finishMode = ref<TaskFinishMode>(props.task.status === 'doing' ? 'normal' : 'early');
const refreshing = ref(false);
const refreshRead = useLatestReadRequest(() => (refreshing.value = false));
const { submitting, failure, retryable, submit, retry, clearFailure } = useTaskSubmission(
  props.scope,
);
const action = computed(() => taskCommands[props.mode]);
const closesMaterials = computed(() => props.mode === 'cancel' || props.mode === 'finish');
const materials = useTaskOpenDemands(
  props.scope,
  () => props.visible,
  () => (closesMaterials.value ? currentTask.value : undefined),
);
const needsMaterialReview = computed(() => failure.value?.code === taskMaterialDecisionRequired);
const locked = computed(
  () =>
    submitting.value ||
    refreshing.value ||
    Boolean(failure.value && failure.value.kind !== 'rejected'),
);
const dirty = computed(() =>
  Boolean(
    selectionChanged.value ||
    reason.value.trim() ||
    failure.value?.kind === 'unconfirmed' ||
    failure.value?.kind === 'blocked',
  ),
);
defineExpose({ submitting, dirty });

const reasonLabels = {
  finish: '结束原因',
  reopen: '重新打开原因',
  cancel: '取消原因',
} as const;
const reasonLabel = computed(() =>
  props.mode === 'configure-steps' || props.mode === 'release' || props.mode === 'start'
    ? ''
    : reasonLabels[props.mode],
);
const needsReason = computed(() => Boolean(reasonLabel.value));
const blockedReason = computed(() => {
  const task = currentTask.value;
  const { status } = task;
  switch (props.mode) {
    case 'configure-steps':
      if (task.taskType !== 'mass_production' || (status !== 'pending' && status !== 'doing'))
        return '仅已下达或执行中的批量任务可调整工序。';
      break;
    case 'release':
      if (status !== 'draft') return `请核对任务状态。${taskStatusLabels.draft}任务可下达。`;
      if (!task.ownerEnabled) return '请技术部主管重新分派技术负责人。';
      if (!task.productId) return '请先在技术准备中选择成品。';
      if (task.taskType === 'mass_production' && !task.routeId)
        return '下达前，请在技术准备中选择启用的工艺路线。';
      if (task.taskType === 'mass_production' && !initialIds.value.length)
        return '请回到技术准备，核对并保存必做工序和顺序后再下达。';
      break;
    case 'start':
      if (status !== 'pending') return `请核对任务状态。${taskStatusLabels.pending}的任务可开工。`;
      if (!canChangeTaskWorkOrder(task)) return '请先核对所属工单状态。';
      break;
    case 'finish':
      if (status !== 'pending' && status !== 'doing')
        return `${taskStatusLabels.pending}或${taskStatusLabels.doing}的任务可办理结束。`;
      if (status === 'pending' && finishMode.value === 'normal')
        return `待开工任务可选择${taskFinishModeLabels.early}。`;
      break;
    case 'cancel':
      if (status !== 'draft' && status !== 'pending') return '尚未开工的任务可取消。';
      break;
    case 'reopen':
      if (status !== 'completed') return `${taskStatusLabels.completed}的任务可重新打开。`;
      if (!canChangeTaskWorkOrder(task))
        return '请先核对所属工单状态。所属工单开放时可重新打开任务。';
      break;
  }
  return '';
});

const instruction = computed(() => {
  switch (props.mode) {
    case 'configure-steps':
      return '未产出的卡从上到下依次办理剩余的必做工序。取消勾选后，该工序不能再接收新到站的卡，已到站的卡仍须完成报工。';
    case 'release':
      return currentTask.value.taskType === 'mass_production'
        ? '每张卡按以上顺序办理必做工序。下达后仍可在任务详情调整必做项和顺序。'
        : '下达后研发任务进入待开工状态。';
    case 'start':
      return `${taskMaterialLabel(currentTask.value.materialStatus)}。确认后记录本次开工时间和办理人。`;
    case 'finish':
      return `确认后任务变为${taskStatusLabels.completed}。`;
    case 'cancel':
      return currentTask.value.releasedAt
        ? '取消后保留任务号，不能重新使用。'
        : '取消后释放任务号，可手动补用。原任务和变更记录仍保留。';
    case 'reopen':
      return '确认后恢复执行该任务。';
  }
});

async function save(): Promise<void> {
  if (
    locked.value ||
    blockedReason.value ||
    selectionInvalid.value ||
    (closesMaterials.value && (!materials.loaded.value || needsMaterialReview.value))
  )
    return;
  const text = reason.value.trim();
  if (needsReason.value && !text) {
    reasonError.value = `请填写${reasonLabel.value}。`;
    return;
  }
  if ([...text].length > workOrderMaxLength.reason) {
    reasonError.value = `原因最多可填写 ${workOrderMaxLength.reason} 个字符。`;
    return;
  }
  const { id, version } = currentTask.value;
  const payload = { version, reason: text };
  const closing: CloseTaskWithMaterialsDto = {
    ...payload,
    reviewedDemands: materials.rows.value.map(({ id: demandId, version }) => ({
      demandId,
      version,
    })),
  };
  const mode = finishMode.value;
  const command = props.mode;
  const routeStepIds = currentTask.value.steps
    .filter((step) => selectedIds.value.includes(step.routeStepId))
    .map((step) => step.routeStepId);
  const saved = await submit((options) => {
    switch (command) {
      case 'release':
        return releaseProductionTask(id, { version }, options);
      case 'configure-steps':
        return configureProductionTaskSteps(id, { version, routeStepIds }, options);
      case 'start':
        return startProductionTask(id, { version }, options);
      case 'finish':
        return finishProductionTask(id, { ...closing, mode }, options);
      case 'cancel':
        return cancelProductionTask(id, closing, options);
      case 'reopen':
        return reopenProductionTask(id, payload, options);
    }
  }, id);
  applySaved(saved);
}

function applySaved(task?: ProductionTask): void {
  if (!task) return;
  if (props.scope.isActive()) ElMessage.success(`任务 ${task.taskNo} ${action.value.success}。`);
  emit('saved', task, currentTask.value.workOrderId);
}

async function retrySave(): Promise<void> {
  applySaved(await retry());
}

async function refreshMaterials(): Promise<void> {
  await materials.reload();
  if (materials.loaded.value && needsMaterialReview.value) clearFailure();
}

async function refreshTask(): Promise<void> {
  if (submitting.value || !props.scope.isCurrent()) return;
  const read = refreshRead.begin(() => props.visible && props.scope.isCurrent());
  refreshing.value = true;
  try {
    const task = await readProductionTask(currentTask.value.id, read.signal);
    if (!read.isCurrent()) return;
    currentTask.value = task;
    selectedIds.value = [...initialIds.value];
    clearFailure();
    ElMessage.info('已刷新任务，请核对状态后再办理。');
  } catch (cause) {
    if (read.isCurrent()) showTaskReadError(cause, '任务未加载，请刷新后重试。', props.visible);
  } finally {
    if (read.isCurrent()) refreshing.value = false;
  }
}
</script>

<style scoped>
.required-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
  max-height: 36vh;
  overflow: auto;
  margin-top: 8px;
}
.required-steps :deep(.el-checkbox) {
  height: auto;
  min-height: 32px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.task-warning {
  margin-bottom: 16px;
}
.task-confirm-form,
.instruction {
  margin-top: 16px;
}
.multiline {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.material-close-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.material-close-heading h3 {
  margin: 0 0 8px;
  font-size: 14px;
}
</style>
