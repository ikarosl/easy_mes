<template>
  <span
    v-if="canChangeStatus || canDisable"
    class="batch-status-actions"
  >
    <el-button
      v-if="canChangeStatus"
      link
      type="primary"
      :disabled="statusSubmission.submitting.value"
      @click="openStatus(statusNext!)"
      >{{ statusActionLabel }}</el-button
    >
    <el-button
      v-if="canDisable"
      link
      type="danger"
      :disabled="statusSubmission.submitting.value"
      @click="openStatus('disabled')"
      >停用</el-button
    >
  </span>
  <el-dialog
    v-model="statusDialogVisible"
    :title="statusDialogTitle"
    width="min(520px, calc(100% - 32px))"
    append-to-body
    :close-on-click-modal="!statusSubmission.submitting.value"
    :close-on-press-escape="!statusSubmission.submitting.value"
    :show-close="!statusSubmission.submitting.value"
  >
    <el-form @submit.prevent="submitStatus">
      <el-form-item
        label="变更原因"
        required
        :error="statusError"
      >
        <el-input
          v-model="statusReason"
          type="textarea"
          :rows="4"
          maxlength="2000"
          show-word-limit
          :disabled="statusSubmission.submitting.value"
          :placeholder="statusDialogHint"
          aria-label="批次状态变更原因"
        />
      </el-form-item>
      <SubmissionNotice
        :message="statusSubmission.failure.value"
        :conflict="statusSubmission.conflict.value"
        :unconfirmed="statusSubmission.unconfirmed.value"
        :retryable="statusSubmission.retryable.value"
        :busy="statusSubmission.submitting.value"
        can-refresh
        @refresh="refreshStatusConflict"
        @retry="retryStatus"
      />
      <div class="status-actions">
        <el-button
          :disabled="statusSubmission.submitting.value"
          @click="closeStatus"
          >取消</el-button
        >
        <el-button
          type="primary"
          native-type="submit"
          :loading="statusSubmission.submitting.value"
          >确认{{ statusActionLabel }}</el-button
        >
      </div>
    </el-form>
  </el-dialog>
</template>

<script setup lang="ts">
import {
  otherInboundPermissions,
  purchaseInboundPermissions,
  type InventoryBatchStatus,
} from '@mes/contracts/inventory';
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { updateInventoryBatchStatus } from '../../api/generated/inventory';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useAuthStore } from '../../stores/auth';
import type { BatchEditorProps } from './use-batch-editor';

const props = defineProps<BatchEditorProps>();
const emit = defineEmits<{ saved: [] }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const canEdit = computed(() =>
  auth.hasPermission(
    props.batch.hasPurchaseSource
      ? purchaseInboundPermissions.confirm
      : otherInboundPermissions.confirm,
  ),
);
const canChangeStatus = computed(() => canEdit.value && props.batch.batchStatus !== 'disabled');
const canDisable = computed(() => canEdit.value && props.batch.batchStatus !== 'disabled');
const statusDialogVisible = ref(false);
const statusTarget = ref<InventoryBatchStatus>();
const statusReason = ref('');
const statusError = ref('');
const statusSubmission = useIdempotentSubmission<{ id: string }>(
  {
    isCurrent: () => auth.sessionGeneration === generation && canChangeStatus.value,
    isActive: () => props.enabled,
  },
  (result) => result.id === props.batch.id,
  'transport',
);
const statusNext = computed<InventoryBatchStatus | undefined>(() => {
  if (props.batch.batchStatus === 'available') return 'frozen';
  if (props.batch.batchStatus === 'frozen') return 'available';
  return undefined;
});
function statusAction(status: InventoryBatchStatus): string {
  if (status === 'frozen') return '冻结';
  if (status === 'available') return '解冻';
  return '停用';
}
const statusActionLabel = computed(() =>
  statusTarget.value
    ? statusAction(statusTarget.value)
    : statusNext.value
      ? statusAction(statusNext.value)
      : '状态',
);
const statusDialogTitle = computed(() => `${statusActionLabel.value}批次`);
const statusDialogHint = computed(() =>
  statusTarget.value === 'frozen'
    ? '例如：生产中断，暂存待复工'
    : statusTarget.value === 'available'
      ? '例如：已核对可以继续使用'
      : '请说明停用原因',
);
function openStatus(next: InventoryBatchStatus) {
  statusTarget.value = next;
  statusReason.value = '';
  statusError.value = '';
  statusSubmission.reset();
  statusDialogVisible.value = true;
}
function closeStatus() {
  if (statusSubmission.submitting.value) return;
  statusDialogVisible.value = false;
  statusTarget.value = undefined;
  statusSubmission.reset();
}
async function submitStatus() {
  const target = statusTarget.value;
  const reason = statusReason.value.trim();
  if (!target) return;
  if (!reason) {
    statusError.value = '请填写变更原因';
    return;
  }
  statusError.value = '';
  const result = await statusSubmission.submit((options) =>
    updateInventoryBatchStatus(
      props.batch.id,
      { version: props.batch.version, status: target, reason },
      options,
    ),
  );
  if (result) {
    closeStatus();
    if (props.enabled) ElMessage.success('批次状态已更新');
    emit('saved');
  }
}
async function refreshStatusConflict() {
  const latest = await props.reload();
  if (latest) {
    statusSubmission.reset();
    statusTarget.value = undefined;
    statusDialogVisible.value = false;
  }
}
async function retryStatus() {
  if (await statusSubmission.retry()) {
    closeStatus();
    if (props.enabled) ElMessage.success('批次状态已更新');
    emit('saved');
  }
}
</script>

<style scoped>
.batch-status-actions {
  display: inline-flex;
  align-items: center;
  margin-left: 8px;
  gap: 4px;
  vertical-align: middle;
}
.status-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}
</style>
