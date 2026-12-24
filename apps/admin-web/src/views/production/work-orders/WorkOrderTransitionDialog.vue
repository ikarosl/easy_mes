<template>
  <RouteDialog
    :model-value="visible"
    :title="action.title"
    width="min(760px, calc(100% - 32px))"
    :close-on-press-escape="!transition.submitting"
    :show-close="!transition.submitting"
    :before-close="() => $emit('close')"
  >
    <el-alert
      v-if="transition.failure"
      class="transition-alert"
      type="warning"
      :title="transition.failure"
      :closable="false"
      show-icon
    />
    <el-skeleton
      v-if="!order && transition.loading"
      :rows="5"
      animated
    />
    <template v-if="order">
      <el-alert
        class="transition-alert"
        :title="instruction"
        :type="
          transition.mode === 'release' && !releaseMissingFields.length && order.status === 'draft'
            ? 'info'
            : 'warning'
        "
        :closable="false"
        show-icon
      />
      <el-descriptions
        :column="2"
        border
      >
        <el-descriptions-item label="工单号"
          ><strong>{{ order.workOrderNo }}</strong></el-descriptions-item
        >
        <el-descriptions-item label="状态">
          <el-tag :type="orderStatusMeta(order.status).type">{{
            orderStatusMeta(order.status).label
          }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="产品">
          {{
            order.productCode ? `${order.productCode} / ${order.productName}` : order.productName
          }}
        </el-descriptions-item>
        <el-descriptions-item label="计划数量">{{
          formatQuantity(order.plannedQuantity, order.unit)
        }}</el-descriptions-item>
        <el-descriptions-item label="负责人">{{ formatOwner(order) }}</el-descriptions-item>
        <el-descriptions-item
          v-if="transition.mode === 'complete' || transition.mode === 'early-close'"
          label="已确认产出"
        >
          {{
            order.finalOutput.confirmedOutputCount
              ? formatQuantity(order.finalOutput.availableQuantity, order.unit)
              : '暂无已确认产出'
          }}
        </el-descriptions-item>
      </el-descriptions>
      <section
        v-if="transition.mode === 'complete' || transition.mode === 'early-close'"
        class="task-summary"
      >
        <h3>生产任务</h3>
        <div class="empty-hint">{{ taskSummary }}</div>
      </section>
      <el-form
        v-if="reasonLabel"
        class="reason-form"
        label-position="top"
        @submit.prevent="$emit('confirm')"
      >
        <el-form-item
          :label="reasonLabel"
          :error="transition.reasonError"
          :required="reasonRequired"
        >
          <el-input
            v-model="reason"
            type="textarea"
            :rows="3"
            v-bind="textLimit(transitionTextLimit(transition.mode))"
            :placeholder="`请填写${reasonLabel}`"
            :readonly="transition.submitting"
            show-word-limit
          />
        </el-form-item>
      </el-form>
    </template>
    <p
      v-else-if="!transition.loading"
      class="empty-hint"
    >
      工单 {{ transition.workOrderNo }}
    </p>

    <template #footer>
      <div class="dialog-actions">
        <el-button
          :disabled="transition.submitting"
          @click="$emit('close')"
          >返回</el-button
        >
        <el-button
          v-if="canOpenEdit"
          :disabled="transition.loading"
          @click="$emit('edit')"
          >编辑工单</el-button
        >
        <el-button
          v-if="transition.needsRefresh || !order"
          :loading="transition.loading"
          @click="$emit('refresh')"
        >
          刷新工单
        </el-button>
        <el-button
          :type="reasonLabel ? 'danger' : 'primary'"
          :loading="transition.submitting"
          :disabled="!canConfirm"
          @click="$emit('confirm')"
        >
          {{ action.confirm }}
        </el-button>
      </div>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import { workOrderCloseTypeLabels, workOrderStatusLabels } from '@mes/contracts/production';
import { computed } from 'vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import {
  canConfirmWorkOrderTransition,
  transitionTextLimit,
  workOrderActions,
  type WorkOrderTransition,
} from './use-work-order-transitions';
import {
  canCloseUnproducedWorkOrder,
  canCompleteWorkOrder,
  formatOwner,
  formatQuantity,
  orderStatusMeta,
  orderTaskProgress,
} from './work-order-presentation';

