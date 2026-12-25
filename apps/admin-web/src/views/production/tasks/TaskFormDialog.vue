<template>
  <TaskMutationDialog
    :visible="visible && !showBoard"
    :width="
      mode === 'technical' && canEditRoute && !showSequenceEditors
        ? 'min(900px, calc(100% - 32px))'
        : undefined
    "
    :title="
      !baseTask
        ? '新增任务草稿'
        : mode === 'market'
          ? '编辑市场资料'
          : mode === 'assign'
            ? baseTask.ownerId
              ? '重新分派'
              : '分派技术负责人'
            : isDraft
              ? '技术准备'
              : '更正产品'
    "
    confirm-label="保存"
    :submitting="submitting"
    :failure="failure"
    :retryable="retryable"
    :dirty="dirty"
    :disabled="
      locked ||
      numberLoading ||
      stepsInvalid ||
      Boolean(workOrderTypeError) ||
      (correctingTask && !materials.loaded.value)
    "
    @close="$emit('close')"
    @confirm="save"
    @retry="retrySave"
  >
    <div
      v-if="baseTask"
      class="task-identity"
    >
      <strong>{{ baseTask.taskNo }}</strong>
      <el-tag :type="taskStatusMeta(baseTask.status).type">{{ taskStage(baseTask) }}</el-tag>
    </div>
    <el-alert
      v-if="blockedReason"
      class="task-identity"
      :title="blockedReason"
      type="info"
      :closable="false"
      show-icon
    />
    <el-alert
      v-if="latestTaskSummary"
      class="task-identity"
      :title="latestTaskSummary"
      type="info"
      :closable="false"
    />
    <el-form
      class="task-form"
      label-position="top"
      :model="fields"
      :disabled="locked"
      @submit.prevent="save"
    >
      <el-descriptions
        v-if="baseTask && mode !== 'market'"
        class="task-summary"
        :column="2"
        border
      >
        <el-descriptions-item label="产品型号">{{
          baseTask.productModel || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="市场负责人">{{
          baseTask.marketOwnerName || baseTask.marketOwnerId || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="任务类型">{{
          taskTypeLabels[baseTask.taskType]
        }}</el-descriptions-item>
        <el-descriptions-item label="订单数量">{{
          formatQuantity(baseTask.plannedQuantity, baseTask.unit)
        }}</el-descriptions-item>
        <el-descriptions-item label="计划开始">{{
          baseTask.planStartDate || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="计划结束">{{
          baseTask.planEndDate || '—'
        }}</el-descriptions-item>
        <el-descriptions-item
          v-if="baseTask.remark"
          label="备注"
          :span="2"
          >{{ baseTask.remark }}</el-descriptions-item
        >
      </el-descriptions>
      <template v-if="mode === 'market'">
        <ProductionNumberInput
          v-if="isDraft"
          v-model="fields.taskNo"
          v-model:loading="numberLoading"
          kind="production_batch"
          :error="errors.taskNo"
          @suggested="suggestedNumber = $event"
          @update:model-value="clearNumberError"
        />
        <el-form-item
          label="产品型号"
          required
          :error="errors.productModel"
        >
          <el-input
            v-model="fields.productModel"
            v-bind="textLimit(productModelLimit)"
            show-word-limit
            :readonly="!isDraft"
            placeholder="填写产品型号，供技术负责人核对"
            @input="delete errors.productModel"
          />
        </el-form-item>
        <section
          :class="{ 'allocation-summary': allocation }"
          :aria-label="allocation ? '任务分配' : undefined"
        >
          <h3 v-if="allocation">任务分配</h3>
          <div :class="{ 'allocation-grid': allocation }">
            <dl
              v-if="allocation"
              class="allocation-quantities"
            >
              <div>
                <dt>工单计划</dt>
                <dd>{{ formatQuantity(allocation.plannedQuantity, allocation.unit) }}</dd>
              </div>
              <div>
                <dt>累计已分配</dt>
                <dd>{{ formatQuantity(allocation.assignedQuantity, allocation.unit) }}</dd>
              </div>
              <div>
                <dt>{{ allocation.remaining >= 0 ? '计划内剩余' : '当前超计划' }}</dt>
                <dd>{{ formatQuantity(Math.abs(allocation.remaining), allocation.unit) }}</dd>
              </div>
            </dl>
            <el-form-item
              class="allocation-quantity"
              label="订单数量"
              :label-position="allocation ? 'top' : 'left'"
              :error="errors.plannedQuantity"
              :required="canEditPlan"
            >
              <div class="quantity-field">
                <ProductionQuantityInput
                  :key="baseTask?.version"
                  v-model="fields.plannedQuantity"
                  :disabled="!canEditPlan"
                  @update:model-value="clearQuantityErrors"
                />
                <span v-if="productUnit">{{ productUnit }}</span>
              </div>
            </el-form-item>
          </div>
          <InlineHint
            v-if="allocation?.after"
            class="allocation-preview"
            :tone="allocation.after.remaining < 0 ? 'warning' : 'info'"
            role="status"
          >
            保存后累计已分配
            <strong>{{ formatQuantity(allocation.after.assigned, allocation.unit) }}</strong
            >，
            {{ allocation.after.remaining >= 0 ? '计划内剩余' : '超计划' }}
            <strong>{{
              formatQuantity(Math.abs(allocation.after.remaining), allocation.unit)
            }}</strong
            >{{ allocation.after.remaining < 0 ? '，可继续保存。' : '。' }}
          </InlineHint>
        </section>

        <template v-if="quantityChange && baseTask">
          <InlineHint
            class="quantity-notice"
            tone="warning"
          >
            订单数量由 {{ formatQuantity(baseTask.plannedQuantity, baseTask.unit) }} 改为
            {{
              formatQuantity(quantityChange, baseTask.unit)
            }}。已确认的用料需求、采购单和领料记录不会自动调整，请通知生产主管核对用料。
          </InlineHint>
          <el-form-item
            v-if="quantityChange < baseTask.finalOutput.availableQuantity"
            :error="errors.confirmOutput"
          >
            <el-checkbox
              v-model="confirmedOutput"
              @change="delete errors.confirmOutput"
              >已确认产出
              {{
                formatQuantity(baseTask.finalOutput.availableQuantity, baseTask.unit)
              }}，仍按新订单数量保存</el-checkbox
            >
          </el-form-item>
          <el-form-item
            label="订单数量变更原因"
            required
            :error="errors.reason"
          >
            <el-input
              v-model="quantityReason"
              v-bind="textLimit(workOrderMaxLength.reason)"
              placeholder="请填写变更原因，保存后可在变更记录中查看"
              @input="delete errors.reason"
            />
          </el-form-item>
        </template>

        <div class="task-fields">
          <el-form-item
            label="市场负责人"
            required
            :error="errors.marketOwnerId"
          >
            <WorkOrderOwnerPicker
              v-model="fields.marketOwnerId"
              task-candidates
              placeholder="请选择市场负责人"
              :original-owner="
                baseTask?.marketOwnerId
                  ? {
                      id: baseTask.marketOwnerId,
                      displayName: baseTask.marketOwnerName || baseTask.marketOwnerId,
                      enabled: null,
                    }
                  : undefined
              "
              :visible="visible"
              :scope="scope"
              @update:model-value="delete errors.marketOwnerId"
            />
          </el-form-item>
          <el-form-item
            label="任务类型"
            required
          >
            <el-select
              :model-value="fields.taskType"
              :disabled="!canEditTaskType"
              @update:model-value="selectTaskType"
            >
              <el-option
                v-for="value in workOrderTypes"
                :key="value"
                :label="taskTypeLabels[value]"
                :value="value"
              />
            </el-select>
          </el-form-item>
        </div>
        <el-alert
          v-if="baseTask?.routeId && fields.taskType === 'research'"
          class="task-identity"
          type="warning"
          :closable="false"
          title="保存为研发任务会清空工艺路线、随卡工序和顺序。改回批量生产后需重新做技术准备。"
        />
        <div class="task-fields">
          <el-form-item
            label="计划开始"
            :error="errors.planStartDate"
          >
            <el-date-picker
              v-model="fields.planStartDate"
              type="date"
              value-format="YYYY-MM-DD"
              :value-on-clear="null"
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
            v-bind="textLimit(workOrderMaxLength.remark)"
            show-word-limit
            :rows="2"
            @update:model-value="delete errors.remark"
          />
        </el-form-item>
      </template>
      <el-form-item
        v-else-if="mode === 'assign'"
        label="技术负责人"
        required
        :error="errors.ownerId"
      >
        <WorkOrderOwnerPicker
          technical
          v-model="fields.ownerId"
          task-candidates
          placeholder="请选择技术负责人"
          :original-owner="originalOwner"
          :visible="visible"
          :scope="scope"
          @update:model-value="delete errors.ownerId"
        />
      </el-form-item>
      <template v-else>
        <el-form-item
          v-if="showWorkOrderControls"
          label="所属工单"
          :error="workOrderTypeError"
        >
          <template #label="{ label }">
            {{ label }}
            <span class="order-type-hint">
              只可关联{{
                fields.taskType === 'research' ? '研发' : '批量'
              }}工单。只有未关联工单的草稿可以修改任务类型。
            </span>
          </template>
          <TaskCandidatePicker
            :key="`${baseTask?.version ?? ''}:${fields.productId ?? ''}`"
            v-model="fields.workOrderId"
            mode="order"
            :disabled="Boolean(baseTask && !fields.productId)"
            :product-id="fields.productId"
            :task-type="fields.taskType"
            :original-label="selectedWorkOrderLabel"
            :original-order-type="selectedWorkOrderType"
            :visible="visible"
            :scope="scope"
            :placeholder="baseTask && !fields.productId ? '请先选择产品' : '可选择开放工单'"
            @order-selected="selectWorkOrder"
          />
        </el-form-item>
        <div :class="{ 'task-fields': canEditRoute }">
          <el-form-item
            label="产品"
            :error="errors.productId"
            required
          >
            <WorkOrderProductPicker
              v-model="fields.productId"
              task-candidates
              :disabled="Boolean(fields.workOrderId)"
              :original-product="selectedProduct"
              :visible="visible"
              :scope="scope"
              @select="selectProduct"
            />
          </el-form-item>
          <el-form-item
            v-if="canEditRoute"
            label="工艺路线"
          >
            <TaskCandidatePicker
              v-model="fields.routeId"
              mode="route"
              :original-label="originalRouteLabel"
              :visible="visible"
              :scope="scope"
            />
          </el-form-item>
        </div>
        <el-alert
          v-if="canEditRoute && baseTask?.routeId && !fields.routeId"
          type="warning"
          :closable="false"
          title="保存后将清空本任务的工艺路线、随卡工序和顺序。"
        />
        <div
          v-if="showSequenceEditors && canEditRoute && baseTask && !blockedReason"
          class="task-board-entry"
        >
          <el-button
            type="primary"
            plain
            :icon="Share"
            :disabled="locked || stepsLoading || stepsFailed"
            @click="showBoard = true"
            >任务画板</el-button
          >
          <el-text size="small"
            >在画板中调整连线和随卡设置。试排结果仅存本地，不随技术准备提交。</el-text
          >
        </div>
        <section
          v-if="correctingTask"
          class="material-dispositions"
          aria-label="更正产品时处理剩余用料"
        >
          <div class="material-dispositions-heading">
            <h3>更正产品时处理剩余用料</h3>
            <el-button
              link
              type="primary"
              :disabled="locked"
              :loading="materials.loading.value"
              @click="materials.reload"
              >刷新用料</el-button
            >
          </div>
          <InlineHint
            v-if="materials.rows.value.length"
            tone="warning"
          >
            请逐行确认当前产品的剩余需求。{{
              correctingTask.workOrderId
                ? `留给原工单 ${correctingTask.workOrderNo ?? ''} 的物料会显示在该工单的备料参考中。`
                : '本任务为独立任务，可以撤回剩余需求。'
            }}
          </InlineHint>
          <TaskOpenMaterialTable
            :rows="materials.rows.value"
            :loading="materials.loading.value"
            :empty-text="
              materials.failed.value ? '剩余用料未加载，请刷新用料' : '当前没有待处理的剩余需求'
            "
          >
            <template #action="{ row }">
              <el-radio-group
                :model-value="dispositionFor(row)"
                :aria-label="`${row.materialCode} 处理方式`"
                @change="chooseDisposition(row, $event)"
              >
                <el-radio value="withdraw">撤回</el-radio>
                <el-radio
                  v-if="correctingTask.workOrderId"
                  value="retain"
                  >保留给原工单备料</el-radio
                >
              </el-radio-group>
            </template>
          </TaskOpenMaterialTable>
          <p
            v-if="materialDecisionError"
            class="material-decision-error"
            role="alert"
          >
            {{ materialDecisionError }}
          </p>
        </section>

        <section
          v-if="
            canEditRoute && baseTask && !blockedReason && (!showSequenceEditors || preparationRoute)
          "
          class="preparation-steps"
          aria-label="任务工序"
        >
          <div
            v-if="showSequenceEditors"
            class="detail-section-heading"
          >
            <div class="detail-section-label">
              任务工序
              <small v-if="steps.length">随卡 {{ requiredCount }} / {{ steps.length }}</small>
              <el-text
                v-if="steps.length"
                size="small"
                >拖动左侧手柄排序，保存后仅对本任务生效。</el-text
              >
            </div>
            <el-button
              v-if="stepsEdited"
              link
              type="primary"
              :disabled="locked"
              @click="restoreSteps"
              >恢复原设置</el-button
            >
          </div>
          <el-text
            v-if="stepsLoading"
            type="info"
            >正在加载工序…</el-text
          >
          <div
            v-else-if="stepsFailed"
            role="alert"
          >
            工序未加载，请重试或更换工艺路线。
            <el-button
              link
              type="primary"
              :disabled="locked"
              @click="loadSteps"
              >重试</el-button
            >
          </div>
          <template v-else-if="showSequenceEditors">
            <InlineHint v-if="steps.length"
              >随卡工序需逐盘确认报工，辅助报工可选择全部任务工序。</InlineHint
            >
            <TaskStepList
              :steps="steps"
              editable
              :disabled="locked"
              @reorder="steps = $event"
              @toggle="toggleStep"
            />
            <el-text
              v-if="stepsInvalid"
              type="danger"
              role="alert"
              >请至少保留一道随卡工序。</el-text
            >
          </template>
          <template v-else>
            <TaskBoardPreview
              v-if="visible && !showBoard"
              :key="fields.routeId ?? 'none'"
              :task-id="baseTask.id"
              :route-id="fields.routeId"
              :steps="boardSteps"
              :disabled="locked"
              @open="showBoard = true"
            />
            <el-text
              v-if="stepsInvalid"
              type="danger"
              role="alert"
            >
              正式路线缺少随卡工序，请更换工艺路线。
            </el-text>
            <div
              v-else-if="steps.length"
              class="formal-steps"
            >
              <strong>正式工序</strong>
              <span>随卡 {{ requiredCount }} / {{ steps.length }}</span>
              <span class="formal-order">{{ formalOrder }}</span>
            </div>
          </template>
        </section>
      </template>
    </el-form>
    <template #recovery>
      <el-button
        v-if="baseTask && failure && failure.kind !== 'rejected'"
        :loading="latestLoading"
        :disabled="submitting"
        @click="refreshTask"
        >刷新任务</el-button
      >
      <el-button
        v-if="refreshedFields"
        :disabled="latestLoading || submitting"
        @click="acceptLatest"
        >使用最新数据继续编辑</el-button
      >
    </template>
  </TaskMutationDialog>
  <RouteBoardDialog
    v-if="showBoard && baseTask"
    :active="visible"
    :title="`任务画板 · ${baseTask.taskNo}`"
    :task-id="baseTask.id"
    :route-id="fields.routeId"
    :steps="boardSteps"
    @close="showBoard = false"
  />
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import {
  productModelLimit,
  defaultWorkOrderType,
  parseProductionNumber,
  taskTypeLabels,
  workOrderMaxLength,
  workOrderTypes,
} from '@mes/contracts/production';
import { toBeijingDateString } from '@mes/utils';
import { Share } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { computed, defineAsyncComponent, reactive, ref, shallowRef } from 'vue';
import type {
  TaskMaterialDemandLineDto,
  TaskMaterialDispositionDto,
  UpdateProductionTaskDto,
  WorkOrderProductOptionDto,
} from '../../../api/generated/api.schemas';
import {
  createProductionTask,
  updateProductionTask,
} from '../../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import InlineHint from '../../../components/InlineHint.vue';
import type { BoardStep } from '../../../components/route-board/route-board';
import { showSequenceEditors } from '../../../components/route-board/visibility';
import ProductionNumberInput from '../ProductionNumberInput.vue';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import { showWorkOrderControls } from '../work-order-visibility';
import WorkOrderOwnerPicker from '../work-orders/WorkOrderOwnerPicker.vue';
import WorkOrderProductPicker from '../work-orders/WorkOrderProductPicker.vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskCandidatePicker from './TaskCandidatePicker.vue';
import TaskStepList from './TaskStepList.vue';
import { useTaskPreparationSteps } from './use-task-preparation-steps';
import TaskMutationDialog from './TaskMutationDialog.vue';
import TaskOpenMaterialTable from './TaskOpenMaterialTable.vue';
import { taskMaterialDecisionRequired, useTaskOpenDemands } from './task-material-demand';
import {
  canEditTaskPlan,
  taskStage,
  taskOwnerName,
  taskProductLabel,
  taskStatusMeta,
} from './task-presentation';
import {
  readProductionTask,
  showTaskReadError,
  type ProductionTask,
  type TaskWorkOrderOption,
} from './task-requests';
import { useTaskSubmission } from './use-task-submission';

import { useTaskAccess, type TaskFormMode } from './use-task-access';
const { canEdit } = useTaskAccess();
const props = defineProps<{
  mode: TaskFormMode;
  visible: boolean;
  scope: WorkOrderPageScope;
  task?: ProductionTask;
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

const suggestedNumber = ref('');
const numberLoading = ref(false);

function clearNumberError(): void {
  delete errors.taskNo;
}

function initialFields(task?: ProductionTask) {
  return {
    taskNo: task?.taskNo ?? suggestedNumber.value,
    marketOwnerId: task?.marketOwnerId ?? null,
    productModel: task?.productModel ?? '',
    workOrderId: task?.workOrderId ?? null,
    productId: task?.productId ?? null,
    ownerId: task?.ownerId ?? null,
    taskType: task?.taskType ?? defaultWorkOrderType,
    routeId: task?.routeId ?? null,
    plannedQuantity: String(task?.plannedQuantity ?? 1),
    planStartDate: task?.planStartDate ?? null,
    planEndDate: task?.planEndDate ?? null,
    remark: task?.remark ?? '',
  };
}

const fields = reactive(initialFields(props.task));
type TaskField = keyof typeof fields;
const errors = reactive<Partial<Record<TaskField | 'reason' | 'confirmOutput', string>>>({});
const quantityReason = ref('');
const confirmedOutput = ref(false);
const quantityChange = computed(() => {
  const task = baseTask.value;
  if (props.mode !== 'market' || !task || task.status === 'draft') return null;
  const quantity = parseProductionQuantity(fields.plannedQuantity);
  return quantity === task.plannedQuantity ? null : quantity;
});
const correctingTask = computed(() => {
  const task = baseTask.value;
  return task && task.productId && fields.productId && task.productId !== fields.productId
    ? task
    : undefined;
});
const materials = useTaskOpenDemands(
  props.scope,
  () => props.visible,
  () => correctingTask.value,
);
const decisions = reactive<Record<string, TaskMaterialDispositionDto>>({});
const materialDecisionError = ref('');
const changedFields = computed(() => {
  const original = initialFields(baseTask.value);
  return (Object.keys(original) as TaskField[]).filter(
    (field) => fields[field] !== original[field],
  );
});
const blockedReason = computed(() => {
  const task = baseTask.value;
  if (!task || canEdit(task, props.mode)) return '';
  if (task.status === 'cancelled') return '任务已取消，请在详情中查看任务资料。';
  if (task.status === 'completed') return '任务已结束，请在详情中查看任务资料。';
  return '任务状态或分派已变化，请刷新详情。';
});
const isDraft = computed(() => !baseTask.value || baseTask.value.status === 'draft');
const canEditRoute = computed(() => isDraft.value && fields.taskType === 'mass_production');
const preparationRoute = computed(() =>
  props.mode === 'technical' && canEditRoute.value ? fields.routeId : null,
);
const {
  steps,
  requiredCount,
  edited: stepsEdited,
  invalid: stepsInvalid,
  loading: stepsLoading,
  failed: stepsFailed,
  load: loadSteps,
  toggle: toggleStep,
  selection: stepSelection,
  restore: restoreSteps,
} = useTaskPreparationSteps(
  baseTask,
  preparationRoute,
  () => props.visible && props.scope.isCurrent(),
);
const showBoard = ref(false);
const TaskBoardPreview = defineAsyncComponent(() => import('./TaskBoardPreview.vue'));
const formalOrder = computed(() =>
  steps.value.map((step) => step.stepName + (step.enabled ? '' : '（不随卡）')).join(' → '),
);
const RouteBoardDialog = defineAsyncComponent({
  loader: () => import('../../../components/route-board/RouteBoardDialog.vue'),
  onError(_error, _retry, fail) {
    showBoard.value = false;
    if (props.visible) ElMessage.error('任务画板未加载，请重试。');
    fail();
  },
});
const boardSteps = computed<BoardStep[]>(() =>
  steps.value.map((step) => ({
    key: `step-${step.routeStepId}`,
    stepName: step.stepName,
    stepCode: step.stepCode,
    required: step.enabled,
    remark: step.remark ?? '',
  })),
);
const canEditTaskType = computed(() => isDraft.value && !fields.workOrderId);
const canEditPlan = computed(() => !baseTask.value || canEditTaskPlan(baseTask.value));
const locked = computed(
  () =>
    submitting.value ||
    latestLoading.value ||
    Boolean(blockedReason.value || (failure.value && failure.value.kind !== 'rejected')),
);
const dirty = computed(
  () =>
    failure.value?.kind === 'unconfirmed' ||
    failure.value?.kind === 'blocked' ||
    stepsEdited.value ||
    changedFields.value.length > 0,
);
defineExpose({ submitting, dirty });

const selectedProduct = computed(() => {
  const task = baseTask.value;
  if (
    task?.productId &&
    task.productCode &&
    task.productName &&
    task.unit &&
    task.productId === fields.productId
  ) {
    return { id: task.productId, code: task.productCode, name: task.productName, unit: task.unit };
  }
  if (pickedProduct.value?.id === fields.productId) return pickedProduct.value;
});
const productUnit = computed(() => selectedProduct.value?.unit);
const selectedOrder = computed(() =>
  pickedOrder.value?.id === fields.workOrderId ? pickedOrder.value : undefined,
);
const allocation = computed(() => {
  const task = baseTask.value;
  if (!fields.workOrderId) return;
  const sameOrder = task?.workOrderId === fields.workOrderId;
  const order = selectedOrder.value ?? (sameOrder ? task.workOrderAllocation : undefined);
  if (!order) return;
  const { plannedQuantity, assignedQuantity, unit } = order;
  const quantity = parseProductionQuantity(fields.plannedQuantity);
  const previousQuantity = sameOrder && task.status !== 'cancelled' ? task.plannedQuantity : 0;
  const afterAssigned =
    quantity === null ? undefined : assignedQuantity - previousQuantity + quantity;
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
  const task = baseTask.value;
  const order = selectedOrder.value;
  if (order)
    return [order.workOrderNo, order.productCode, order.productName].filter(Boolean).join(' / ');
  if (task && fields.workOrderId === task.workOrderId) return task.workOrderNo ?? undefined;
});
const selectedWorkOrderType = computed(() => {
  const task = baseTask.value;
  if (selectedOrder.value) return selectedOrder.value.orderType;
  if (task && fields.workOrderId === task.workOrderId) return task.workOrderType;
});
const workOrderTypeError = computed(() => {
  const type = selectedWorkOrderType.value;
  return type && type !== fields.taskType ? '请选择同类型工单，或清空所属工单。' : undefined;
});
const originalRouteLabel = computed(() => {
  const task = baseTask.value;
  return fields.routeId === task?.routeId ? (task.routeCode ?? undefined) : undefined;
});
const originalOwner = computed(() => {
  const task = baseTask.value;
  if (!task?.ownerId) return;
  return {
    id: task.ownerId,
    displayName: task.ownerName ?? task.ownerId,
    enabled: task.ownerEnabled,
  };
});

function selectProduct(product?: WorkOrderProductOptionDto): void {
  delete errors.productId;
  pickedProduct.value = product;
}

function selectWorkOrder(order?: TaskWorkOrderOption): void {
  pickedOrder.value = order;
  if (!order || baseTask.value) return;
  selectProduct({
    id: order.productId,
    code: order.productCode ?? '',
    name: order.productName,
    unit: order.unit,
  });
  fields.productId = order.productId;
}

function selectTaskType(type: typeof fields.taskType): void {
  if (!canEditTaskType.value) return;
  fields.taskType = type;
  if (type === 'research') fields.routeId = null;
}

function clearDateErrors(): void {
  delete errors.planStartDate;
  delete errors.planEndDate;
}

function clearQuantityErrors(): void {
  delete errors.plannedQuantity;
  delete errors.confirmOutput;
  confirmedOutput.value = false;
}

function dispositionFor(
  row: TaskMaterialDemandLineDto,
): TaskMaterialDispositionDto['disposition'] | undefined {
  const choice = decisions[row.id];
  if (choice?.version !== row.version) return;
  return choice.disposition === 'retain' && !correctingTask.value?.workOrderId
    ? undefined
    : choice.disposition;
}

function chooseDisposition(row: TaskMaterialDemandLineDto, disposition: unknown): void {
  if (disposition !== 'withdraw' && disposition !== 'retain') return;
  decisions[row.id] = { demandId: row.id, version: row.version, disposition };
  materialDecisionError.value = '';
}

async function save(): Promise<void> {
  if (
    locked.value ||
    numberLoading.value ||
    stepsInvalid.value ||
    !props.visible ||
    workOrderTypeError.value
  )
    return;
  clearErrors();
  const task = baseTask.value;
  const { productId, workOrderId, ownerId, taskType, routeId, marketOwnerId } = fields;
  const productModel = fields.productModel.trim();
  const plannedQuantity = parseProductionQuantity(fields.plannedQuantity);
  const planStartDate = fields.planStartDate || null;
  const planEndDate = fields.planEndDate || null;
  const remark = fields.remark.trim() || null;
  const edited = changedFields.value;
  if (props.mode === 'market') {
    if (!marketOwnerId) errors.marketOwnerId = '请选择市场负责人。';
    if (isDraft.value) {
      if (!productModel || [...productModel].length > productModelLimit)
        errors.productModel = `请填写产品型号，最多 ${productModelLimit} 个字符。`;
      const { error } = parseProductionNumber(
        'production_batch',
        fields.taskNo,
        toBeijingDateString(new Date()),
      );
      if (error) errors.taskNo = error;
    } else if (quantityChange.value && task) {
      if (!quantityReason.value.trim()) errors.reason = '请填写订单数量变更原因。';
      if (quantityChange.value < task.finalOutput.availableQuantity && !confirmedOutput.value)
        errors.confirmOutput = '新订单数量低于已确认产出，请勾选确认。';
    }
  }
  if (props.mode === 'technical' && !productId) errors.productId = '请选择产品。';
  if (props.mode === 'assign' && !ownerId) errors.ownerId = '请选择技术负责人。';
  if ((!task || edited.includes('plannedQuantity')) && plannedQuantity === null)
    errors.plannedQuantity = invalidProductionQuantityMessage;
  if (
    (!task || edited.includes('planStartDate') || edited.includes('planEndDate')) &&
    planStartDate &&
    planEndDate &&
    planEndDate < planStartDate
  ) {
    errors.planEndDate = '计划结束日期不能早于计划开始日期。';
  }
  if (
    (!task || edited.includes('remark')) &&
    remark &&
    [...remark].length > workOrderMaxLength.remark
  )
    errors.remark = `备注最多可填写 ${workOrderMaxLength.remark} 个字符。`;
  if (Object.keys(errors).length) return;

  if (!task) {
    if (!marketOwnerId || plannedQuantity === null) return;
    const body = {
      taskNo: fields.taskNo,
      productModel,
      marketOwnerId,
      taskType,
      plannedQuantity,
      planStartDate,
      planEndDate,
      remark,
    };
    const saved = await submit((options) => createProductionTask(body, options));
    applySaved(saved);
    return;
  }

  const materialDispositions: TaskMaterialDispositionDto[] = [];
  if (correctingTask.value) {
    if (!materials.loaded.value) return;
    for (const row of materials.rows.value) {
      const disposition = dispositionFor(row);
      if (!disposition) {
        materialDecisionError.value = '请为每一行剩余需求选择处理方式。';
        return;
      }
      materialDispositions.push({ demandId: row.id, version: row.version, disposition });
    }
  }
  const changes: Omit<UpdateProductionTaskDto, 'version'> =
    props.mode === 'assign'
      ? {
          ownerId: ownerId ? changedValue(task.ownerId, ownerId) : undefined,
        }
      : props.mode === 'technical'
        ? {
            workOrderId: changedValue(task.workOrderId, workOrderId),
            productId: productId ? changedValue(task.productId, productId) : undefined,
            routeId: changedValue(task.routeId, routeId),
            ...stepSelection(),
            materialDispositions: correctingTask.value ? materialDispositions : undefined,
          }
        : {
            taskNo: isDraft.value ? changedValue(task.taskNo, fields.taskNo) : undefined,
            productModel: isDraft.value ? changedValue(task.productModel, productModel) : undefined,
            marketOwnerId: marketOwnerId
              ? changedValue(task.marketOwnerId, marketOwnerId)
              : undefined,
            plannedQuantity:
              plannedQuantity === null
                ? undefined
                : changedValue(task.plannedQuantity, plannedQuantity),
            reason: quantityChange.value ? quantityReason.value.trim() : undefined,
            taskType: canEditTaskType.value ? changedValue(task.taskType, taskType) : undefined,
            planStartDate: changedValue(task.planStartDate, planStartDate),
            planEndDate: changedValue(task.planEndDate, planEndDate),
            remark: edited.includes('remark') ? changedValue(task.remark, remark) : undefined,
          };
  if (Object.values(changes).every((value) => value === undefined)) {
    emit('close');
    return;
  }
  const body = { ...changes, version: task.version };
  const saved = await submit((options) => updateProductionTask(task.id, body, options), task.id);
  if (!saved && failure.value?.code === taskMaterialDecisionRequired) void materials.reload();
  applySaved(saved);
}

function changedValue<T>(previous: T | null, next: T): T | undefined {
  return previous === next ? undefined : next;
}

function applySaved(task?: ProductionTask): void {
  if (failure.value?.code === 'NUMBER_ALREADY_USED') {
    errors.taskNo = failure.value.message;
    clearFailure();
    return;
  }
  if (!task) return;
  if (props.scope.isActive())
    ElMessage.success(`任务 ${task.taskNo} ${baseTask.value ? '已保存' : '已新增'}。`);
  emit('saved', task, baseTask.value?.workOrderId);
}

async function retrySave(): Promise<void> {
  if (!latestLoading.value) applySaved(await retry());
}

function clearErrors(): void {
  for (const field of Object.keys(errors) as (keyof typeof errors)[]) delete errors[field];
  materialDecisionError.value = '';
}

async function refreshTask(): Promise<void> {
  if (latestLoading.value || submitting.value || !props.visible || !props.scope.isCurrent()) return;
  const current = baseTask.value;
  if (!current) return;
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

const refreshedFields = computed(() => {
  const task = latestTask.value;
  if (!task || !canEdit(task, props.mode)) return;
  const changes = Object.fromEntries(
    changedFields.value
      .filter((field) => canKeepPlanField(task, field))
      .map((field) => [field, fields[field]]),
  );
  const next = Object.assign(initialFields(task), changes);
  const productId = changedFields.value.includes('productId') ? fields.productId : task.productId;
  const workOrderId = fields.workOrderId;
  const order = selectedOrder.value;
  if (
    changedFields.value.includes('workOrderId') &&
    (workOrderId === null ||
      workOrderId === task.workOrderId ||
      (order?.id === workOrderId &&
        order.productId === productId &&
        order.orderType === next.taskType))
  ) {
    next.workOrderId = workOrderId;
  }
  if (!next.workOrderId || next.workOrderId !== task.workOrderId) next.productId = productId;
  if (
    next.workOrderId &&
    next.workOrderId === task.workOrderId &&
    next.taskType !== task.taskType &&
    next.taskType !== task.workOrderType
  ) {
    next.taskType = task.taskType;
    next.routeId = task.routeId;
  }
  if (
    task.status === 'draft' &&
    next.taskType === 'research' &&
    (next.taskType !== task.taskType || next.routeId !== task.routeId)
  ) {
    next.routeId = null;
  }
  return next;
});

const latestTaskSummary = computed(() => {
  const task = latestTask.value;
  if (!task) return '';
  const summary = `最新记录为${taskStage(task)}，产品型号 ${task.productModel || '—'}，产品 ${taskProductLabel(task)}，订单数量 ${formatQuantity(task.plannedQuantity, task.unit)}，技术负责人 ${taskOwnerName(task)}。`;
  const next = refreshedFields.value;
  if (next && changedFields.value.some((field) => fields[field] !== next[field]))
    return `${summary} 继续编辑时，已锁定或与最新资料冲突的字段会使用最新记录。`;
  return summary;
});

function acceptLatest(): void {
  const task = latestTask.value;
  const next = refreshedFields.value;
  if (!task || !next || latestLoading.value || submitting.value) return;
  Object.assign(fields, next);
  baseTask.value = task;
  confirmedOutput.value = false;
  if (next.workOrderId === task.workOrderId || next.workOrderId !== pickedOrder.value?.id)
    pickedOrder.value = undefined;
  if (next.productId === task.productId || next.productId !== pickedProduct.value?.id)
    pickedProduct.value = undefined;
  latestTask.value = undefined;
  clearErrors();
  clearFailure();
}

function canKeepPlanField(task: ProductionTask, field: TaskField): boolean {
  if (
    [
      'ownerId',
      'marketOwnerId',
      'plannedQuantity',
      'planStartDate',
      'planEndDate',
      'remark',
    ].includes(field)
  )
    return canEditTaskPlan(task);
  return task.status === 'draft' && field !== 'workOrderId' && field !== 'productId';
}
</script>

<style scoped>
.task-board-entry {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 10px;
}
.formal-steps {
  display: flex;
  gap: 4px 12px;
  flex-wrap: wrap;
  align-items: baseline;
  margin-top: 8px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.formal-order {
  overflow-wrap: anywhere;
  max-height: 90px;
  overflow: auto;
  line-height: 1.6;
}
.preparation-steps {
  --task-step-list-max-height: min(35dvh, 320px);
}
.preparation-steps .detail-section-heading {
  margin-top: 0;
}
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
.task-form {
  container-type: inline-size;
}
.order-type-hint {
  margin-inline-start: 8px;
  color: var(--el-text-color-regular);
  font-size: var(--el-font-size-extra-small);
}
.task-summary {
  margin-bottom: 18px;
  overflow-wrap: anywhere;
}
.quantity-notice {
  margin-bottom: 12px;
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
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-light);
}
.allocation-summary h3 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
  line-height: 22px;
}
.allocation-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, 0.7fr);
  align-items: start;
  gap: 12px 28px;
}
.allocation-quantities {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}
.allocation-quantities dt {
  color: var(--el-text-color-regular);
  font-size: 13px;
  line-height: 22px;
}
.allocation-quantities dd {
  margin: 8px 0 0;
  font-size: 14px;
  line-height: 32px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.allocation-grid .allocation-quantity {
  margin-bottom: 0;
}
.allocation-quantity :deep(.el-form-item__error) {
  position: static;
  width: 100%;
}
.allocation-preview {
  margin-top: 12px;
}
.material-dispositions {
  margin-bottom: 16px;
}
.material-dispositions-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.material-dispositions-heading h3 {
  margin: 0 0 8px;
  font-size: 14px;
}
.material-decision-error {
  margin: 8px 0 0;
  color: var(--el-color-danger);
}
@container (max-width: 570px) {
  .task-fields,
  .allocation-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 640px) {
  .task-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
