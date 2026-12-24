<template>
  <CompactFilterPanel
    label="物料筛选"
    clear-label="清空物料筛选"
    cancel-label="取消"
    :disabled="disabled"
    layout="dialog"
    @apply="apply"
    @cancel="emit('cancel')"
    @clear="
      emit('apply', {
        materialId: undefined,
        itemKeyword: '',
        batchId: undefined,
        batchCode: '',
        demandId: '',
      })
    "
  >
    <el-form-item :label="draft.materialId ? '物料编码' : '物料'">
      <el-input
        :id="fieldId('itemKeyword')"
        v-model="draft.itemKeyword"
        v-bind="textLimit(inventoryMaxLength.keyword)"
        placeholder="编码或名称"
        clearable
        @input="draft.materialId = undefined"
        @clear="apply"
      />
    </el-form-item>
    <el-form-item label="库存批号">
      <el-input
        :id="fieldId('batchCode')"
        v-model="draft.batchCode"
        v-bind="textLimit(inventoryMaxLength.keyword)"
        placeholder="可输入部分批号"
        clearable
        @input="draft.batchId = undefined"
        @clear="apply"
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
        @input="checkDemandLength"
        @clear="apply"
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
  </CompactFilterPanel>
</template>

<script setup lang="ts">
import { inventoryMaxLength } from '@mes/contracts/inventory';
import { nextTick, onMounted, reactive, ref, useId, watch } from 'vue';
import CompactFilterPanel from '../../components/CompactFilterPanel.vue';
import { textLimit } from '../../text-limit';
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

async function focusField(key = props.focusKey ?? 'itemKeyword'): Promise<void> {
  await nextTick();
  if (!props.disabled) document.getElementById(fieldId(key))?.focus();
}

function checkDemandLength(value: string): void {
  demandError.value = value.trim().replace(/^#/, '').length > 20 ? '需求编号最多 20 位。' : '';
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
    materialId: draft.itemKeyword ? draft.materialId : undefined,
    itemKeyword: draft.itemKeyword.trim(),
    batchId: draft.batchCode ? draft.batchId : undefined,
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
.field-error {
  position: static;
  line-height: 1.4;
}
</style>
