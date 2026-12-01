<template>
  <el-dialog
    :model-value="visible"
    title="标签打印设置"
    class="printer-settings-dialog"
    width="min(640px, calc(100% - 32px))"
    append-to-body
    align-center
    destroy-on-close
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="requestClose"
  >
    <p class="printer-hint">设置仅保存在本浏览器，用于本工位的标签打印。</p>
    <el-alert
      v-if="saveError || serviceError"
      :title="saveError || serviceError"
      type="error"
      show-icon
      :closable="false"
      class="settings-notice"
    />
    <el-form
      id="label-printer-form"
      :model="draft"
      label-width="96px"
      class="printer-form"
      @submit.prevent="save"
    >
      <el-form-item
        label="标签打印机"
        for="label-printer-select"
        required
      >
        <div class="printer-field">
          <el-select
            id="label-printer-select"
            v-model="draft.printerName"
            filterable
            :disabled="saving || busy || loading"
            :loading="loading"
            placeholder="选择本机已安装的打印机"
          >
            <el-option
              v-if="draft.printerName && !printers.includes(draft.printerName)"
              :value="draft.printerName"
              :label="unresolvedPrinterLabel"
              disabled
            />
            <el-option
              v-for="name in printers"
              :key="name"
              :value="name"
              :label="name"
            />
          </el-select>
          <el-button
            :loading="loading"
            :disabled="saving || busy"
            @click="loadPrinters"
          >
            重新检测
          </el-button>
        </div>
      </el-form-item>
      <el-form-item
        label="纸张宽度"
        required
      >
        <el-input-number
          v-model="draft.widthMm"
          :min="LABEL_PRINT_LIMITS.minDimensionMm"
          :max="LABEL_PRINT_LIMITS.maxDimensionMm"
          :precision="1"
          :step="1"
          :disabled="saving || busy"
          controls-position="right"
        />
        <span class="field-unit">mm</span>
      </el-form-item>
      <el-form-item
        label="纸张高度"
        required
      >
        <el-input-number
          v-model="draft.heightMm"
          :min="LABEL_PRINT_LIMITS.minDimensionMm"
          :max="LABEL_PRINT_LIMITS.maxDimensionMm"
          :precision="1"
          :step="1"
          :disabled="saving || busy"
          controls-position="right"
        />
        <span class="field-unit">mm</span>
      </el-form-item>
      <el-form-item
        label="每张打印"
        required
      >
        <el-input-number
          v-model="draft.copies"
          :min="LABEL_PRINT_LIMITS.minCopies"
          :max="LABEL_PRINT_LIMITS.maxCopies"
          :precision="0"
          :step="1"
          :disabled="saving || busy"
          controls-position="right"
        />
        <span class="field-unit">份</span>
      </el-form-item>
    </el-form>
    <p class="printer-hint">
      新增、移除或重命名打印机后，请刷新页面再检测。打印黑度在 Windows
      对应打印机的「打印首选项」中设置。
    </p>
    <template #footer>
      <el-button
        :disabled="saving"
        @click="requestClose"
      >
        取消
      </el-button>
      <el-button
        type="primary"
        form="label-printer-form"
        native-type="submit"
        :loading="saving"
        :disabled="!draft.printerName || loading || busy"
      >
        保存设置
      </el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="confirmingDiscard"
    title="关闭打印设置"
    width="min(420px, calc(100% - 32px))"
    append-to-body
    align-center
    :close-on-click-modal="false"
  >
    打印设置尚未保存，确认放弃并关闭？
    <template #footer>
      <el-button @click="confirmingDiscard = false">继续编辑</el-button>
      <el-button
        type="warning"
        @click="close"
      >
        放弃设置
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, watch } from 'vue';
import { useLabelPrinter } from './use-label-printer';
import { getLodopPrinters, LABEL_PRINT_LIMITS } from './index';

defineOptions({ name: 'LabelPrinterSettingsDialog' });

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ (event: 'update:visible', value: boolean): void }>();
const { settings, busy, saveSettings } = useLabelPrinter();
const draft = reactive({ ...settings.value });
const printers = ref<string[]>([]);
const detectionStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle');
const loading = computed(() => detectionStatus.value === 'loading');
const saving = ref(false);
const confirmingDiscard = ref(false);
const serviceError = ref('');
const saveError = ref('');

let baseline = JSON.stringify(draft);
let dialogVersion = 0;

const unresolvedPrinterLabel = computed(() => {
  if (loading.value) return draft.printerName + '（检测中）';
  if (detectionStatus.value === 'ready') return draft.printerName + '（未找到）';
  return draft.printerName + '（待确认）';
});

async function loadPrinters(): Promise<void> {
  if (!props.visible || loading.value) return;
  const version = dialogVersion;
  detectionStatus.value = 'loading';
  printers.value = [];
  serviceError.value = '';
  saveError.value = '';
  try {
    const result = await getLodopPrinters();
    if (version !== dialogVersion) return;
    printers.value = result.printers;
    detectionStatus.value = 'ready';
    if (!result.printers.length) {
      serviceError.value = '本机未找到已安装的打印机，请安装后刷新页面';
    }
  } catch (error) {
    if (version !== dialogVersion) return;
    detectionStatus.value = 'error';
    serviceError.value = error instanceof Error ? error.message : '本机打印服务连接失败';
  }
}

function close(): void {
  confirmingDiscard.value = false;
  emit('update:visible', false);
}

function requestClose(): void {
  if (!props.visible || saving.value) return;
  if (JSON.stringify(draft) !== baseline) {
    confirmingDiscard.value = true;
    return;
  }
  close();
}

async function save(): Promise<void> {
  if (!props.visible || saving.value || loading.value || busy.value || confirmingDiscard.value) {
    return;
  }
  const version = dialogVersion;
  const isCurrent = (): boolean => version === dialogVersion && props.visible;
  saving.value = true;
  saveError.value = '';
  try {
    const saved = await saveSettings({ ...draft }, isCurrent);
    if (!saved || !isCurrent()) return;
    ElMessage.success('本机标签打印设置已保存');
    close();
  } catch (error) {
    if (isCurrent()) {
      saveError.value = error instanceof Error ? error.message : '标签打印设置保存失败';
    }
  } finally {
    saving.value = false;
  }
}

watch(
  () => props.visible,
  (visible) => {
    dialogVersion += 1;
    confirmingDiscard.value = false;
    detectionStatus.value = 'idle';
    if (!visible) return;
    Object.assign(draft, settings.value);
    baseline = JSON.stringify(draft);
    void loadPrinters();
  },
  { immediate: true, flush: 'sync' },
);

onScopeDispose(() => {
  dialogVersion += 1;
});
</script>

<style scoped>
:global(.printer-settings-dialog.el-dialog) {
  display: flex;
  flex-direction: column;
  max-height: 90vh;
  max-height: 90dvh;
  overflow: hidden;
}

:global(.printer-settings-dialog > .el-dialog__header),
:global(.printer-settings-dialog > .el-dialog__footer) {
  flex-shrink: 0;
}

:global(.printer-settings-dialog > .el-dialog__body) {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.printer-hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.settings-notice {
  margin-top: 12px;
}

.printer-form {
  margin-top: 16px;
}

.printer-field {
  display: flex;
  width: 100%;
  gap: 8px;
}

.printer-field .el-select {
  flex: 1;
  min-width: 0;
}

.field-unit {
  margin-left: 8px;
}
</style>