const props = defineProps<{
  visible: boolean;
  canEdit: boolean;
  transition: WorkOrderTransition;
}>();
const reason = defineModel<string>('reason', { required: true });
defineEmits<{ close: []; confirm: []; edit: []; refresh: [] }>();

const order = computed(() => props.transition.order);
const action = computed(() => workOrderActions[props.transition.mode]);
const reasonLabel = computed(() => {
  if (props.transition.mode === 'cancel') return '取消原因';
  if (props.transition.mode === 'early-close') return '关闭原因';
  if (props.transition.mode === 'archive') return '归档备注';
  return '';
});
const reasonRequired = computed(() => ['cancel', 'early-close'].includes(props.transition.mode));
const canConfirm = computed(
  () =>
    canConfirmWorkOrderTransition(props.transition) &&
    (!reasonRequired.value || Boolean(reason.value.trim())),
);
const taskSummary = computed(() => {
  const progress = order.value ? orderTaskProgress(order.value.taskProgress) : [];
  return progress.length
    ? progress.map(({ label, count }) => `${label} ${count} 张`).join('，')
    : '暂无生产任务';
});
const releaseMissingFields = computed(() => {
  const selected = order.value;
  if (props.transition.mode !== 'release' || selected?.status !== 'draft') return [];
  const missing = [];
  if (!selected.productId || props.transition.productUnavailable) missing.push('可用产品');
  if (selected.ownerEnabled !== true) missing.push('启用的负责人');
  return missing;
});
const canOpenEdit = computed(() => props.canEdit && releaseMissingFields.value.length > 0);
const instruction = computed(() => {
  const selected = order.value;
  const { mode } = props.transition;
  if (!selected) return '';
  const neededStatus =
    mode === 'archive'
      ? 'completed'
      : mode === 'complete' || mode === 'early-close'
        ? 'released'
        : 'draft';
  if (selected.status !== neededStatus) {
    return `工单现为${orderStatusMeta(selected.status).label}，办理前请核对详情。`;
  }
  if (mode === 'release') {
    if (!releaseMissingFields.value.length)
      return `确认后工单变为“${workOrderStatusLabels.released}”，计划资料将锁定。`;
    const fields = releaseMissingFields.value.join('和');
    return props.canEdit
      ? `下达前，请编辑草稿并选择${fields}。`
      : `请有工单编辑权限的人员先为草稿选择${fields}。`;
  }
  if (mode === 'cancel')
    return `确认后工单变为“${workOrderStatusLabels.cancelled}”，此操作无法撤回。`;
  if (mode === 'complete') {
    return canCompleteWorkOrder(selected)
      ? `关联的非取消任务均已结束。确认后工单变为“${workOrderStatusLabels.completed}”。`
      : '至少需要一张非取消任务，且所有非取消任务均已结束，才可确认工单完工。';
  }
  if (mode === 'archive') return `确认后工单归档，状态变为“${workOrderStatusLabels.closed}”。`;
  if (!canCloseUnproducedWorkOrder(selected)) {
    return `当前工单仍有关联的非取消任务，无法按${workOrderCloseTypeLabels.unproduced}关闭。`;
  }
  return `确认后工单将按${workOrderCloseTypeLabels.unproduced}关闭，状态变为“${workOrderStatusLabels.closed}”，此操作无法撤回。`;
});
</script>

<style scoped>
.transition-alert {
  margin-bottom: 16px;
}
.reason-form,
.task-summary {
  margin-top: 18px;
}
.task-summary h3 {
  margin: 0 0 12px;
  font-size: 16px;
}
.empty-hint {
  padding: 16px;
  border: 1px dashed var(--el-border-color-light);
  border-radius: 6px;
  text-align: center;
  color: var(--el-text-color-regular);
}
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px 12px;
}
.dialog-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
