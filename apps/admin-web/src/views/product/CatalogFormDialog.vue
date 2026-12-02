<template>
  <el-dialog
    :model-value="visible"
    :title="title"
    :width="width"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="requestClose"
  >
    <el-alert
      v-if="notice"
      class="form-notice"
      type="warning"
      :title="notice"
      :closable="false"
      show-icon
    />
    <el-form
      :id="formId"
      :label-width="labelWidth"
      :disabled="submitting"
      @submit.prevent="requestSave"
    >
      <slot />
    </el-form>
    <template #footer>
      <div class="dialog-actions">
        <el-button
          v-if="notice"
          :disabled="submitting"
          class="review-button"
          @click="$emit('review')"
        >
          返回列表核对
        </el-button>
        <el-button
          :disabled="submitting"
          @click="requestClose"
          >取消</el-button
        >
        <el-button
          :form="formId"
          native-type="submit"
          type="primary"
          :disabled="!canSave"
          :loading="submitting"
        >
          保存
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { useId } from 'vue';

const props = defineProps<{
  visible: boolean;
  title: string;
  width: string;
  labelWidth: string;
  submitting: boolean;
  notice?: string;
  canSave: boolean;
}>();
const emit = defineEmits<{ close: []; save: []; review: [] }>();
const formId = useId();

function requestClose(): void {
  if (!props.submitting) emit('close');
}

function requestSave(): void {
  if (!props.submitting && props.canSave) emit('save');
}
</script>

<style scoped>
.form-notice {
  margin-bottom: 16px;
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
.review-button {
  margin-right: auto;
}
</style>
