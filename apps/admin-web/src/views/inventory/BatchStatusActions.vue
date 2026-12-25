<template>
  <el-button
    v-if="canEdit"
    link
    type="primary"
    :disabled="submission.submitting.value"
    @click="edit"
    >{{ batch.batchStatus === 'available' ? '冻结' : '解冻' }}</el-button
  >
  <RouteDialog
    :model-value="enabled && Boolean(editing)"
    :title="`${actionLabel}批次 ${batch.batchCode}`"
    width="min(520px, calc(100% - 32px))"
    :close-on-press-escape="!submission.submitting.value"
    :show-close="!submission.submitting.value"
    :before-close="discard"
  >
    <el-form @submit.prevent="save">
      <el-form-item
        label="变更原因"
        required
        :error="error"
      >
        <el-input
          v-model="reason"
          type="textarea"
          :rows="4"
          v-bind="textLimit(inventoryMaxLength.reason)"
          show-word-limit
          :disabled="locked"
          :placeholder="`请填写${actionLabel}原因`"
          aria-label="批次状态变更原因"
          @input="error = ''"
        />
      </el-form-item>
      <SubmissionNotice
        :message="submission.failure.value"
        :conflict="submission.conflict.value"
        :unconfirmed="submission.unconfirmed.value"
        :retryable="submission.retryable.value"
        :busy="submission.submitting.value"
        can-refresh
        allow-discard
        @refresh="refreshConflict"
        @retry="retry"
        @discard="discard"
      />
      <div class="status-actions">
        <el-button
          v-if="submission.unconfirmed.value"
          :disabled="submission.submitting.value"
          @click="checkStatus"
          >核对批次状态</el-button
        >
        <el-button
          :disabled="submission.submitting.value"
          @click="discard"
          >取消</el-button
        >
        <el-button
          type="primary"
          native-type="submit"
          :loading="submission.submitting.value"
          :disabled="locked"
          >确认{{ actionLabel }}</el-button
        >
      </div>
    </el-form>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  inventoryMaxLength,
  otherInboundPermissions,
  purchaseInboundPermissions,
} from '@mes/contracts/inventory';
import { textLength } from '@mes/contracts/text';
import { computed, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import type { InventoryBatchDto } from '../../api/generated/api.schemas';
import { updateInventoryBatchStatus } from '../../api/generated/inventory';
import RouteDialog from '../../components/RouteDialog.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useAuthStore } from '../../stores/auth';
import { textLimit } from '../../text-limit';
import { batchStatusMeta } from './inventory-presentation';
import { useBatchEditor, type BatchEditorProps } from './use-batch-editor';

const props = defineProps<BatchEditorProps>();
const emit = defineEmits<{ saved: [] }>();
const auth = useAuthStore();
const canEdit = computed(
  () =>
    props.batch.batchStatus !== 'disabled' &&
    auth.hasPermission(
      props.batch.hasPurchaseSource
        ? purchaseInboundPermissions.confirm
        : otherInboundPermissions.confirm,
    ),
);
const editing = shallowRef<InventoryBatchDto>();
const reason = ref('');
const error = ref('');
const actionLabel = computed(() =>
  (editing.value ?? props.batch).batchStatus === 'available' ? '冻结' : '解冻',
);
const changed = computed(() => !!editing.value && !!reason.value.trim());
const {
  submission,
  locked,
  discard,
  refreshConflict: reloadLatest,
} = useBatchEditor(props, editing, changed, canEdit);

function edit() {
  if (!canEdit.value || editing.value) return;
  reason.value = '';
  error.value = '';
  editing.value = props.batch;
}

function saved() {
  editing.value = undefined;
  if (props.enabled) ElMessage.success('批次状态已更新');
  emit('saved');
}

async function save() {
  const batch = editing.value;
  if (!canEdit.value || !batch || batch.batchStatus === 'disabled' || locked.value) return;
  const value = reason.value.trim();
  if (!value || textLength(value) > inventoryMaxLength.reason) {
    error.value = `变更原因须为 1 至 ${inventoryMaxLength.reason} 个字符`;
    return;
  }
  error.value = '';
  const status = batch.batchStatus === 'available' ? 'frozen' : 'available';
  const version = batch.version;
  if (
    await submission.submit((options) =>
      updateInventoryBatchStatus(batch.id, { version, status, reason: value }, options),
    )
  )
    saved();
}

async function retry() {
  if (await submission.retry()) saved();
}

async function refreshConflict() {
  const previous = editing.value?.batchStatus;
  await reloadLatest();
  if (editing.value && editing.value.batchStatus !== previous) {
    editing.value = undefined;
    if (props.enabled) ElMessage.info('批次状态已经变更，请核对最新状态。');
    emit('saved');
  }
}

async function checkStatus() {
  const latest = await props.reload();
  if (!props.enabled || !editing.value) return;
  if (!latest) {
    ElMessage.warning('暂时无法核对批次状态，请稍后重试。');
    return;
  }
  if (latest.batchStatus !== editing.value.batchStatus) emit('saved');
  ElMessage.info(`当前批次状态为「${batchStatusMeta(latest.batchStatus).label}」。`);
}

defineExpose({ discard });
</script>

<style scoped>
.status-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}
</style>
