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
          v-for="file in files"
          :key="file.id"
          :disabled="!canPreviewFile(file.originalName)"
          @click="openPreview(file.id)"
        >
          <span class="file-name">
            {{ file.originalName }}
            <template v-if="!canPreviewFile(file.originalName)">（暂不支持预览）</template>
          </span>
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
  <template v-else-if="files.length">
    <el-button
      v-if="canPreviewFile(files[0].originalName)"
      link
      type="primary"
      :title="files[0].originalName"
      :loading="Boolean(pendingAction)"
      @click="openPreview(files[0].id)"
      >预览 SOP</el-button
    >
    <el-text
      v-else
      type="info"
      size="small"
      :title="files[0].originalName"
      >SOP 暂不支持预览</el-text
    >
  </template>
</template>

<script setup lang="ts">
import { ArrowDown } from '@element-plus/icons-vue';
import { ref } from 'vue';
import { getWorkbenchStepSopContent } from '../../../api/generated/production-tracking';
import { useTechnicalFileActions } from '../../../composables/use-technical-file-actions';
import { canPreviewFile } from '../../../utils/file-preview';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { TrackingStep } from './tracking-requests';

const props = defineProps<{
  taskId: string;
  stepId: string;
  files: TrackingStep['sopFiles'];
  scope: WorkOrderPageScope;
}>();
const selectedId = ref<string>();
const { preview, pendingAction } = useTechnicalFileActions(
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
