<template>
  <el-form
    class="allocation-filter-editor"
    aria-label="物料筛选"
    label-position="top"
    size="small"
    :disabled="disabled"
    @keydown.esc="cancelOnEscape"
    @submit.prevent="apply"
  >
    <div class="filter-fields">
      <el-form-item label="完整物料编码">
        <el-input
          :id="fieldId('variantCode')"
          v-model="draft.variantCode"
          placeholder="精确匹配"
          :maxlength="122"
          :count-graphemes="codePointLength"
          clearable
        />
      </el-form-item>
      <el-form-item label="库存批号">
        <el-input
          :id="fieldId('batchCode')"
          v-model="draft.batchCode"
          placeholder="精确匹配"
          :maxlength="100"
          :count-graphemes="codePointLength"
          clearable
        />
      </el-form-item>
      <el-form-item
        label="需求编号（所选任务）"
        :error="demandError"
      >
        <el-input
          :id="fieldId('demandId')"
          v-model="draft.demandId"
          placeholder="例如 1 或 #1"
          :aria-invalid="demandError ? 'true' : undefined"
          :aria-describedby="demandError ? fieldId('demand-error') : undefined"
          clearable
          @input="demandError = ''"
        />
        <template #error="{ error }">
          <div
            :id="fieldId('demand-error')"
            class="el-form-item__error field-error"
            role="alert"
          >
            {{ error }}
          </div>
        </template>
      </el-form-item>
    </div>
    <div class="filter-actions">
      <el-button @click="emit('apply', { variantCode: '', batchCode: '', demandId: '' })"
        >清空物料筛选</el-button
      >
      <el-button @click="emit('cancel')">取消</el-button>
      <el-button
        native-type="submit"
        type="primary"
        >应用筛选</el-button
      >
    </div>
  </el-form>
</template>

<script setup lang="ts">
import { nextTick, onMounted, reactive, ref, useId, watch } from 'vue';
import { normalizeAllocationDemandId, type AllocationMaterialFilters } from './allocation-filters';

const props = defineProps<{
  filters: AllocationMaterialFilters;
  focusKey?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ apply: [filters: AllocationMaterialFilters]; cancel: [] }>();

const draft = reactive({ ...props.filters });
const demandError = ref('');
const id = useId();

function fieldId(key: string): string {
  return `${id}-${key}`;
}

async function focusField(key = props.focusKey ?? 'variantCode'): Promise<void> {
  await nextTick();
  if (!props.disabled) document.getElementById(fieldId(key))?.focus();
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function cancelOnEscape(event: KeyboardEvent): void {
  if (event.isComposing || props.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  emit('cancel');
}

function apply(): void {
  if (props.disabled) return;
  const demandId = normalizeAllocationDemandId(draft.demandId);
  if (draft.demandId.trim() && !demandId) {
    demandError.value = '请填写 1 至 18446744073709551615，可加 # 前缀。';
    void focusField('demandId');
    return;
  }
  emit('apply', {
    variantCode: draft.variantCode.trim(),
    batchCode: draft.batchCode.trim(),
    demandId: demandId ?? '',
  });
}

onMounted(focusField);
watch(
  () => props.focusKey,
  () => focusField(),
  { flush: 'post' },
);
</script>

<style scoped>
.allocation-filter-editor {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-block-size: 0;
  max-block-size: min(320px, 45dvh);
  margin-block-end: 8px;
  padding: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
}

.filter-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 175px), 1fr));
  align-items: start;
  gap: 6px 10px;
  min-block-size: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.filter-fields > .el-form-item {
  min-inline-size: 0;
  margin: 0;
}

.filter-fields :deep(.el-form-item__label) {
  height: auto;
  margin-bottom: 2px;
  line-height: 1.4;
  white-space: normal;
}

.field-error {
  position: static;
  line-height: 1.4;
}

.filter-actions {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.filter-actions > .el-button {
  margin: 0;
}
</style>
