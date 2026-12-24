<template>
  <section class="line-corrections">
    <el-descriptions
      :column="2"
      border
    >
      <el-descriptions-item label="单号">{{ order.orderNo }}</el-descriptions-item>
      <el-descriptions-item label="明细行 ID">{{ line.id }}</el-descriptions-item>
      <el-descriptions-item :label="inventoryItemKindLabels[order.kind]">
        {{ line.code }} · {{ line.name }}
      </el-descriptions-item>
      <el-descriptions-item label="库存批次">{{ line.batchCode ?? '—' }}</el-descriptions-item>
      <el-descriptions-item :label="'首次' + quantityLabel">
        {{ formatInventoryQuantity(line.quantity) }} {{ line.unit }}
      </el-descriptions-item>
      <el-descriptions-item :label="quantityLabel">
        {{ formatInventoryQuantity(line.effectiveQuantity) }} {{ line.unit }}
      </el-descriptions-item>
    </el-descriptions>

    <SubmissionNotice
      :message="submission.failure.value"
      :conflict="submission.conflict.value"
      :unconfirmed="submission.unconfirmed.value"
      :retryable="submission.retryable.value"
      :busy="submission.submitting.value || refreshingOrder"
      can-refresh
      allow-discard
      @refresh="refreshForReview"
      @retry="retry"
      @discard="cancelEditing"
    />
    <el-form
      label-position="top"
      @submit.prevent="submit"
    >
      <InlineHint tone="warning">填写核实后的总数量。确认后，差额立即计入原批次库存。</InlineHint>
      <el-form-item
        :label="'更正后' + quantityLabel"
        required
        :error="showErrors ? quantityError : undefined"
      >
        <el-input-number
          ref="quantityInput"
          :disabled="locked"
          :model-value="targetQuantity"
          :min="0"
          :max="inventoryMaxQuantity"
          :step="1"
          :precision="0"
          inputmode="numeric"
          :formatter="() => quantityText"
          :parser="recordQuantityInput"
          @update:model-value="updateQuantity"
        />
        <span class="quantity-unit">{{ line.unit }}</span>
        <span
          v-if="stockChange && !quantityError"
          class="quantity-effect"
        >
          库存将{{ stockChange > 0 ? '增加' : '减少' }}
          {{ formatInventoryQuantity(Math.abs(stockChange)) }} {{ line.unit }}
        </span>
      </el-form-item>
      <el-form-item
        label="更正原因"
        required
        :error="showErrors && !reason.trim() ? '请填写更正原因。' : undefined"
      >
        <el-input
          v-model="reason"
          :disabled="locked"
          type="textarea"
          :rows="2"
          v-bind="textLimit(inventoryMaxLength.reason)"
          show-word-limit
        />
      </el-form-item>
    </el-form>
  </section>
</template>

<script setup lang="ts">
import {
  inventoryDirections,
  inventoryItemKindLabels,
  inventoryMaxLength,
  inventoryMaxQuantity,
} from '@mes/contracts/inventory';
import { ElMessage, type InputNumberInstance } from 'element-plus';
import { computed, onScopeDispose, ref, useTemplateRef } from 'vue';
import type {
  InventoryCommandResultDto,
  InventoryOrderDetailDto,
} from '../../api/generated/api.schemas';
import { correctInventoryLine } from '../../api/generated/inventory';
import InlineHint from '../../components/InlineHint.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useAuthStore } from '../../stores/auth';
import { textLimit } from '../../text-limit';
import {
  canCorrectInventoryMovement,
  inventoryId,
  inventoryOrderPermissions,
} from './inventory-navigation';
import {
  formatInventoryQuantity,
  inventoryDirectionLabels,
  type PostedInventoryLine,
} from './inventory-presentation';

