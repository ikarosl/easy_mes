<template>
  <section class="line-corrections">
    <h3
      ref="heading"
      tabindex="-1"
    >
      更正记录
    </h3>
    <el-descriptions
      :column="2"
      border
    >
      <el-descriptions-item label="单号">{{ order.orderNo }}</el-descriptions-item>
      <el-descriptions-item label="行号">{{ line.lineNo }}</el-descriptions-item>
      <el-descriptions-item :label="inventoryItemKindLabels[order.kind]">
        {{ line.code }} · {{ line.name }}
      </el-descriptions-item>
      <el-descriptions-item label="库存批次">{{ line.batchCode ?? '—' }}</el-descriptions-item>
      <el-descriptions-item :label="order.direction === 'inbound' ? '首次入库量' : '首次出库量'">
        {{ formatInventoryQuantity(line.quantity) }} {{ line.unit }}
      </el-descriptions-item>
      <el-descriptions-item :label="order.direction === 'inbound' ? '入库量' : '出库量'">
        {{ formatInventoryQuantity(line.effectiveQuantity) }} {{ line.unit }}
      </el-descriptions-item>
    </el-descriptions>

    <template v-if="editing">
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
        :disabled="locked"
        @submit.prevent="submit"
      >
        <InlineHint tone="warning">确认后，本行数量和原批次库存将立即更新。</InlineHint>
        <el-form-item
          label="更正后数量"
          required
          :error="showErrors ? quantityError : undefined"
        >
          <el-input-number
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
            type="textarea"
            :rows="2"
            :maxlength="inventoryTextLimit"
            show-word-limit
          />
        </el-form-item>
        <div class="correction-actions">
          <el-button
            :disabled="submission.submitting.value"
            @click="cancelEditing"
            >取消</el-button
          >
          <el-button
            type="primary"
            native-type="submit"
            :loading="submission.submitting.value"
            >确认更正</el-button
          >
        </div>
      </el-form>
    </template>

    <InventoryListPanel
      label="更正记录"
      :loading="loading"
      :error="error"
      :page="page"
      :page-size="pageSize"
      :total="result?.total"
      compact
      @refresh="load"
      @page-change="changePage"
      @page-size-change="changePageSize"
    >
      <template
        v-if="canStart && !editing"
        #actions
      >
        <el-button
          :disabled="refreshingOrder || orderReadFailed"
          @click="startEditing"
          >发起更正</el-button
        >
      </template>
      <el-table
        v-loading="loading"
        :data="result?.items ?? []"
        row-key="id"
        :empty-text="error ? '更正记录未加载' : '本行暂无更正记录'"
      >
        <el-table-column
          label="更正前"
          min-width="110"
          align="right"
        >
          <template #default="{ row }">
            {{ row.beforeSource ?? (formatInventoryQuantity(row.beforeQuantity) + ' ' + line.unit) }}
          </template>
        </el-table-column>
        <el-table-column
          label="更正后"
          min-width="110"
          align="right"
        >
          <template #default="{ row }">
            {{ row.afterSource ?? (formatInventoryQuantity(row.afterQuantity) + ' ' + line.unit) }}
          </template>
        </el-table-column>
        <el-table-column
          label="差额"
          min-width="100"
          align="right"
        >
          <template #default="{ row }">
            {{ row.afterSource ? '—' : (formatInventoryQuantityChange(row.afterQuantity - row.beforeQuantity) + ' ' + line.unit) }}
          </template>
        </el-table-column>
        <el-table-column
          label="更正原因"
          prop="reason"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column
          label="操作人"
          min-width="104"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.createdByName ?? row.createdBy }}</template>
        </el-table-column>
        <el-table-column
          label="更正时间"
          min-width="164"
        >
          <template #default="{ row }">{{ formatInventoryTime(row.createdAt) }}</template>
        </el-table-column>
      </el-table>
    </InventoryListPanel>
  </section>
</template>

<script setup lang="ts">
import {
  inventoryDirections,
  inventoryItemKindLabels,
  inventoryMaxQuantity,
} from '@mes/contracts/inventory';
import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, ref, useTemplateRef } from 'vue';
import type {
  InventoryCommandResultDto,
  InventoryOrderDetailDto,
} from '../../api/generated/api.schemas';
import { correctInventoryLine, listInventoryLineCorrections } from '../../api/generated/inventory';
import InlineHint from '../../components/InlineHint.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useAuthStore } from '../../stores/auth';
import InventoryListPanel from './InventoryListPanel.vue';
import { inventoryTextLimit } from './inventory-draft';
import {
  canCorrectInventoryMovement,
  inventoryId,
  inventoryOrderPermissions,
} from './inventory-navigation';
import {
  formatInventoryQuantity,
  formatInventoryQuantityChange,
  formatInventoryTime,
  type PostedInventoryLine,
} from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

const props = defineProps<{
  order: InventoryOrderDetailDto;
  line: PostedInventoryLine;
  active: boolean;
  startInEditor: boolean;
  refreshingOrder: boolean;
  orderReadFailed: boolean;
  refreshOrder: () => Promise<boolean>;
}>();
const emit = defineEmits<{ corrected: [] }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const heading = useTemplateRef('heading');
const canStart = computed(() =>
  inventoryDirections.some((direction) =>
    canCorrectInventoryMovement(direction, props.order.sourceType, auth.hasPermission),
  ),
);
const editing = ref(props.startInEditor && canStart.value);
let initialQuantityText = String(props.line.effectiveQuantity);
const quantityText = ref(initialQuantityText);
const targetQuantity = computed(() => {
  const text = quantityText.value.trim();
  const quantity = Number(text);
  return /^\d+$/u.test(text) && quantity <= inventoryMaxQuantity ? quantity : undefined;
});
const reason = ref('');
const showErrors = ref(false);
const revision = ref(0);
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
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => revision.value,
    enabled: () => props.active && isCurrent(),
    async fetchPage(page, signal) {
      const { data } = await listInventoryLineCorrections(
        props.order.direction,
        props.order.id,
        props.line.id,
        page,
        { signal },
      );
      return data;
    },
  });

const dirty = computed(
  () =>
    editing.value && (quantityText.value !== initialQuantityText || Boolean(reason.value.trim())),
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
  if (quantity === props.line.effectiveQuantity) return '数量与更正前相同。';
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

function startEditing(): void {
  if (!canStart.value) return;
  initialQuantityText = String(props.line.effectiveQuantity);
  quantityText.value = initialQuantityText;
  reason.value = '';
  showErrors.value = false;
  editing.value = true;
}

function confirmDiscard(): Promise<boolean> {
  return submission.confirmDiscard(dirty.value);
}

async function cancelEditing(): Promise<void> {
  if (!(await confirmDiscard())) return;
  submission.reset();
  editing.value = false;
}

async function refreshForReview(): Promise<void> {
  if (!(await props.refreshOrder())) return;
  changePage(1);
  submission.reset();
}

function finish(): void {
  editing.value = false;
  page.value = 1;
  revision.value += 1;
  emit('corrected');
  if (props.active) ElMessage.success('数量更正已确认，库存已更新。');
}

async function submit(): Promise<void> {
  if (locked.value || !editing.value) return;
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
  focus: () => heading.value?.focus({ preventScroll: true }),
});
</script>

<style scoped>
.line-corrections {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.line-corrections h3 {
  margin: 0;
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
.correction-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
