<template>
  <el-dialog
    :model-value="open"
    :title="title"
    :width="width"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="requestClose"
    @open-auto-focus="$emit('focus')"
  >
    <slot name="context" />
    <el-form
      :id="formId"
      class="dialog-form"
      :label-width="labelWidth ?? '92px'"
      @submit.prevent="$emit('confirm')"
    >
      <slot />
    </el-form>
    <template #footer>
      <div class="dialog-actions">
        <el-button
          :disabled="submitting"
          @click="requestClose"
          >取消</el-button
        >
        <el-button
          type="primary"
          :form="formId"
          native-type="submit"
          :loading="submitting"
          >{{ confirmText }}</el-button
        >
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { UserDialogEvents } from '../user-fields';

defineOptions({ name: 'UserActionDialog' });

const props = defineProps<{
  open: boolean;
  title: string;
  width: string;
  formId: string;
  labelWidth?: string;
  confirmText: string;
  submitting: boolean;
}>();
const emit = defineEmits<UserDialogEvents & { focus: [] }>();

function requestClose(): void {
  if (!props.submitting) emit('cancel');
}
</script>

<style scoped>
.dialog-form :deep(.el-input),
.dialog-form :deep(.el-select) {
  width: 100%;
}

.dialog-form :deep(.el-form-item) {
  margin-bottom: 18px;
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
