<template>
  <el-dialog
    :model-value="visible"
    :title="title"
    :width="width"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :close-on-press-escape="!locked"
    :show-close="!locked"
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
          :disabled="locked"
          class="review-button"
          @click="$emit('review')"
        >
          返回列表核对
        </el-button>
        <el-button
          :disabled="locked"
          @click="requestClose"
          >取消</el-button
        >
        <el-button
          :form="formId"
          native-type="submit"
          type="primary"
          :disabled="locked || !canSave"
          :loading="submitting"
        >
          保存
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';

const props = defineProps<{
  visible: boolean;
  title: string;
  width: string;
  labelWidth: string;
  submitting: boolean;
  pending?: boolean;
  notice?: string;
  canSave: boolean;
}>();
const emit = defineEmits<{ close: []; save: []; review: [] }>();
const formId = useId();
const locked = computed(() => props.submitting || props.pending);

function requestClose(): void {
  if (!locked.value) emit('close');
}

function requestSave(): void {
  if (!locked.value && props.canSave) emit('save');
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
