<template>
  <el-dropdown
    v-if="files.length > 1"
    trigger="click"
    :disabled="Boolean(pendingAction)"
  >
    <el-button
      link
      type="primary"
      :loading="Boolean(pendingAction)"
      >预览 SOP<el-icon><ArrowDown /></el-icon
    ></el-button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item
          v-for="file in choices"
          :key="file.id"
          :disabled="!file.preview"
          @click="openPreview(file.id)"
        >
          <span class="file-name">
            {{ file.originalName }}
            <template v-if="!file.preview">（暂不支持预览）</template>
            <template v-else-if="file.trial">（试用）</template>
          </span>
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
  <template v-else-if="files.length">
    <el-button
      v-if="choices[0].preview"
      link
      type="primary"
      :title="files[0].originalName"
      :loading="Boolean(pendingAction)"
      @click="openPreview(files[0].id)"
      >预览 SOP{{ choices[0].trial ? '（试用）' : '' }}</el-button
    >
    <el-text
      v-else
      type="info"
      size="small"
      :title="files[0].originalName"
      >SOP 暂不支持预览</el-text
    >
  </template>
  <AttachmentPreviewDialog
    v-if="previewState"
    v-bind="previewState"
    @close="closePreview"
  />
</template>

<script setup lang="ts">
import { ArrowDown } from '@element-plus/icons-vue';
import { computed, ref } from 'vue';
import { getWorkbenchStepSopContent } from '../../../api/generated/production-tracking';
import { useTechnicalFileActions } from '../../../composables/use-technical-file-actions';
import { previewOf } from '../../../utils/file-preview';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { TrackingStep } from './tracking-requests';

const props = defineProps<{
  taskId: string;
  stepId: string;
  files: TrackingStep['sopFiles'];
  scope: WorkOrderPageScope;
}>();
const choices = computed(() =>
  props.files.map((file) => {
    const preview = previewOf(file.originalName);
    return { ...file, preview, trial: preview?.format === 'dxf' || preview?.format === 'dwg' };
  }),
);
const selectedId = ref<string>();
const { preview, pendingAction, previewState, closePreview } = useTechnicalFileActions(
  () => props.files.find((file) => file.id === selectedId.value) ?? null,
  () => props.scope.isCurrent() && props.scope.isActive(),
  (fileId, options) => getWorkbenchStepSopContent(props.taskId, props.stepId, fileId, options),
);

function openPreview(fileId: string): void {
  if (pendingAction.value) return;
  selectedId.value = fileId;
  void preview();
}
</script>

<style scoped>
.file-name {
  max-width: min(360px, 70vw);
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
