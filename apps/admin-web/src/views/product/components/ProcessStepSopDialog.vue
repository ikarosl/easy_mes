<template>
  <RouteDialog
    :model-value="active"
    title="上传工序技术文件"
    width="min(520px, calc(100% - 32px))"
    :close-on-press-escape="!uploading"
    :show-close="!uploading"
    :before-close="requestClose"
  >
    <p class="sop-target">{{ row.stepCode }} · {{ row.stepName }}</p>
    <p
      v-if="row.sopFileName"
      class="upload-hint"
    >
      上传后将替换当前技术文件「{{ row.sopFileName }}」。
    </p>
    <el-alert
      v-if="notice"
      class="upload-notice"
      :title="notice"
      type="warning"
      :closable="false"
      show-icon
    />
    <el-form>
      <el-form-item
        label="技术文件"
        :error="fileError"
        required
      >
        <el-upload
          ref="uploader"
          v-model:file-list="selectedFiles"
          class="sop-upload"
          drag
          action=""
          :auto-upload="false"
          :limit="1"
          :accept="UPLOAD_ACCEPT"
          :disabled="uploading || needsReview"
          :on-change="selectFile"
          :on-remove="clearFileError"
          :on-exceed="replaceSelection"
        >
          <el-icon class="upload-icon"><UploadFilled /></el-icon>
          <div>将文件拖到这里，或点击选择文件</div>
          <template #tip>
            <div class="upload-hint">
              支持图片、PDF、Office、DWG 和 DXF，单个文件不超过
              {{ TECHNICAL_FILE_MAX_SIZE_MIB }} MiB。
            </div>
          </template>
        </el-upload>
      </el-form-item>
    </el-form>
    <el-progress
      v-if="uploading"
      :percentage="progress"
    />
    <template #footer>
      <el-button
        v-if="uploading"
        @click="cancelUpload"
        >取消上传</el-button
      >
      <el-button
        v-else
        @click="requestClose"
        >{{ needsReview ? '关闭' : '取消' }}</el-button
      >
      <el-button
        type="primary"
        :loading="uploading"
        :disabled="uploading || needsReview"
        @click="submitUpload"
        >上传文件</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { UploadFilled } from '@element-plus/icons-vue';
import {
  ElMessage,
  genFileId,
  type UploadFile,
  type UploadInstance,
  type UploadRawFile,
} from 'element-plus';
import { onScopeDispose, ref, watch } from 'vue';
import type { ProcessStepDto } from '../../../api/generated/api.schemas';
// 标准工序上传接口暂时关闭，恢复接口并重新生成请求函数后再启用此导入。
// import { uploadProcessStepSop } from '../../../api/generated/process-steps';
import { ApiRequestError, getRequestError } from '../../../api/http';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useTabsStore } from '../../../stores/tabs';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { canShowCatalogError, type CatalogPageScope } from '../use-catalog-list';
import {
  TECHNICAL_FILE_MAX_SIZE_MIB,
  UPLOAD_ACCEPT,
  validateTechnicalFileUpload,
} from './file-validation';

const props = defineProps<{ row: ProcessStepDto; scope: CatalogPageScope; active: boolean }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const uploader = ref<UploadInstance>();
const selectedFiles = ref<UploadFile[]>([]);
const fileError = ref('');
const notice = ref('');
const needsReview = ref(false);
const uploading = ref(false);
const progress = ref(0);
let controller: AbortController | undefined;
let confirmingClose = false;

function clearFileError(): void {
  fileError.value = '';
}

function selectFile(file: UploadFile): void {
  clearFileError();
  const message = file.raw ? validateTechnicalFileUpload(file.raw) : '无法读取所选文件。';
  if (!message) return;
  selectedFiles.value = [];
  fileError.value = message;
}

function replaceSelection(files: File[]): void {
  if (uploading.value || needsReview.value || files.length !== 1) return;
  const file = files[0] as UploadRawFile;
  uploader.value?.clearFiles();
  file.uid = genFileId();
  uploader.value?.handleStart(file);
}

