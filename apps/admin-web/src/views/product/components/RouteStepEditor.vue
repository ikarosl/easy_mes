<template>
  <div class="route-step-editor">
    <div class="step-toolbar">
      <el-button
        :icon="Refresh"
        :loading="loading"
        :disabled="disabled"
        @click="loadOptions"
      >
        刷新工序
      </el-button>
      <el-button
        type="primary"
        :icon="Plus"
        :disabled="disabled || rows.length >= maxRouteSteps"
        @click="addStep"
        >添加路线步骤</el-button
      >
    </div>
    <el-alert
      v-if="failed"
      type="warning"
      title="工序选项未加载，请刷新工序后重试。"
      :closable="false"
      show-icon
    />
    <el-table
      :data="rows"
      class="step-table"
      row-key="key"
      empty-text="尚未添加工序"
    >
      <el-table-column
        label="排序"
        width="140"
      >
        <template #default="{ $index }">
          <el-input-number
            :model-value="$index + 1"
            :min="1"
            :max="rows.length"
            :precision="0"
            :aria-label="`第 ${$index + 1} 道工序的顺序`"
            :disabled="disabled"
            @change="(position: number | null | undefined) => moveToPosition($index, position)"
          />
        </template>
      </el-table-column>
      <el-table-column
        label="工序"
        min-width="250"
      >
        <template #default="{ row, $index }">
          <ProcessStepPicker
            :row="row"
            :order="$index + 1"
            :steps="options"
            :loading="loading"
            :failed="failed"
            :disabled="disabled"
            @select="(step) => setStep(row, step)"
            @refresh="loadOptions"
          />
        </template>
      </el-table-column>
      <el-table-column
        v-if="showProcessSop"
        label="技术文件"
        min-width="180"
      >
        <template #default="{ row }">
          {{ row.sopFileName || '—' }}
          <small
            v-if="row.sopFileVersionNo"
            class="file-version"
            >{{ row.sopFileVersionNo }}</small
          >
        </template>
      </el-table-column>
      <el-table-column
        label="备注"
        min-width="160"
      >
        <template #default="{ row, $index }">
          <el-input
            v-model="row.remark"
            v-bind="textLimit(routeTextLengths.remark)"
            :aria-label="`第 ${$index + 1} 道工序的备注`"
            :disabled="disabled"
            placeholder="可填写路线内备注"
            @input="$emit('change')"
          />
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="150"
        fixed="right"
      >
        <template #default="{ $index }">
          <div class="step-actions">
            <el-button
              link
              type="primary"
              :disabled="disabled || $index === 0"
              @click="moveStep($index, $index - 1)"
            >
              上移
            </el-button>
            <el-button
              link
              type="primary"
              :disabled="disabled || $index + 1 === rows.length"
              @click="moveStep($index, $index + 1)"
            >
              下移
            </el-button>
            <el-button
              link
              type="danger"
              :disabled="disabled"
              @click="removeStep($index)"
              >删除</el-button
            >
          </div>
        </template>
      </el-table-column>
    </el-table>
    <p
      v-if="error"
      class="step-error"
      role="alert"
    >
      {{ error }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import { Plus, Refresh } from '@element-plus/icons-vue';
import { ref, shallowRef, watch } from 'vue';
import type { ProcessStepOptionDto } from '../../../api/generated/api.schemas';
import { listProcessStepOptions } from '../../../api/generated/process-steps';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import {
  maxRouteSteps,
  routeTextLengths,
  showProcessSop,
  type RouteStepFields,
} from '../process-route-fields';
import ProcessStepPicker from './ProcessStepPicker.vue';

const props = defineProps<{ active: boolean; disabled: boolean; error?: string }>();
const emit = defineEmits<{ change: [] }>();
const rows = defineModel<RouteStepFields[]>({ required: true });
const options = shallowRef<ProcessStepOptionDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
let loaded = false;
let nextKey = 0;

async function loadOptions(): Promise<void> {
  if (!props.active || !reads.isActive() || loading.value) return;
  const { isCurrent, signal } = reads.begin(() => props.active);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listProcessStepOptions({ signal, skipErrorHandling: true });
    if (!isCurrent()) return;
    if (!Array.isArray(data)) throw new Error('Invalid process step options');
    options.value = data;
    loaded = true;
  } catch {
    if (isCurrent()) failed.value = true;
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

watch(
  () => props.active,
  (active) => {
    if (!active) reads.invalidate();
    else if (!loaded) void loadOptions();
  },
  { immediate: true },
);

function addStep(): void {
  if (props.disabled || rows.value.length >= maxRouteSteps) return;
  rows.value.push({
    key: `new-${nextKey++}`,
    processStepId: null,
    stepCode: '',
    stepName: '',
    sopFileId: null,
    sopFileName: null,
    sopFileVersionNo: null,
    status: 1,
    remark: '',
  });
  emit('change');
}

function moveToPosition(index: number, position: number | null | undefined): void {
  if (typeof position === 'number' && Number.isInteger(position)) moveStep(index, position - 1);
}

function moveStep(from: number, to: number): void {
  if (props.disabled || from === to || to < 0 || to >= rows.value.length) return;
  const [step] = rows.value.splice(from, 1);
  if (step) rows.value.splice(to, 0, step);
  emit('change');
}

function removeStep(index: number): void {
  if (props.disabled) return;
  rows.value.splice(index, 1);
  emit('change');
}

function setStep(row: RouteStepFields, step: ProcessStepOptionDto | null): void {
  if (props.disabled) return;
  row.processStepId = step?.id ?? null;
  row.stepCode = step?.stepCode ?? '';
  row.stepName = step?.stepName ?? '';
  row.sopFileId = null;
  row.sopFileName = step?.sopFileName ?? null;
  row.sopFileVersionNo = step?.sopFileVersionNo ?? null;
  emit('change');
}
</script>

<style scoped>
.route-step-editor,
.step-table {
  width: 100%;
  min-width: 0;
}
.step-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.step-table :deep(.el-table__header th) {
  height: 48px;
  background: #f9fafb;
  color: #1f2937;
  font-weight: 600;
}
.step-table :deep(.el-input-number) {
  width: 100%;
}
.step-actions {
  display: flex;
  gap: 8px;
}
.step-actions .el-button {
  margin: 0;
}
.file-version {
  display: block;
  color: var(--el-text-color-secondary);
}
.step-error {
  margin: 4px 0 0;
  color: var(--el-color-danger);
  font-size: 12px;
}
</style>
