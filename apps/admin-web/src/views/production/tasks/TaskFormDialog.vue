<template>
  <TaskMutationDialog
    :visible="visible"
    :title="baseTask ? '编辑任务' : '新增任务草稿'"
    confirm-label="保存"
    :submitting="submitting"
    :failure="failure"
    :retryable="retryable"
    :dirty="dirty"
    :disabled="locked"
    @close="$emit('close')"
    @confirm="save"
    @retry="retrySave"
  >
    <div
      v-if="baseTask"
      class="task-identity"
    >
      <strong>{{ baseTask.taskNo }}</strong>
      <el-tag :type="taskStatusMeta(baseTask.status).type">{{
        taskStatusMeta(baseTask.status).label
      }}</el-tag>
    </div>
    <el-alert
      v-if="latestTask"
      class="task-identity"
      :title="`最新任务为${taskStatusMeta(latestTask.status).label}，计划数量 ${formatQuantity(latestTask.plannedQuantity, latestTask.unit)}，负责人 ${taskOwnerName(latestTask)}。`"
      type="info"
      :closable="false"
    />
    <el-form
      label-position="top"
      :model="fields"
      :disabled="locked"
      @submit.prevent="save"
    >
      <el-form-item label="所属工单">
        <span v-if="baseTask || workOrder">{{
          baseTask?.workOrderNo || workOrder?.workOrderNo || '未关联工单'
        }}</span>
        <TaskCandidatePicker
          v-else
          :key="fields.productId || ''"
          v-model="fields.workOrderId"
          mode="order"
          :product-id="fields.productId"
          :original-label="selectedWorkOrderLabel"
          :visible="visible"
          :scope="scope"
          placeholder="可选择开放工单"
          @order-selected="selectWorkOrder"
        />
      </el-form-item>
      <el-form-item
        label="成品"
        :error="errors.productId"
        required
      >
        <span v-if="productLocked">{{ originalProduct?.code }} / {{ originalProduct?.name }}</span>
        <WorkOrderProductPicker
          v-else
          v-model="fields.productId"
          task-candidates
          :original-product="originalProduct"
          :visible="visible"
          :scope="scope"
          @select="selectProduct"
        />
      </el-form-item>
      <section
        v-if="allocation"
        class="allocation-summary"
        aria-label="任务分配"
      >
        <h3>任务分配</h3>
        <el-descriptions
          :column="3"
          border
        >
          <el-descriptions-item label="工单计划">{{
            formatQuantity(allocation.plannedQuantity, allocation.unit)
          }}</el-descriptions-item>
          <el-descriptions-item label="累计已分配">{{
            formatQuantity(allocation.assignedQuantity, allocation.unit)
          }}</el-descriptions-item>
          <el-descriptions-item :label="allocation.remaining >= 0 ? '计划内剩余' : '当前超计划'">{{
            formatQuantity(Math.abs(allocation.remaining), allocation.unit)
          }}</el-descriptions-item>
        </el-descriptions>
        <p
          v-if="allocation.after"
          class="allocation-preview"
          role="status"
        >
          保存后累计已分配 {{ formatQuantity(allocation.after.assigned, allocation.unit) }}，
          {{ allocation.after.remaining >= 0 ? '计划内剩余' : '超计划' }}
          {{ formatQuantity(Math.abs(allocation.after.remaining), allocation.unit) }}。
        </p>
      </section>
      <div class="task-fields">
        <el-form-item
          label="任务类型"
          required
        >
          <el-select
            v-model="fields.taskType"
            :disabled="!isDraft"
          >
            <el-option
              v-for="value in workOrderTypes"
              :key="value"
              :label="taskTypeLabels[value]"
              :value="value"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          label="计划数量"
          :error="errors.plannedQuantity"
          required
        >
          <div class="quantity-field">
            <ProductionQuantityInput
              :key="baseTask?.version"
              v-model="fields.plannedQuantity"
              @update:model-value="delete errors.plannedQuantity"
            />
            <span v-if="productUnit">{{ productUnit }}</span>
          </div>
        </el-form-item>
        <el-form-item
          label="负责人"
          :error="errors.ownerId"
          required
        >
          <WorkOrderOwnerPicker
            v-model="fields.ownerId"
            task-candidates
            placeholder="请选择任务负责人"
            :original-owner="originalOwner"
            :visible="visible"
            :scope="scope"
            @update:model-value="delete errors.ownerId"
          />
        </el-form-item>
        <el-form-item label="工艺路线">
          <span v-if="fields.taskType === 'research'">无路线</span>
          <span v-else-if="!isDraft">{{ baseTask?.routeCode || '无路线' }}</span>
          <TaskCandidatePicker
            v-else
            v-model="fields.routeId"
            mode="route"
            :original-label="baseTask?.routeCode ?? undefined"
            :visible="visible"
            :scope="scope"
          />
        </el-form-item>
        <el-form-item
          label="计划开始"
          :error="errors.planStartDate"
        >
          <el-date-picker
            v-model="fields.planStartDate"
            type="date"
            value-format="YYYY-MM-DD"
            :value-on-clear="null"
            :disabled="!isDraft"
            @change="clearDateErrors"
          />
        </el-form-item>
        <el-form-item
          label="计划结束"
          :error="errors.planEndDate"
        >
          <el-date-picker
            v-model="fields.planEndDate"
            type="date"
            value-format="YYYY-MM-DD"
            :value-on-clear="null"
            :disabled="!isDraft"
            @change="clearDateErrors"
          />
        </el-form-item>
      </div>
      <el-form-item
        label="备注"
        :error="errors.remark"
      >
        <el-input
          v-model="fields.remark"
          type="textarea"
          :disabled="!isDraft"
          :maxlength="taskTextLimit"
          :rows="2"
          @update:model-value="delete errors.remark"
        />
      </el-form-item>
    </el-form>
    <template #recovery>
      <el-button
        v-if="baseTask && failure && failure.kind !== 'rejected'"
        :loading="latestLoading"
        :disabled="submitting"
        @click="refreshLatest"
        >刷新任务</el-button
      >
      <el-button
        v-if="latestTask && canEditTask(latestTask)"
        :disabled="latestLoading"
        @click="acceptLatest"
        >使用最新数据继续编辑</el-button
      >
    </template>
  </TaskMutationDialog>
