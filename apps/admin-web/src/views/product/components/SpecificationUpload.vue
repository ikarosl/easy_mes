<template>
  <div class="specification-upload">
    <SpecificationFileList
      :files="modelValue"
      :active="active"
      :can-download="canDownload"
      :removable="canAttach"
      :disabled="disabled || uploading"
      @remove="remove"
    />
    <div
      v-if="canUpload"
      class="upload-toolbar"
    >
      <el-upload
        ref="uploader"
        class="drop-zone"
        drag
        multiple
        action=""
        :accept="UPLOAD_ACCEPT"
        :show-file-list="false"
        :auto-upload="false"
        :limit="remaining"
        :disabled="disabled || uploading || remaining === 0"
        :on-change="selectFile"
        :on-exceed="exceed"
      >
        <div class="upload-content">
          <el-icon><UploadFilled /></el-icon>
          <span>{{ uploadLabel }}</span>
        </div>
      </el-upload>
      <el-button
        v-if="uploading"
        link
        @click="cancel"
        >取消上传</el-button
      >
    </div>
    <el-progress
      v-if="uploading"
      :percentage="progress"
    />
    <div
      v-if="canUpload"
      class="upload-hint"
      role="status"
    >
      已选 {{ modelValue.length }} / {{ SPECIFICATION_FILE_MAX_COUNT }} 个。支持
      PDF、Office、图片、DWG、DXF，单文件不超过 {{ TECHNICAL_FILE_MAX_SIZE_MIB }} MiB。5 MiB 以内的
      DWG 和文本 DXF 可试用预览。保存资料后关联生效。
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onDeactivated, onScopeDispose, ref, watch } from 'vue';
import { UploadFilled } from '@element-plus/icons-vue';
import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { ElMessage, type UploadFile, type UploadInstance, type UploadRawFile } from 'element-plus';
import { uploadTechnicalFile } from '../../../api/generated/attachments';
import { getRequestError } from '../../../api/http';
import type { TechnicalFile } from '../../../composables/use-technical-file-actions';
import {
  TECHNICAL_FILE_MAX_SIZE_MIB,
  UPLOAD_ACCEPT,
  validateTechnicalFileUpload,
} from './file-validation';
import SpecificationFileList from './SpecificationFileList.vue';

const props = defineProps<{
  modelValue: TechnicalFile[];
  active: boolean;
  canAttach: boolean;
  canUpload: boolean;
  canDownload: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  (event: 'update:modelValue', files: TechnicalFile[]): void;
  (event: 'uploading', value: boolean): void;
}>();
const uploader = ref<UploadInstance>();
const uploading = ref(false);
const progress = ref(0);
const currentName = ref('');
const remaining = computed(() =>
  Math.max(0, SPECIFICATION_FILE_MAX_COUNT - props.modelValue.length),
);
const uploadLabel = computed(() => {
  if (uploading.value) return `正在上传：${currentName.value}`;
  if (remaining.value === 0) return '已达到文件数量上限';
  return '拖拽文件到此处，或点击选择（可多选）';
});
let controller: AbortController | undefined;
let queue: UploadRawFile[] = [];
const stop = (): void => {
  controller?.abort();
  controller = undefined;
  queue = [];
  currentName.value = '';
  uploading.value = false;
  emit('uploading', false);
  uploader.value?.clearFiles();
};
const cancel = (): void => {
  stop();
  ElMessage.info('已取消上传。已上传的文件仍保留在当前表单。');
};
const exceed = (): void => {
  ElMessage.warning(
    `最多关联 ${SPECIFICATION_FILE_MAX_COUNT} 个文件，本次还可选择 ${remaining.value} 个。`,
  );
};
const remove = (id: string): void => {
  if (!props.active || !props.canAttach || props.disabled || uploading.value) return;
  emit(
    'update:modelValue',
    props.modelValue.filter((file) => file.id !== id),
  );
};
const selectFile = (file: UploadFile): void => {
  if (!file.raw || !props.active || !props.canUpload || props.disabled) return;
  const message = validateTechnicalFileUpload(file.raw);
  if (message) {
    ElMessage.warning({ message: `${file.name}：${message}`, grouping: true });
    uploader.value?.handleRemove(file);
    return;
  }
  if (
    props.modelValue.length + queue.length + (currentName.value ? 1 : 0) >=
    SPECIFICATION_FILE_MAX_COUNT
  ) {
    exceed();
    uploader.value?.handleRemove(file);
    return;
  }
  queue.push(file.raw);
  if (!uploading.value) void uploadQueue();
};
const uploadQueue = async (): Promise<void> => {
  const current = new AbortController();
  controller = current;
  uploading.value = true;
  emit('uploading', true);
  const uploaded = [...props.modelValue];
  try {
    while (queue.length && controller === current && props.active && props.canUpload) {
      const file = queue.shift()!;
      currentName.value = file.name;
      progress.value = 0;
      try {
        const { data } = await uploadTechnicalFile(
          { file, fileType: 'specification' },
          {
            signal: current.signal,
            timeout: 0,
            skipErrorHandling: true,
            onUploadProgress: ({ loaded, total }) => {
              if (controller === current && total) {
                progress.value = Math.min(100, Math.round((loaded / total) * 100));
              }
            },
          },
        );
        if (controller !== current || !props.active || !props.canUpload) return;
        if (typeof data?.id !== 'string' || !data.id)
          throw new Error('Invalid uploaded attachment');
        uploaded.push({ id: data.id, originalName: file.name });
        emit('update:modelValue', [...uploaded]);
      } catch (cause) {
        if (controller !== current) return;
        const error = getRequestError(cause);
        if (error.code === 'SESSION_CHANGED') return;
        if (error.isIndeterminate || error.status === 408) {
          ElMessage.warning({
            message: `未确认「${file.name}」的上传结果。已显示的文件仍保留，可重新选择该文件上传。`,
            grouping: true,
          });
        } else {
          ElMessage.error({ message: `「${file.name}」未上传。${error.message}`, grouping: true });
        }
      }
    }
  } finally {
    if (controller === current) stop();
  }
};
watch(
  [() => props.active, () => props.canUpload],
  ([active, canUpload]) => {
    if (!active || !canUpload) stop();
  },
  { flush: 'sync' },
);
onDeactivated(stop);
onScopeDispose(stop);
</script>

<style scoped>
.specification-upload {
  width: 100%;
  min-width: 0;
}
.upload-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}
.drop-zone {
  flex: 1;
  min-width: 0;
}
.drop-zone :deep(.el-upload),
.drop-zone :deep(.el-upload-dragger) {
  width: 100%;
}
.drop-zone :deep(.el-upload-dragger) {
  padding: 10px 14px;
}
.upload-content {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 24px;
  line-height: 24px;
  text-align: left;
  overflow-wrap: anywhere;
}
.upload-content .el-icon {
  flex-shrink: 0;
  font-size: 20px;
  color: var(--el-color-primary);
}
.upload-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 22px;
  margin-top: 4px;
}
</style>
