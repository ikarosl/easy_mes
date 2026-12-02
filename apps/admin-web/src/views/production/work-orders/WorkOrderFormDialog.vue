<template>
  <el-dialog
    :model-value="visible"
    :title="order ? '编辑工单' : '新增工单'"
    width="min(860px, calc(100% - 32px))"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="requestClose"
  >
    <el-alert
      v-if="failure"
      class="editor-notice"
      type="warning"
      :title="failure.message"
      :closable="false"
      show-icon
    />
    <section
      v-if="latestOrder"
      class="editor-notice"
      aria-label="最新工单资料"
    >
      <el-alert
        v-if="latestOrder.status !== 'draft'"
        type="warning"
        :title="`工单现为${orderStatusMeta(latestOrder.status).label}，当前只可核对草稿。`"
        :closable="false"
      />
      <el-descriptions
        v-else-if="latestChanges.length"
        title="最新工单资料"
        :column="2"
        border
      >
        <el-descriptions-item
          v-for="{ label, value } in latestChanges"
          :key="label"
          :label="label"
        >
          {{ value }}
        </el-descriptions-item>
      </el-descriptions>
      <p v-else>最新工单与打开时的资料一致。</p>
      <p v-if="latestOrder.status === 'draft'">使用最新版本会保留此处改过的内容。</p>
    </section>

    <el-form
      id="work-order-editor"
      class="dialog-form"
      label-width="108px"
      :disabled="submitting || createRecovery"
      @submit.prevent="requestSave"
    >
      <div class="form-grid">
        <el-form-item label="工单号">
          <span>{{ order?.workOrderNo || '保存时自动生成' }}</span>
        </el-form-item>
        <el-form-item
          label="工单类型"
          required
        >
          <el-select
            v-model="fields.orderType"
            placeholder="请选择工单类型"
            @change="$emit('field-change', 'orderType')"
          >
            <el-option
              v-for="({ label }, value) in orderTypes"
              :key="value"
              :label="label"
              :value="value"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          label="成品"
          :error="fieldErrors.productId"
          required
        >
          <WorkOrderProductPicker
            v-model="fields.productId"
            :original-product="originalProduct"
            :visible="visible"
            :scope="scope"
            @update:model-value="$emit('field-change', 'productId')"
          />
          <div
            v-if="order && !order.productId && !fields.productId"
            class="historical-product"
          >
            原手填产品为 {{ order.productName }}，请选择对应成品。
          </div>
        </el-form-item>
        <el-form-item
          label="计划数量"
          :error="fieldErrors.plannedQuantity"
          required
        >
          <el-input-number
            :key="order?.version"
            :model-value="plannedQuantity"
            :min="1"
            :max="maxWorkOrderQuantity"
            :precision="0"
            :step="1"
            inputmode="numeric"
            :formatter="formatPlannedQuantity"
            :parser="parsePlannedQuantityInput"
            @update:model-value="updatePlannedQuantity"
          />
        </el-form-item>
        <el-form-item
          label="负责人"
          :error="fieldErrors.workOrderOwnerId"
        >
          <WorkOrderOwnerPicker
            v-model="fields.workOrderOwnerId"
            :original-owner="originalOwner"
            :visible="visible"
            :scope="scope"
            @update:model-value="$emit('field-change', 'workOrderOwnerId')"
          />
        </el-form-item>
        <el-form-item
          label="客户名称"
          :error="fieldErrors.customerName"
        >
          <el-input
            v-model="fields.customerName"
            :maxlength="workOrderTextLengths.customerName"
            placeholder="可选填写"
            @input="$emit('field-change', 'customerName')"
          />
        </el-form-item>
        <el-form-item
          label="计划开始"
          :error="fieldErrors.planStartDate"
          required
        >
          <el-date-picker
            v-model="fields.planStartDate"
            type="date"
            value-format="YYYY-MM-DD"
            :value-on-clear="''"
            placeholder="选择日期"
            @change="$emit('field-change', 'planStartDate')"
          />
        </el-form-item>
        <el-form-item
          label="计划完成"
          :error="fieldErrors.planEndDate"
          required
        >
          <el-date-picker
            v-model="fields.planEndDate"
            type="date"
            value-format="YYYY-MM-DD"
            :value-on-clear="''"
            placeholder="选择日期"
            @change="$emit('field-change', 'planEndDate')"
          />
        </el-form-item>
        <el-form-item
          label="质量等级"
          :error="fieldErrors.qualityLevel"
        >
          <el-input
            v-model="fields.qualityLevel"
            :maxlength="workOrderTextLengths.qualityLevel"
            placeholder="客户质量等级代码"
            @input="$emit('field-change', 'qualityLevel')"
          />
        </el-form-item>
        <el-form-item
          label="外部订单号"
          :error="fieldErrors.externalOrderNo"
        >
          <el-input
            v-model="fields.externalOrderNo"
            :maxlength="workOrderTextLengths.externalOrderNo"
            placeholder="可选填写"
            @input="$emit('field-change', 'externalOrderNo')"
          />
        </el-form-item>
      </div>

      <el-form-item
        label="备注"
        :error="fieldErrors.remark"
      >
        <el-input
          v-model="fields.remark"
          type="textarea"
          :rows="3"
          :maxlength="workOrderTextLengths.remark"
          placeholder="可填写生产要求或注意事项"
          @input="$emit('field-change', 'remark')"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="dialog-actions">
        <el-button
          v-if="createRecovery"
          class="review-button"
          :disabled="submitting"
          @click="$emit('review-list')"
        >
          返回列表核对
        </el-button>
        <el-button
          :disabled="submitting"
          @click="requestClose"
        >
          取消
        </el-button>
        <template v-if="editRecovery">
          <el-button
            :loading="latestLoading"
            @click="$emit('refresh-latest')"
          >
            刷新最新工单
          </el-button>
          <el-button
            v-if="latestOrder?.status === 'draft'"
            type="primary"
            :disabled="latestLoading"
            @click="$emit('use-latest')"
          >
            使用最新版本
          </el-button>
        </template>
        <el-button
          v-else-if="createRecovery"
          type="primary"
          :loading="submitting"
          :disabled="failure?.kind !== 'unconfirmed'"
          @click="$emit('retry')"
        >
          重试原请求
        </el-button>
        <el-button
          v-else
          form="work-order-editor"
          native-type="submit"
          type="primary"
          :loading="submitting"
        >
          保存工单
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { WorkOrderDetailDto } from '../../../api/generated/api.schemas';
import WorkOrderOwnerPicker from './WorkOrderOwnerPicker.vue';
import WorkOrderProductPicker from './WorkOrderProductPicker.vue';
import {
  changedWorkOrderReview,
  maxWorkOrderQuantity,
  parseWorkOrderQuantity,
  workOrderTextLengths,
  type WorkOrderField,
  type WorkOrderFieldErrors,
  type WorkOrderFields,
} from './work-order-form';
import { orderStatusMeta, orderTypes } from './work-order-presentation';
import type { WorkOrderPageScope } from './work-order-requests';
import type { WorkOrderSaveFailure } from './use-work-order-editor';

