<template>
  <div
    v-if="files.length || canUpload"
    class="step-sop"
    :class="{ 'with-files': files.length }"
  >
    <template v-if="files.length">
      <span class="sop-label">SOP</span>
      <SpecificationFileList
        class="sop-files"
        :files="files"
        :active="active"
        :can-download="canDownloadSop()"
        preview-only
        :removable="canAttach"
        :disabled="disabled"
        @remove="emit('change', null)"
      >
        <template #dxf="{ file }">
          <el-button
            link
            type="primary"
            :disabled="!active"
            @click="drawingId = file.id"
            >预览（试用）</el-button
          >
          <DxfPreviewDialog
            v-if="drawingId === file.id && active"
            :file="file"
            @close="drawingId = null"
          />
        </template>
      </SpecificationFileList>
    </template>
    <span
      v-if="editable && files.length > 1"
      class="sop-label"
      >已有多份 SOP，仅供查看</span
    >
    <template v-if="canUpload">
      <input
        ref="picker"
        type="file"
        hidden
        :accept="UPLOAD_ACCEPT"
        :disabled="disabled"
        @change="upload"
      />
      <el-button
        v-if="uploading"
        link
        @click="cancelUpload"
        >取消上传（{{ progress }}%）</el-button
      >
      <el-button
        v-else
        link
        type="primary"
        :disabled="disabled"
        :aria-label="`第 ${position} 道工序，${step.stepName}，${uploadLabel}`"
        @click="picker?.click()"
        >{{ uploadLabel }}</el-button
      >
    </template>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, ref, watch } from 'vue';
import { uploadTechnicalFile } from '../../../api/generated/attachments';
import { getRequestError } from '../../../api/http';
import SpecificationFileList from '../../product/components/SpecificationFileList.vue';
import {
  UPLOAD_ACCEPT,
  validateTechnicalFileUpload,
} from '../../product/components/file-validation';
import type { ProductionTask } from './task-requests';
import DxfPreviewDialog from './DxfPreviewDialog.vue';
import { useTaskAccess } from './use-task-access';

type TaskStep = ProductionTask['steps'][number];
const props = defineProps<{
  step: TaskStep;
  position: number;
  active: boolean;
  editable: boolean;
  disabled: boolean;
}>();
const emit = defineEmits<{
  change: [file: TaskStep['sopFiles'][number] | null];
  uploading: [value: boolean];
}>();
const { canAttachSop, canUploadSop, canDownloadSop } = useTaskAccess();
const files = computed(() =>
  props.step.sopFileIds.map(
    (id) =>
      props.step.sopFiles.find((file) => file.id === id) ?? {
        id,
        originalName: `附件 ${id}（资料缺失）`,
      },
  ),
);
const singleFile = computed(() => props.editable && files.value.length <= 1);
const canAttach = computed(() => singleFile.value && canAttachSop());
const canUpload = computed(() => singleFile.value && canUploadSop());
const uploadLabel = computed(() => (files.value.length ? '替换 SOP' : '上传 SOP'));
const picker = ref<HTMLInputElement>();
const drawingId = ref<string | null>(null);
const uploading = ref(false);
const progress = ref(0);
let controller: AbortController | undefined;

function cancelUpload() {
  if (!controller) return;
  controller.abort();
  controller = undefined;
  uploading.value = false;
  emit('uploading', false);
}

async function upload() {
  const file = picker.value?.files?.[0];
  if (!file || !picker.value) return;
  picker.value.value = '';
  if (!props.active || props.disabled || !canUpload.value || controller) return;
  const message = validateTechnicalFileUpload(file);
  if (message) {
    ElMessage.warning(message);
    return;
  }
  const current = new AbortController();
  controller = current;
  progress.value = 0;
  uploading.value = true;
  emit('uploading', true);
  try {
    const { data } = await uploadTechnicalFile(
      { fileType: 'sop', file },
      {
        signal: current.signal,
        timeout: 0,
        skipErrorHandling: true,
        onUploadProgress: ({ loaded, total }) => {
          if (controller === current && total)
            progress.value = Math.min(100, Math.round((loaded / total) * 100));
        },
      },
    );
    if (controller !== current || !props.active || !canUpload.value) return;
    if (typeof data?.id !== 'string' || !data.id) throw new Error('未收到附件编号');
    emit('change', { id: data.id, originalName: file.name });
  } catch (cause) {
    if (controller !== current) return;
    const error = getRequestError(cause);
    if (error.code === 'SESSION_CHANGED' || error.code === 'SESSION_REVOKED') return;
    if (error.isIndeterminate || error.status === 408)
      ElMessage.warning(`未确认「${file.name}」的上传结果。原有文件仍保留，请重新选择文件上传。`);
    else ElMessage.error(`「${file.name}」未上传。${error.message}`);
  } finally {
    if (controller === current) cancelUpload();
  }
}

watch(
  [() => props.active, canUpload],
  ([active, allowed]) => {
    if (!active) drawingId.value = null;
    if (!active || !allowed) cancelUpload();
  },
  { flush: 'sync' },
);
onScopeDispose(cancelUpload);
</script>

<style scoped>
.step-sop {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-inline-start: auto;
}
.with-files {
  flex-basis: 100%;
}
.sop-label {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.sop-files {
  flex: 1 1 min(210px, 100%);
  width: auto;
}
</style>
