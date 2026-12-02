<template>
  <el-dialog
    :model-value="visible"
    :title="title"
    :width="width ?? 'min(760px, calc(100% - 32px))'"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="requestClose"
  >
    <el-alert
      v-if="failure"
      class="mutation-notice"
      :title="failure.message"
      type="warning"
      :closable="false"
      show-icon
    />
    <slot />
    <template #footer>
      <div class="mutation-actions">
        <el-button
          :disabled="submitting"
          @click="requestClose"
          >返回</el-button
        >
        <slot name="recovery" />
        <el-button
          v-if="retryable"
          type="primary"
          :loading="submitting"
          @click="$emit('retry')"
          >重试原请求</el-button
        >
        <el-button
          v-else
          :type="danger ? 'danger' : 'primary'"
          :loading="submitting"
          :disabled="disabled"
          @click="$emit('confirm')"
          >{{ confirmLabel }}</el-button
        >
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { RouteMessageBox } from '../../../utils/route-message-box';

const props = defineProps<{
  visible: boolean;
  title: string;
  confirmLabel: string;
  width?: string;
  disabled?: boolean;
  danger?: boolean;
  submitting: boolean;
  dirty: boolean;
  failure?: { kind: string; message: string };
  retryable?: boolean;
}>();
const emit = defineEmits<{ close: []; confirm: []; retry: [] }>();
let confirmingDiscard = false;

async function requestClose(): Promise<void> {
  if (props.submitting || confirmingDiscard) return;
  if (!props.dirty) {
    emit('close');
    return;
  }
  confirmingDiscard = true;
  try {
    const message =
      props.failure?.kind === 'unconfirmed' || props.failure?.kind === 'blocked'
        ? '办理结果待确认。离开后请先核对任务记录。'
        : '当前输入尚未保存，确定放弃吗？';
    await RouteMessageBox.confirm(message, '放弃当前输入', {
      type: 'warning',
      confirmButtonText: '放弃',
      cancelButtonText: '继续保留',
    });
    if (props.visible) emit('close');
  } catch {
    // 继续保留当前输入。
  } finally {
    confirmingDiscard = false;
  }
}
</script>

<style scoped>
.mutation-notice {
  margin-bottom: 16px;
}
.mutation-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px 12px;
}
.mutation-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
