<template>
  <div
    v-if="!editing"
    class="inline-actions"
  >
    <span>{{ batch.supplierName ?? '—' }}</span>
    <button
      v-if="canEdit"
      type="button"
      class="text-action"
      aria-label="编辑供应商"
      @click="edit"
    >
      编辑
    </button>
    <small
      v-else-if="canMaintain && batch.hasPurchaseSource"
      class="source-note"
      >随采购行确定</small
    >
  </div>
  <el-form
    v-else
    @submit.prevent="save"
  >
    <span
      v-if="batch.hasPurchaseSource"
      class="source-note"
      >该批次已关联采购行，只能补填对应的供应商。</span
    >
    <div class="inline-actions supplier-controls">
      <PurchaseCandidateSelect
        v-model="supplier"
        kind="supplier"
        :disabled="locked"
        :active="enabled && !locked"
      />
      <el-button
        size="small"
        type="primary"
        native-type="submit"
        :disabled="!changed || locked"
        :loading="submission.submitting.value"
        >保存</el-button
      >
      <el-button
        size="small"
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
import { computed, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import { batchSupplierMaintenancePermissions } from '@mes/contracts/inventory';
import type { InventoryBatchDto } from '../../api/generated/api.schemas';
import { updateInventoryBatchSupplier } from '../../api/generated/inventory';
import { useBatchEditor, type BatchEditorProps } from './use-batch-editor';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useAuthStore } from '../../stores/auth';
import PurchaseCandidateSelect from '../procurement/PurchaseCandidateSelect.vue';
import type { PurchaseOption } from '../procurement/purchase-order-form';

const props = defineProps<BatchEditorProps>();
const emit = defineEmits<{ saved: [] }>();
const auth = useAuthStore();
const canMaintain = computed(() => batchSupplierMaintenancePermissions.some(auth.hasPermission));
const canEdit = computed(
  () =>
    canMaintain.value &&
    (props.batch.hasPurchaseSource === false ||
      (props.batch.hasPurchaseSource === true && !props.batch.supplierId)),
);
const editing = shallowRef<InventoryBatchDto>();
const supplier = ref<PurchaseOption | null>(null);
const changed = computed(
  () => !!editing.value && (supplier.value?.id ?? null) !== editing.value.supplierId,
);
const { submission, locked, discard, refreshConflict } = useBatchEditor(
  props,
  editing,
  changed,
  canEdit,
);
function edit() {
  if (!canEdit.value) return;
  editing.value = props.batch;
  supplier.value = props.batch.supplierId
    ? { id: props.batch.supplierId, label: props.batch.supplierName ?? '' }
    : null;
}
function saved() {
  editing.value = undefined;
  if (props.enabled) ElMessage.success('批次供应商已保存');
  emit('saved');
}
async function save() {
  if (!editing.value || !changed.value || locked.value) return;
  const body = { supplierId: supplier.value?.id ?? null, version: editing.value.version };
  if (
    await submission.submit((options) =>
      updateInventoryBatchSupplier(props.batch.id, body, options),
    )
  )
    saved();
}
async function retry() {
  if (await submission.retry()) saved();
}
defineExpose({ discard });
</script>
<style scoped>
.supplier-controls {
  row-gap: 6px;
}
.supplier-controls :deep(.remote-search-select) {
  flex: 1 1 180px;
  min-width: min(180px, 100%);
  max-width: 320px;
}
.source-note {
  font: inherit;
  color: var(--el-text-color-secondary);
}
</style>