const props = defineProps<{
  visible: boolean;
  order?: WorkOrderDetailDto;
  submitting: boolean;
  fieldErrors: WorkOrderFieldErrors;
  failure?: WorkOrderSaveFailure;
  latestOrder?: WorkOrderDetailDto;
  latestLoading: boolean;
  scope: WorkOrderPageScope;
}>();
const fields = defineModel<WorkOrderFields>('fields', { required: true });
const emit = defineEmits<{
  close: [];
  save: [];
  retry: [];
  'review-list': [];
  'refresh-latest': [];
  'use-latest': [];
  'field-change': [field: WorkOrderField];
}>();

const createRecovery = computed(
  () => !props.order && Boolean(props.failure && props.failure.kind !== 'rejected'),
);
const editRecovery = computed(() =>
  Boolean(
    props.order && (props.failure?.kind === 'conflict' || props.failure?.kind === 'unconfirmed'),
  ),
);
const originalOwner = computed(() => {
  const { order } = props;
  if (!order?.workOrderOwnerId) return undefined;
  return {
    id: order.workOrderOwnerId,
    displayName: order.ownerName || order.workOrderOwnerId,
    enabled: order.ownerEnabled,
  };
});
const originalProduct = computed(() => {
  const { order } = props;
  if (!order?.productId) return undefined;
  return {
    id: order.productId,
    code: order.productCode ?? '',
    name: order.productName,
  };
});
const plannedQuantity = computed(() => parseWorkOrderQuantity(fields.value.plannedQuantity));
const latestChanges = computed(() =>
  props.order && props.latestOrder ? changedWorkOrderReview(props.order, props.latestOrder) : [],
);

function formatPlannedQuantity(): string {
  return fields.value.plannedQuantity;
}

function parsePlannedQuantityInput(text: string): string {
  setPlannedQuantity(text);
  // 保留原始输入，避免数字框将小数或越界值改成可保存的数量。
  return plannedQuantity.value === null ? '' : text;
}

function updatePlannedQuantity(quantity: number | null | undefined): void {
  if (quantity != null && quantity !== plannedQuantity.value) setPlannedQuantity(String(quantity));
}

function setPlannedQuantity(text: string): void {
  if (text === fields.value.plannedQuantity) return;
  fields.value.plannedQuantity = text;
  emit('field-change', 'plannedQuantity');
}

function requestSave(): void {
  if (!props.submitting && !createRecovery.value && !editRecovery.value) emit('save');
}

function requestClose(): void {
  if (!props.submitting) emit('close');
}
</script>

<style scoped>
.editor-notice {
  margin-bottom: 16px;
  overflow-wrap: anywhere;
}
.editor-notice p {
  margin-block: 8px 0;
}
.dialog-form {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 20px;
}
.historical-product {
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}
.dialog-form :deep(.el-input),
.dialog-form :deep(.el-input-number),
.dialog-form :deep(.el-select),
.dialog-form :deep(.el-date-editor),
.dialog-form :deep(.el-textarea) {
  width: 100%;
}
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  justify-content: flex-end;
}
.dialog-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.review-button {
  margin-right: auto;
}
@media (max-width: 820px) {
  .form-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
