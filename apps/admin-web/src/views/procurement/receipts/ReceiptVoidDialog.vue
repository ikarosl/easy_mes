<template>
  <RouteDialog
    v-if="scope.isActive() && targetId"
    :model-value="Boolean(targetId)"
    title="整单作废到货"
    width="min(880px, calc(100% - 32px))"
    :show-close="!submission.submitting.value"
    :close-on-press-escape="!submission.submitting.value"
    :before-close="close"
  >
    <SubmissionNotice
      class="void-notice"
      :message="submission.failure.value"
      :busy="submission.submitting.value"
      :unconfirmed="submission.unconfirmed.value"
      :retryable="submission.retryable.value"
      :conflict="submission.conflict.value"
      can-refresh
      allow-discard
      @retry="retry"
      @refresh="load"
      @discard="close"
    />
    <el-alert
      v-if="readError"
      :title="readError"
      type="error"
      :closable="false"
      class="void-notice"
      show-icon
    >
      <el-button
        link
        type="primary"
        @click="load"
        >重试读取明细</el-button
      >
    </el-alert>
    <div
      v-loading="loading"
      class="void-preview"
    >
      <template v-if="basis">
        <el-alert
          v-if="basis.isVoided"
          title="本张到货单已作废。"
          type="warning"
          :closable="false"
          class="void-notice"
          show-icon
        />
        <el-alert
          v-else
          title="作废后本单数量从有效到货累计扣除，原单可查。数量填写有误时可重新登记。"
          type="warning"
          :closable="false"
          class="void-notice"
          show-icon
        />
        <el-descriptions
          :column="2"
          border
          size="small"
        >
          <el-descriptions-item label="到货单">{{ basis.receiptNo }}</el-descriptions-item>
          <el-descriptions-item label="采购单">{{ basis.purchaseNo }}</el-descriptions-item>
          <el-descriptions-item label="供应商">{{ basis.supplierName }}</el-descriptions-item>
          <el-descriptions-item label="实际到货时间">{{
            formatBeijingDateTime(basis.receivedAt)
          }}</el-descriptions-item>
        </el-descriptions>
        <ReceiptLinesTable :lines="basis.lines" />
      </template>
    </div>
    <el-form
      label-position="top"
      class="void-reason"
      @submit.prevent="confirm"
    >
      <el-form-item
        label="作废原因"
        required
      >
        <el-input
          v-model="reason"
          type="textarea"
          :rows="3"
          v-bind="textLimit(procurementMaxLength.reason)"
          show-word-limit
          :disabled="locked || basis?.isVoided"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button
        :disabled="submission.submitting.value"
        @click="close"
        >关闭</el-button
      >
      <el-button
        type="danger"
        :disabled="!canConfirm"
        :loading="submission.submitting.value"
        @click="confirm"
      >
        确认作废整单
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { procurementMaxLength } from '@mes/contracts/procurement';
import { textLimit } from '../../../text-limit';
import { formatBeijingDateTime } from '@mes/utils';
import { ElMessage } from 'element-plus';
import { computed, onActivated, ref, shallowRef } from 'vue';
import type { ReceiptCommandResultDto, ReceiptDetailDto } from '../../../api/generated/api.schemas';
import {
  getPurchaseReceipt,
  voidPurchaseReceipt,
} from '../../../api/generated/procurement-receipts';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import ReceiptLinesTable from './ReceiptLinesTable.vue';
import type { ReceiptPageScope } from './receipt-page-scope';

const props = defineProps<{ scope: ReceiptPageScope; canVoid: boolean }>();
const emit = defineEmits<{ saved: [id: string]; closed: [] }>();
const targetId = ref('');
const reason = ref('');
const basis = shallowRef<ReceiptDetailDto>();
const readError = ref('');
const loading = ref(false);
let pendingRead = false;
const request = useLatestReadRequest(() => (loading.value = false));
const submission = useIdempotentSubmission<ReceiptCommandResultDto>(
  props.scope,
  (data) => data.id === targetId.value,
  'transport',
);
const locked = computed(
  () => submission.submitting.value || submission.unconfirmed.value || !props.canVoid,
);
const visible = computed(() => Boolean(targetId.value));
const dirty = computed(
  () => visible.value && Boolean(reason.value.trim() || submission.unconfirmed.value),
);
const canConfirm = computed(() =>
  Boolean(
    basis.value &&
    !basis.value.isVoided &&
    reason.value.trim() &&
    !loading.value &&
    !readError.value &&
    !locked.value &&
    !submission.conflict.value,
  ),
);

async function load(): Promise<void> {
  const id = targetId.value;
  if (!id || !request.isActive() || !props.scope.isCurrent() || locked.value) return;
  const current = request.begin(() => targetId.value === id && props.scope.isCurrent());
  loading.value = true;
  pendingRead = true;
  readError.value = '';
  try {
    const { data } = await getPurchaseReceipt(id, {
      signal: current.signal,
      skipErrorHandling: true,
    });
    if (!current.isCurrent()) return;
    if (
      data.id !== id ||
      !data.lines.length ||
      data.lineCount !== data.lines.length ||
      new Set(data.lines.map((line) => line.id)).size !== data.lines.length ||
      data.lines.some((line) => line.receiptId !== id)
    ) {
      readError.value = '到货单明细未加载完整，请重试。';
      return;
    }
    basis.value = data;
    submission.reset();
  } catch (cause) {
    if (current.isCurrent())
      readError.value = props.scope.readError(cause, '作废依据读取失败，已保留原因。');
  } finally {
    if (current.isCurrent()) {
      loading.value = false;
      pendingRead = false;
    }
  }
}

function open(id: string): void {
  if (!props.canVoid || visible.value || !props.scope.isActive() || !props.scope.isCurrent())
    return;
  targetId.value = id;
  reason.value = '';
  basis.value = undefined;
  submission.reset();
  void load();
}

function finish(): void {
  targetId.value = '';
  pendingRead = false;
  request.invalidate();
}

async function close(): Promise<void> {
  if (!(await submission.confirmDiscard(dirty.value))) return;
  finish();
  emit('closed');
}

async function confirm(): Promise<void> {
  if (!canConfirm.value || !basis.value) return;
  const { id, version, lines } = basis.value;
  const input = {
    version,
    reason: reason.value.trim(),
    lines: lines.map((line) => ({ receiptLineId: line.id, version: line.version })),
  };
  const result = await submission.submit((options) => voidPurchaseReceipt(id, input, options));
  if (result) saved(result.id);
}

async function retry(): Promise<void> {
  if (!props.canVoid) return;
  const result = await submission.retry();
  if (result) saved(result.id);
}

function saved(id: string): void {
  finish();
  if (props.scope.isActive()) ElMessage.success('整张到货单已作废。');
  emit('saved', id);
}

onActivated(() => {
  if (targetId.value && pendingRead && !loading.value) void load();
});
defineExpose({ open, visible, dirty, busy: submission.submitting });
</script>

<style scoped>
.void-notice {
  margin-bottom: 12px;
}

.void-preview {
  min-height: 48px;
}

.void-reason {
  margin-top: 12px;
}
</style>
