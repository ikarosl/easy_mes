<template>
  <el-form
    label-position="top"
    :disabled="disabled"
    @submit.prevent
  >
    <el-form-item
      label="追加原因"
      required
      :error="reasonError"
    >
      <el-input
        v-model="reason"
        type="textarea"
        :rows="2"
        :maxlength="workOrderMaxLength.reason"
        show-word-limit
        @input="reasonError = ''"
      />
    </el-form-item>
    <el-table
      :data="entries"
      row-key="key"
      max-height="50vh"
    >
      <el-table-column
        label="物料"
        min-width="240"
      >
        <template #default="{ row, $index }">
          <el-form-item :error="row.materialError">
            <TaskMaterialPicker
              v-model="row.material"
              :task-id="taskId"
              :label="`第 ${$index + 1} 行物料`"
              :visible="visible"
              :disabled="disabled"
              @update:model-value="clearMaterialErrors"
            />
          </el-form-item>
        </template>
      </el-table-column>
      <el-table-column
        label="需求量"
        min-width="150"
      >
        <template #default="{ row, $index }">
          <el-form-item :error="row.quantityError">
            <ProductionQuantityInput
              v-model="row.quantity"
              :aria-label="`第 ${$index + 1} 行需求量`"
              @update:model-value="row.quantityError = ''"
            />
          </el-form-item>
        </template>
      </el-table-column>
      <el-table-column
        label="单位"
        width="90"
      >
        <template #default="{ row }">{{ row.material?.unit ?? '—' }}</template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="78"
      >
        <template #default="{ $index }">
          <el-button
            type="danger"
            link
            :disabled="entries.length === 1"
            :aria-label="`移除第 ${$index + 1} 行`"
            @click="removeEntry($index)"
            >移除</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <el-button
      class="add-material"
      type="primary"
      link
      @click="entries.push(newEntry())"
      >添加物料</el-button
    >
  </el-form>
</template>

<script setup lang="ts">
import { workOrderMaxLength } from '@mes/contracts/production';
import { computed, ref } from 'vue';
import type {
  TaskMaterialEntryDto,
  TaskMaterialOptionDto,
} from '../../../api/generated/api.schemas';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import TaskMaterialPicker from './TaskMaterialPicker.vue';

interface DemandEntry {
  key: number;
  material: TaskMaterialOptionDto | null;
  quantity: string;
  materialError?: string;
  quantityError?: string;
}

const props = defineProps<{
  taskId: string;
  repeatMaterial?: TaskMaterialOptionDto;
  visible: boolean;
  disabled: boolean;
}>();
let nextKey = 0;
const reason = ref('');
const reasonError = ref('');
const entries = ref<DemandEntry[]>([newEntry(props.repeatMaterial)]);
const fingerprint = () =>
  JSON.stringify([
    reason.value,
    entries.value.map((entry) => [entry.material?.materialId, entry.quantity]),
  ]);
const original = fingerprint();
const dirty = computed(() => fingerprint() !== original);
defineExpose({ dirty, prepare });

function newEntry(material?: TaskMaterialOptionDto): DemandEntry {
  return { key: nextKey++, material: material ?? null, quantity: material ? '' : '1' };
}

function clearMaterialErrors(): void {
  for (const entry of entries.value) entry.materialError = '';
}

function removeEntry(index: number): void {
  entries.value.splice(index, 1);
  clearMaterialErrors();
}

function prepare(): { reason: string; lines: TaskMaterialEntryDto[] } | undefined {
  const reasonText = reason.value.trim();
  if (!reasonText || [...reasonText].length > workOrderMaxLength.reason) {
    reasonError.value = reasonText
      ? `追加原因最多可填写 ${workOrderMaxLength.reason} 个字符。`
      : '请填写追加原因。';
  }
  const used = new Set<string>();
  const lines: TaskMaterialEntryDto[] = [];
  for (const entry of entries.value) {
    const materialId = entry.material?.materialId;
    const quantity = parseProductionQuantity(entry.quantity);
    entry.materialError = !materialId
      ? '请选择物料。'
      : used.has(materialId)
        ? '同一物料只填一行。'
        : '';
    entry.quantityError = quantity === null ? invalidProductionQuantityMessage : '';
    if (materialId) used.add(materialId);
    if (materialId && !entry.materialError && quantity !== null)
      lines.push({ materialId, quantity });
  }
  return !reasonError.value && lines.length === entries.value.length
    ? { reason: reasonText, lines }
    : undefined;
}
</script>

<style scoped>
:deep(.el-table .el-form-item) {
  margin: 0;
}
:deep(.el-table .el-form-item__error) {
  position: static;
}
.add-material {
  margin-top: 8px;
}
</style>