const props = defineProps<{
  order: InventoryOrderDetailDto;
  line: PostedInventoryLine;
  active: boolean;
  refreshingOrder: boolean;
  orderReadFailed: boolean;
  refreshOrder: () => Promise<boolean>;
}>();
const emit = defineEmits<{ corrected: []; cancel: [] }>();
const quantityLabel = computed(() => inventoryDirectionLabels[props.order.direction] + '量');
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const quantityInput = useTemplateRef<InputNumberInstance>('quantityInput');
const canStart = computed(() =>
  inventoryDirections.some((direction) =>
    canCorrectInventoryMovement(direction, props.order.sourceType, auth.hasPermission),
  ),
);
const initialQuantityText = String(props.line.effectiveQuantity);
const quantityText = ref(initialQuantityText);
const targetQuantity = computed(() => {
  const text = quantityText.value.trim();
  const quantity = Number(text);
  return /^\d+$/u.test(text) && quantity <= inventoryMaxQuantity ? quantity : undefined;
});
const reason = ref('');
const showErrors = ref(false);
let disposed = false;
onScopeDispose(() => (disposed = true));
const isCurrent = () =>
  !disposed &&
  auth.sessionGeneration === generation &&
  auth.hasPermission(inventoryOrderPermissions(props.order.direction, props.order.sourceType).view);
const submission = useIdempotentSubmission<InventoryCommandResultDto>(
  { isCurrent, isActive: () => props.active },
  (result) => inventoryId(result.id) !== undefined,
  'transport',
);
const dirty = computed(
  () => quantityText.value !== initialQuantityText || Boolean(reason.value.trim()),
);
const closeStatus = computed(() =>
  submission.submitting.value
    ? 'saving'
    : dirty.value || submission.unconfirmed.value
      ? 'dirty'
      : 'clean',
);
const locked = computed(
  () =>
    !canStart.value ||
    props.refreshingOrder ||
    props.orderReadFailed ||
    submission.submitting.value ||
    submission.unconfirmed.value ||
    submission.conflict.value,
);
const stockChange = computed(() => {
  if (targetQuantity.value === undefined) return 0;
  const difference = targetQuantity.value - props.line.effectiveQuantity;
  return props.order.direction === 'inbound' ? difference : -difference;
});
const quantityError = computed(() => {
  const quantity = targetQuantity.value;
  if (quantity === undefined)
    return `请填写 0 至 ${formatInventoryQuantity(inventoryMaxQuantity)} 的整数数量。`;
  if (quantity === props.line.effectiveQuantity) return quantityLabel.value + '与更正前相同。';
  const movement = stockChange.value > 0 ? 'inbound' : 'outbound';
  if (!canCorrectInventoryMovement(movement, props.order.sourceType, auth.hasPermission))
    return '没有办理此数量变动所需的权限。';
});

function recordQuantityInput(text: string): string {
  // 保留原文，让小数、负数和越界值在校验时仍然可见。
  quantityText.value = text;
  return targetQuantity.value === undefined ? '' : text.trim();
}

function updateQuantity(value?: number | null): void {
  if (value == null || value === targetQuantity.value) return;
  if (targetQuantity.value !== undefined || quantityText.value.trim() === '') {
    quantityText.value = String(value);
  }
}

function confirmDiscard(): Promise<boolean> {
  return submission.confirmDiscard(dirty.value);
}

async function cancelEditing(): Promise<void> {
  if (!(await confirmDiscard())) return;
  emit('cancel');
}

async function refreshForReview(): Promise<void> {
  if (!(await props.refreshOrder())) return;
  submission.reset();
}

function finish(): void {
  submission.reset();
  emit('corrected');
  if (props.active) ElMessage.success('数量更正已确认，库存已更新。');
}

async function submit(): Promise<void> {
  if (locked.value) return;
  showErrors.value = true;
  const quantity = targetQuantity.value;
  const trimmedReason = reason.value.trim();
  if (quantity === undefined || quantityError.value || !trimmedReason) return;
  const { direction, id, version, sourceType } = props.order;
  const { id: lineId, effectiveQuantity } = props.line;
  const body = {
    version,
    expectedEffectiveQuantity: effectiveQuantity,
    quantity,
    reason: trimmedReason,
  };
  if (
    await submission.submit((request) =>
      correctInventoryLine(direction, id, lineId, body, { sourceType }, request),
    )
  )
    finish();
}

async function retry(): Promise<void> {
  if (await submission.retry()) finish();
}

defineExpose({
  closeStatus,
  confirmDiscard,
  submit,
  cancelEditing,
  locked,
  focus: () => quantityInput.value?.focus(),
});
</script>

<style scoped>
.line-corrections {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.line-corrections :deep(.el-descriptions__content) {
  overflow-wrap: anywhere;
}
.quantity-unit {
  margin-inline: 8px 12px;
}
.quantity-effect {
  color: var(--el-text-color-secondary);
}
</style>
