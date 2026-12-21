<template>
  <div
    v-if="!editing"
    class="batch-summary"
  >
    <span
      >有效期至 <strong>{{ batch.expiresOn || '—' }}</strong></span
    >
    <span
      >库位 <strong>{{ batch.storageLocation || '—' }}</strong></span
    >
    <span
      >参数 <strong>{{ batch.batchParameter || '—' }}</strong></span
    >
    <span
      >批次备注 <strong class="batch-remark">{{ batch.batchRemark || '—' }}</strong></span
    >
    <button
      v-if="canEdit"
      type="button"
      class="text-action"
      aria-label="编辑批次资料"
      @click="edit"
    >
      编辑
    </button>
  </div>
  <el-form
    v-else
    size="small"
    @submit.prevent="save"
  >
    <BatchDetailsFields
      :fields="fields"
      :read-only="locked"
    />
    <div class="inline-actions">
      <el-button
        type="primary"
        native-type="submit"
        :disabled="!changed || locked"
        :loading="submission.submitting.value"
        >保存</el-button
      >
      <el-button
        :disabled="submission.submitting.value"
        @click="discard"
        >取消</el-button
      >
    </div>
  </el-form>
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
</template>

<script setup lang="ts">
import { otherInboundPermissions, purchaseInboundPermissions } from '@mes/contracts/inventory';
import { computed, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import type { InventoryBatchDto } from '../../api/generated/api.schemas';
import { updateInventoryBatchDetails } from '../../api/generated/inventory';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useAuthStore } from '../../stores/auth';
import { batchFieldsFrom } from './inventory-draft';
import BatchDetailsFields from './BatchDetailsFields.vue';
import { useBatchEditor, type BatchEditorProps } from './use-batch-editor';

const props = defineProps<BatchEditorProps>();
const emit = defineEmits<{ saved: [] }>();
const auth = useAuthStore();
const canEdit = computed(() =>
  auth.hasPermission(
    props.batch.hasPurchaseSource
      ? purchaseInboundPermissions.confirm
      : otherInboundPermissions.confirm,
  ),
);
const editing = shallowRef<InventoryBatchDto>();
const fields = ref(batchFieldsFrom());
const changes = computed(() => {
  const patch: Partial<ReturnType<typeof batchFieldsFrom>> = {};
  if (editing.value) {
    for (const field of [
      'expiresOn',
      'storageLocation',
      'batchParameter',
      'batchRemark',
    ] as const) {
      const value = fields.value[field]?.trim() || null;
      if (value !== editing.value[field]) patch[field] = value;
    }
  }
  return patch;
});
const changed = computed(() => Object.keys(changes.value).length > 0);
const {
  submission,
  locked,
  discard,
  refreshConflict: reloadLatest,
} = useBatchEditor(props, editing, changed, canEdit);

async function refreshConflict() {
  const patch = changes.value;
  await reloadLatest();
  if (editing.value) fields.value = { ...batchFieldsFrom(editing.value), ...patch };
}

function edit() {
  editing.value = props.batch;
  fields.value = batchFieldsFrom(props.batch);
}
function saved() {
  editing.value = undefined;
  if (props.enabled) ElMessage.success('批次资料已保存');
  emit('saved');
}
async function save() {
  if (!editing.value || !changed.value || locked.value) return;
  const body = {
    ...changes.value,
    version: editing.value.version,
  };
  if (
    await submission.submit((options) => updateInventoryBatchDetails(props.batch.id, body, options))
  )
    saved();
}
async function retry() {
  if (await submission.retry()) saved();
}
defineExpose({ discard });
</script>
<style scoped>
.batch-summary {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 18px;
  overflow-wrap: anywhere;
}
.batch-summary strong {
  color: var(--el-text-color-primary);
  font-weight: 500;
}
.batch-remark {
  white-space: pre-wrap;
}
.inline-actions {
  margin-top: 8px;
}
</style>