function cancelUpload(): void {
  controller?.abort();
}

async function requestClose(): Promise<void> {
  if (uploading.value || confirmingClose || !props.active) return;
  if (selectedFiles.value.length && !needsReview.value) {
    confirmingClose = true;
    try {
      await RouteMessageBox.confirm('已选择技术文件，确定关闭上传窗口吗？', '关闭上传', {
        type: 'warning',
        confirmButtonText: '关闭',
        cancelButtonText: '继续上传',
      });
    } catch {
      return;
    } finally {
      confirmingClose = false;
    }
  }
  if (props.active) emit('close');
}

async function submitUpload(): Promise<void> {
  // 定制装配图的归属尚未确定，暂时停用标准工序的文件提交，保留原上传流程。
  /*
  if (!props.active || uploading.value || needsReview.value || confirmingClose) return;
  const file = selectedFiles.value[0]?.raw;
  if (!file) {
    fileError.value = '请选择要上传的技术文件。';
    return;
  }
  const request = new AbortController();
  controller = request;
  uploading.value = true;
  progress.value = 0;
  notice.value = '';
  let sent = false;
  try {
    const { data } = await uploadProcessStepSop(
      props.row.id,
      { file, version: props.row.version },
      {
        signal: request.signal,
        timeout: 0,
        skipErrorHandling: true,
        onAuthenticatedSend: () => (sent = true),
        onUploadProgress: ({ loaded, total }) => {
          if (controller === request && total)
            progress.value = Math.min(100, Math.round((loaded / total) * 100));
        },
      },
    );
    if (controller !== request || !props.scope.isCurrent()) return;
    if (data?.id !== props.row.id || !data.defaultSopFileId || data.version <= props.row.version) {
      throw new ApiRequestError('技术文件上传结果待确认。', { isIndeterminate: true });
    }
    if (props.active) ElMessage.success('工序技术文件已上传。');
    emit('saved');
  } catch (cause) {
    if (controller !== request || !props.scope.isCurrent()) return;
    const error = getRequestError(cause);
    if (error.code === 'CONCURRENT_MODIFICATION') {
      notice.value = '工序资料已更新，请关闭窗口并刷新列表，核对当前技术文件后再上传。';
      needsReview.value = true;
    } else if (sent && (error.isIndeterminate || error.status === 408 || request.signal.aborted)) {
      notice.value = '上传结果待确认。请关闭窗口并刷新列表，核对该工序的技术文件。';
      needsReview.value = true;
      if (props.active) ElMessage.warning({ message: notice.value, grouping: true });
    } else if (request.signal.aborted) {
      notice.value = '上传已取消，可重新上传所选文件。';
    } else if (canShowCatalogError(error)) {
      fileError.value = error.message;
    }
  } finally {
    if (controller === request) {
      controller = undefined;
      uploading.value = false;
    }
  }
  */
}

const unregisterCloseGuard = useTabsStore().registerCloseGuard(props.scope.routeName, () => {
  if (uploading.value) return 'saving';
  return selectedFiles.value.length ? 'dirty' : 'clean';
});
function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}
watch(
  () => selectedFiles.value.length > 0 || uploading.value,
  (warn) => {
    if (warn) window.addEventListener('beforeunload', warnBeforeUnload);
    else window.removeEventListener('beforeunload', warnBeforeUnload);
  },
);
onScopeDispose(() => {
  controller?.abort();
  controller = undefined;
  unregisterCloseGuard();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<style scoped>
.sop-target {
  margin: 0 0 8px;
  font-weight: 600;
}
.sop-upload,
.sop-upload :deep(.el-upload) {
  width: 100%;
}
.upload-icon {
  font-size: 32px;
  color: var(--el-text-color-secondary);
}
.upload-notice {
  margin-bottom: 16px;
}
.upload-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