</template>

<script setup lang="ts">
import {
  defaultWorkOrderType,
  taskTextLimit,
  taskTypeLabels,
  workOrderTypes,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import type {
  WorkOrderDetailDto,
  WorkOrderProductOptionDto,
} from '../../../api/generated/api.schemas';
import {
  createProductionTask,
  updateProductionTask,
} from '../../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import WorkOrderOwnerPicker from '../work-orders/WorkOrderOwnerPicker.vue';
import WorkOrderProductPicker from '../work-orders/WorkOrderProductPicker.vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskCandidatePicker from './TaskCandidatePicker.vue';
import TaskMutationDialog from './TaskMutationDialog.vue';
import { canEditTask, taskOwnerName, taskStatusMeta } from './task-presentation';
import {
  readProductionTask,
  showTaskReadError,
  type ProductionTask,
  type TaskWorkOrderOption,
} from './task-requests';
import { useTaskSubmission } from './use-task-submission';

const props = defineProps<{
  visible: boolean;
  scope: WorkOrderPageScope;
  task?: ProductionTask;
  workOrder?: WorkOrderDetailDto;
}>();
const emit = defineEmits<{
  close: [];
  saved: [task: ProductionTask, previousWorkOrderId?: string | null];
}>();

const baseTask = shallowRef(props.task);
const latestTask = shallowRef<ProductionTask>();
const latestLoading = ref(false);
const latestRead = useLatestReadRequest(() => (latestLoading.value = false));
const pickedProduct = shallowRef<WorkOrderProductOptionDto>();
const pickedOrder = shallowRef<TaskWorkOrderOption>();
const { submitting, failure, retryable, submit, retry, clearFailure } = useTaskSubmission(
  props.scope,
);

function initialFields(task?: ProductionTask) {
  const order = props.workOrder;
  return {
    workOrderId: task?.workOrderId ?? order?.id ?? null,
    productId: task?.productId ?? order?.productId ?? null,
    ownerId: task?.ownerId ?? order?.workOrderOwnerId ?? null,
    taskType: task?.taskType ?? order?.orderType ?? defaultWorkOrderType,
    routeId: task?.routeId ?? null,
    plannedQuantity: String(
      task?.plannedQuantity ??
        Math.max(1, (order?.plannedQuantity ?? 1) - (order?.assignedQuantity ?? 0)),
    ),
    planStartDate: task?.planStartDate ?? order?.planStartDate ?? null,
    planEndDate: task?.planEndDate ?? order?.planEndDate ?? null,
    remark: task?.remark ?? '',
  };
}

const fields = reactive(initialFields(props.task));
const errors = reactive<Partial<Record<keyof typeof fields, string>>>({});
const isDraft = computed(() => !baseTask.value || baseTask.value.status === 'draft');
const productLocked = computed(() => !isDraft.value || Boolean(fields.workOrderId));
const locked = computed(
  () => submitting.value || Boolean(failure.value && failure.value.kind !== 'rejected'),
);
const unconfirmed = computed(
  () => failure.value?.kind === 'unconfirmed' || failure.value?.kind === 'blocked',
);
const dirty = computed(
  () =>
    unconfirmed.value || JSON.stringify(fields) !== JSON.stringify(initialFields(baseTask.value)),
);
defineExpose({ submitting, dirty });

const originalProduct = computed(() => {
  const order = pickedOrder.value;
  const entry = order ?? baseTask.value ?? props.workOrder;
  if (pickedProduct.value?.id === fields.productId) return pickedProduct.value;
  if (!entry?.productId || entry.productId !== fields.productId) return;
  return {
    id: entry.productId,
    code: entry.productCode ?? '',
    name: entry.productName,
    unit: entry.unit,
  };
});
const productUnit = computed(() => originalProduct.value?.unit);
const allocation = computed(() => {
  const task = baseTask.value;
  if (!fields.workOrderId) return;
  const order = pickedOrder.value ?? task?.workOrderAllocation ?? props.workOrder;
  if (!order || typeof order.assignedQuantity !== 'number') return;
  const { plannedQuantity, assignedQuantity, unit } = order;
  const quantity = parseProductionQuantity(fields.plannedQuantity);
  const afterAssigned =
    quantity === null ? undefined : assignedQuantity - (task?.plannedQuantity ?? 0) + quantity;
  return {
    plannedQuantity,
    assignedQuantity,
    unit,
    remaining: plannedQuantity - assignedQuantity,
    after:
      afterAssigned === undefined
        ? undefined
        : { assigned: afterAssigned, remaining: plannedQuantity - afterAssigned },
  };
});
const selectedWorkOrderLabel = computed(() => {
  const order = pickedOrder.value;
  return order ? `${order.workOrderNo} / ${order.productCode} / ${order.productName}` : undefined;
});
const originalOwner = computed(() => {
  const task = baseTask.value;
  const id = task?.ownerId ?? props.workOrder?.workOrderOwnerId;
  if (!id) return;
  return {
    id,
    displayName: task?.ownerName ?? props.workOrder?.ownerName ?? id,
    enabled: task?.ownerEnabled ?? props.workOrder?.ownerEnabled ?? null,
  };
});

function selectProduct(product?: WorkOrderProductOptionDto): void {
  delete errors.productId;
  pickedProduct.value = product;
}

function selectWorkOrder(order?: TaskWorkOrderOption): void {
  pickedOrder.value = order;
  if (!order) return;
  selectProduct({
    id: order.productId,
    code: order.productCode ?? '',
    name: order.productName,
    unit: order.unit,
  });
  fields.productId = order.productId;
  fields.taskType = order.orderType;
}

function clearDateErrors(): void {
  delete errors.planStartDate;
  delete errors.planEndDate;
}

watch(
  () => fields.taskType,
  (type) => {
    if (type === 'research') fields.routeId = null;
  },
);

async function save(): Promise<void> {
  if (locked.value) return;
  const task = baseTask.value;
  const { productId, workOrderId, ownerId, taskType } = fields;
  const plannedQuantity = parseProductionQuantity(fields.plannedQuantity);
  const planStartDate = fields.planStartDate || null;
  const planEndDate = fields.planEndDate || null;
  const remark = fields.remark.trim() || null;
  if (!productId) errors.productId = '请选择成品。';
  if (!ownerId) errors.ownerId = '请选择任务负责人。';
  if (plannedQuantity === null) errors.plannedQuantity = invalidProductionQuantityMessage;
  if (planStartDate && planEndDate && planEndDate < planStartDate) {
    errors.planEndDate = '计划结束日期不能早于计划开始日期。';
  }
  if (remark && [...remark].length > taskTextLimit)
    errors.remark = `备注最多可填写 ${taskTextLimit} 个字符。`;
  if (!productId || !ownerId || plannedQuantity === null || Object.keys(errors).length) return;

  const routeId = taskType === 'research' ? null : fields.routeId;
  const draftFields = { productId, taskType, routeId, planStartDate, planEndDate, remark };
  const planFields = { ownerId, plannedQuantity };
  if (!task) {
    const body = { ...draftFields, ...planFields, workOrderId };
    const saved = await submit((options) => createProductionTask(body, options), true);
    applySaved(saved);
    return;
  }
  const changes = Object.fromEntries(
    Object.entries(isDraft.value ? { ...draftFields, ...planFields } : planFields).filter(
      ([field, value]) => value !== task[field as keyof ProductionTask],
    ),
  );
  if (!Object.keys(changes).length) {
    emit('close');
    return;
  }
  const body = { ...changes, version: task.version };
  const saved = await submit(
    (options) => updateProductionTask(task.id, body, options),
    false,
    task.id,
  );
  applySaved(saved);
}

function applySaved(task?: ProductionTask): void {
  if (!task) return;
  if (props.scope.isActive())
    ElMessage.success(`任务 ${task.taskNo} ${baseTask.value ? '已保存' : '已新增'}。`);
  emit('saved', task, baseTask.value?.workOrderId);
}

async function retrySave(): Promise<void> {
  applySaved(await retry());
}

async function refreshLatest(): Promise<void> {
  const current = baseTask.value;
  if (!current || !props.visible || !props.scope.isCurrent()) return;
  const read = latestRead.begin(
    () => props.visible && props.scope.isCurrent() && baseTask.value === current,
  );
  latestLoading.value = true;
  try {
    const latest = await readProductionTask(current.id, read.signal);
    if (read.isCurrent()) latestTask.value = latest;
  } catch (cause) {
    if (read.isCurrent()) showTaskReadError(cause, '最新任务未加载，请刷新后重试。', props.visible);
  } finally {
    if (read.isCurrent()) latestLoading.value = false;
  }
}

function acceptLatest(): void {
  const task = latestTask.value;
  if (!task || !canEditTask(task)) return;
  const original = initialFields(baseTask.value);
  const editable =
    task.status === 'draft'
      ? Object.keys(fields).filter(
          (field) => field !== 'workOrderId' && (field !== 'productId' || !task.workOrderId),
        )
      : ['ownerId', 'plannedQuantity'];
  const changes = Object.fromEntries(
    editable
      .map((field) => field as keyof typeof fields)
      .filter((field) => fields[field] !== original[field])
      .map((field) => [field, fields[field]]),
  );
  Object.assign(fields, initialFields(task), changes);
  baseTask.value = task;
  latestTask.value = undefined;
  for (const field of Object.keys(errors) as Array<keyof typeof fields>) delete errors[field];
  clearFailure();
}
</script>

<style scoped>
.task-identity {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}
.task-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 20px;
}
.task-fields :deep(.el-date-editor),
.task-fields :deep(.el-select) {
  width: 100%;
}
.quantity-field {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.allocation-summary {
  margin-bottom: 16px;
}
.allocation-summary h3 {
  margin: 0 0 8px;
  font-size: 14px;
}
.allocation-preview {
  margin: 8px 0 0;
  color: var(--el-text-color-regular);
}
@media (max-width: 640px) {
  .task-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
