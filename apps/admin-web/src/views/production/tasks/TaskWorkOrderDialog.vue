<template>
  <TaskMutationDialog
    :visible="visible"
    :title="title"
    :confirm-label="confirmLabel"
    :submitting="submitting"
    :failure="failure"
    :retryable="retryable"
    :dirty="dirty"
    :danger="isUnlinking"
    :disabled="
      locked || !selectedTask || (isUnlinking ? !selectedTask.workOrderId : !targetWorkOrderId)
    "
    @close="$emit('close')"
    @confirm="save"
    @retry="retrySave"
  >
    <el-descriptions
      v-if="selectedTask || workOrder"
      :column="2"
      border
    >
      <el-descriptions-item
        v-if="selectedTask"
        label="生产任务"
      >
        <strong>{{ selectedTask.taskNo }}</strong>
      </el-descriptions-item>
      <el-descriptions-item
        v-if="selectedTask"
        label="原工单"
      >
        {{ selectedTask.workOrderNo || '未关联工单' }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="choosingTask"
        label="目标工单"
      >
        <strong>{{ workOrder?.workOrderNo }}</strong>
      </el-descriptions-item>
      <el-descriptions-item label="成品">
        {{ selectedTask?.productCode || workOrder?.productCode }} /
        {{ selectedTask?.productName || workOrder?.productName }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="selectedTask"
        label="任务状态"
      >
        {{ taskStatusMeta(selectedTask.status).label }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="selectedTask"
        label="计划数量"
      >
        {{ formatQuantity(selectedTask.plannedQuantity, selectedTask.unit) }}
      </el-descriptions-item>
    </el-descriptions>

    <InlineHint
      v-if="isUnlinking"
      class="assignment-hint"
      >解除后，该任务的计划数量从原工单的累计分配中移除。</InlineHint
    >
    <InlineHint
      v-else-if="selectedTask?.workOrderId"
      class="assignment-hint"
      >改挂会按新归属更新两张工单的累计分配量。</InlineHint
    >

    <el-form
      class="assignment-form"
      label-position="top"
      :disabled="locked"
      @submit.prevent="save"
    >
      <el-form-item
        v-if="choosingTask"
        label="关联任务"
        required
      >
        <TaskCandidatePicker
          v-model="selectedTaskId"
          mode="task"
          :work-order-id="workOrder?.id"
          :visible="visible"
          :scope="scope"
          @task-selected="chooseTask"
        />
      </el-form-item>
      <el-form-item
        v-if="task?.workOrderId && !unlink"
        label="办理方式"
      >
        <el-radio-group
          v-model="operation"
          @change="selectionError = undefined"
        >
          <el-radio value="assign">改挂到其他工单</el-radio>
          <el-radio value="unlink">解除关联</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item
        v-if="!choosingTask && !isUnlinking"
        label="目标工单"
        :error="selectionError"
        required
      >
        <TaskCandidatePicker
          v-model="chosenWorkOrderId"
          mode="order"
          :product-id="selectedTask?.productId"
          :visible="visible"
          :scope="scope"
          @update:model-value="selectionError = undefined"
        />
      </el-form-item>
      <el-form-item
        label="原因"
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
        v-if="canReview"
        :loading="refreshing"
        :disabled="submitting"
        @click="refreshTask"
        >{{ choosingTask ? '重新选择任务' : '刷新当前任务' }}</el-button
      >
    </template>
  </TaskMutationDialog>
</template>

<script setup lang="ts">
import { workOrderMaxLength } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef } from 'vue';
import type { WorkOrderDetailDto } from '../../../api/generated/api.schemas';
import { assignProductionTaskWorkOrder } from '../../../api/generated/production-tasks';
import InlineHint from '../../../components/InlineHint.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { formatQuantity } from '../work-orders/work-order-presentation';
import { readWorkOrder, type WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskCandidatePicker from './TaskCandidatePicker.vue';
import TaskMutationDialog from './TaskMutationDialog.vue';
import { canChangeTaskWorkOrder, taskStatusMeta } from './task-presentation';
import {
  readProductionTask,
  showTaskReadError,
  workOrderTaskSubject,
  type ProductionTask,
  type TaskAssignmentCandidate,
  type TaskAssignmentSubject,
} from './task-requests';
import { useTaskSubmission } from './use-task-submission';

const props = defineProps<{
  visible: boolean;
  scope: WorkOrderPageScope;
  task?: TaskAssignmentSubject;
  workOrder?: WorkOrderDetailDto;
  unlink?: boolean;
}>();
const emit = defineEmits<{
  close: [];
  saved: [task: ProductionTask, previousWorkOrderId?: string | null];
}>();
const selectedTask = shallowRef<TaskAssignmentSubject | undefined>(props.task);
const selectedTaskId = ref<string | null>(props.task?.id ?? null);
const chosenWorkOrderId = ref<string | null>(null);
const operation = ref<'assign' | 'unlink'>(props.unlink ? 'unlink' : 'assign');
const reason = ref('');
const reasonError = ref<string>();
const selectionError = ref<string>();
const refreshing = ref(false);
const refreshRead = useLatestReadRequest(() => (refreshing.value = false));
const { submitting, failure, retryable, submit, retry, clearFailure } = useTaskSubmission(
  props.scope,
);

const choosingTask = computed(() => !props.task && Boolean(props.workOrder));
const isUnlinking = computed(() => operation.value === 'unlink');
const title = computed(() => {
  if (choosingTask.value) return '关联已有任务';
  if (props.unlink) return '解除工单关联';
  return selectedTask.value?.workOrderId ? '变更所属工单' : '关联工单';
});
const confirmLabel = computed(() => {
  if (isUnlinking.value) return '确认解除关联';
  return selectedTask.value?.workOrderId ? '确认改挂' : '确认关联';
});
const targetWorkOrderId = computed(() =>
  choosingTask.value ? props.workOrder?.id : chosenWorkOrderId.value,
);
const locked = computed(
  () =>
    submitting.value ||
    refreshing.value ||
    Boolean(failure.value && failure.value.kind !== 'rejected'),
);
const canReview = computed(
  () => failure.value && failure.value.kind !== 'rejected' && !retryable.value,
);
const dirty = computed(() =>
  Boolean(
    reason.value.trim() ||
    chosenWorkOrderId.value ||
    (choosingTask.value && selectedTaskId.value) ||
    failure.value?.kind === 'unconfirmed' ||
    failure.value?.kind === 'blocked',
  ),
);
defineExpose({ submitting, dirty });

function chooseTask(task?: TaskAssignmentCandidate): void {
  const context = task && props.workOrder ? workOrderTaskSubject(props.workOrder, task) : undefined;
  selectedTask.value =
    context && task
      ? {
          ...context,
          workOrderId: task.workOrderId,
          workOrderNo: task.workOrderNo,
          workOrderStatus: task.workOrderId ? 'released' : null,
        }
      : undefined;
  selectionError.value = undefined;
}

async function save(): Promise<void> {
  const task = selectedTask.value;
  if (locked.value || !task) return;
  const text = reason.value.trim();
  const workOrderId = isUnlinking.value ? null : targetWorkOrderId.value;
  if (!text) {
    reasonError.value = '请填写原因。';
    return;
  }
  if ([...text].length > workOrderMaxLength.reason) {
    reasonError.value = `原因最多可填写 ${workOrderMaxLength.reason} 个字符。`;
    return;
  }
  if (
    workOrderId === undefined ||
    (!isUnlinking.value && !workOrderId) ||
    workOrderId === task.workOrderId
  ) {
    selectionError.value = '请选择另一张同成品的开放工单。';
    return;
  }
  if (!canChangeTaskWorkOrder(task) || task.status === 'cancelled') return;
  const body = { version: task.version, workOrderId, reason: text };
  applySaved(
    await submit((options) => assignProductionTaskWorkOrder(task.id, body, options), true, task.id),
  );
}

function applySaved(task?: ProductionTask): void {
  if (!task) return;
  if (props.scope.isActive()) {
    const result = task.workOrderNo ? `已关联工单 ${task.workOrderNo}` : '已解除工单关联';
    ElMessage.success(`任务 ${task.taskNo} ${result}。`);
  }
  emit('saved', task, selectedTask.value?.workOrderId);
}

async function retrySave(): Promise<void> {
  applySaved(await retry());
}

async function refreshTask(): Promise<void> {
  if (!props.scope.isCurrent() || submitting.value) return;
  if (choosingTask.value) {
    selectedTaskId.value = null;
    selectedTask.value = undefined;
    clearFailure();
    return;
  }
  const task = selectedTask.value;
  if (!task) return;

  const read = refreshRead.begin(() => props.visible && props.scope.isCurrent());
  refreshing.value = true;
  try {
    let latest: TaskAssignmentSubject | undefined;
    if (props.workOrder) {
      const order = await readWorkOrder(props.workOrder.id, read.signal);
      const current = order.batches.find(({ id }) => id === task.id);
      if (current) latest = workOrderTaskSubject(order, current);
    } else {
      latest = await readProductionTask(task.id, read.signal);
    }
    if (!read.isCurrent()) return;
    if (!latest || latest.status === 'cancelled' || !canChangeTaskWorkOrder(latest)) {
      ElMessage.warning('任务归属或状态已变化，请返回详情核对。');
      return;
    }
    selectedTask.value = latest;
    clearFailure();
    ElMessage.info('已刷新任务，请核对原工单后再办理。');
  } catch (cause) {
    if (read.isCurrent()) showTaskReadError(cause, '任务归属未加载，请刷新后重试。', props.visible);
  } finally {
    if (read.isCurrent()) refreshing.value = false;
  }
}
</script>

<style scoped>
.assignment-form,
.assignment-hint {
  margin-top: 16px;
}
</style>
