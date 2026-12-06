<template>
  <el-form
    label-position="top"
    :disabled="disabled"
    @submit.prevent
  >
    <el-form-item
      v-if="!initial"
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
      :data="groups"
      row-key="key"
      max-height="50vh"
    >
      <el-table-column
        v-if="initial"
        label="基础物料"
        min-width="165"
      >
        <template #default="{ row }">
          <div>{{ row.basis.materialName }}</div>
          <div class="secondary">{{ row.basis.materialCode }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="initial"
        label="需求量"
        min-width="130"
        align="right"
      >
        <template #default="{ row }">
          {{ formatAmount(row.basis.requiredQuantity) }} {{ row.basis.unit }}
          <div class="secondary">单耗 {{ row.basis.quantityPerUnit }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="精确版本及数量"
        min-width="525"
      >
        <template #default="{ row }: { row: DemandGroup }">
          <div
            v-for="(entry, index) in row.entries"
            :key="entry.key"
            class="entry"
          >
            <el-form-item :error="entry.variantError">
              <TaskMaterialVariantPicker
                v-model="entry.variant"
                :task-id="taskId"
                :material-id="row.basis?.materialId"
                :label="`${row.basis?.materialCode ?? '物料'} 第 ${index + 1} 行精确版本`"
                :visible="visible"
                :disabled="disabled"
                @update:model-value="entry.variantError = ''"
              />
            </el-form-item>
            <el-form-item :error="entry.quantityError">
              <ProductionQuantityInput
                v-model="entry.quantity"
                class="quantity"
                :aria-label="`${row.basis?.materialCode ?? '物料'} 第 ${index + 1} 行需求量`"
                @update:model-value="clearQuantityError(row, entry)"
              />
            </el-form-item>
            <span class="entry-unit">{{ row.basis?.unit ?? entry.variant?.unit }}</span>
            <el-button
              v-if="row.entries.length > 1"
              type="danger"
              link
              :aria-label="`移除第 ${index + 1} 行`"
              @click="removeEntry(row, index)"
              >移除</el-button
            >
          </div>
          <div
            v-if="row.basis?.defaultVariantCode && !row.basis.defaultVariantSelectable"
            class="secondary"
          >
            工单默认版本 {{ row.basis.defaultVariantCode }} 当前不可选，请重选。
          </div>
          <el-button
            type="primary"
            link
            @click="addEntry(row)"
            >{{ initial ? '拆分版本' : '添加物料版本' }}</el-button
          >
          <p
            v-if="row.totalError"
            class="total-error"
            role="alert"
          >
            {{ row.totalError }}
          </p>
        </template>
      </el-table-column>
    </el-table>
  </el-form>
</template>

<script setup lang="ts">
import { workOrderMaxLength, workOrderQuantityMax } from '@mes/contracts/production';
import { computed, ref } from 'vue';
import type {
  TaskMaterialBasisLineDto,
  TaskMaterialEntryDto,
  TaskMaterialVariantOptionDto,
} from '../../../api/generated/api.schemas';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import TaskMaterialVariantPicker from './TaskMaterialVariantPicker.vue';

interface DemandEntry {
  key: number;
  variant: TaskMaterialVariantOptionDto | null;
  quantity: string;
  variantError?: string;
  quantityError?: string;
}
interface DemandGroup {
  key: string;
  basis?: TaskMaterialBasisLineDto;
  entries: DemandEntry[];
  totalError?: string;
}

const props = defineProps<{
  taskId: string;
  initial?: TaskMaterialBasisLineDto[];
  repeatVariant?: TaskMaterialVariantOptionDto;
  visible: boolean;
  disabled: boolean;
}>();
let nextKey = 0;
const reason = ref('');
const reasonError = ref('');
const groups = ref<DemandGroup[]>(
  props.initial
    ? props.initial.map((basis) => ({
        key: basis.materialId,
        basis,
        entries: [firstEntry(basis)],
      }))
    : [{ key: 'manual', entries: [firstEntry()] }],
);
const numberFormat = new Intl.NumberFormat('zh-CN');
const fingerprint = () =>
  JSON.stringify([
    reason.value,
    groups.value.map((group) =>
      group.entries.map((entry) => [entry.variant?.materialVariantId, entry.quantity]),
    ),
  ]);
const original = fingerprint();
const dirty = computed(() => fingerprint() !== original);
defineExpose({ dirty, prepare });

function firstEntry(basis?: TaskMaterialBasisLineDto): DemandEntry {
  const variant =
    basis?.defaultVariantId && basis.defaultVariantCode && basis.defaultVariantSelectable
      ? {
          materialId: basis.materialId,
          materialCode: basis.materialCode,
          materialName: basis.materialName,
          materialVariantId: basis.defaultVariantId,
          variantCode: basis.defaultVariantCode,
          selectable: true,
          unit: basis.unit,
        }
      : null;
  const key = nextKey++;
  if (!basis) {
    return {
      key,
      variant: props.repeatVariant ?? null,
      quantity: props.repeatVariant ? '' : '1',
    };
  }
  const required = BigInt(basis.requiredQuantity);
  return {
    key,
    variant,
    quantity: required <= BigInt(workOrderQuantityMax) ? basis.requiredQuantity : '',
  };
}

function formatAmount(quantity: string): string {
  return numberFormat.format(BigInt(quantity));
}

function totalOf(group: DemandGroup): bigint {
  return group.entries.reduce(
    (total, entry) => total + BigInt(parseProductionQuantity(entry.quantity) ?? 0),
    0n,
  );
}

function addEntry(group: DemandGroup): void {
  const remaining = group.basis ? BigInt(group.basis.requiredQuantity) - totalOf(group) : 1n;
  group.entries.push({
    key: nextKey++,
    variant: null,
    quantity: remaining > 0n && remaining <= BigInt(workOrderQuantityMax) ? String(remaining) : '',
  });
  group.totalError = '';
}

function removeEntry(group: DemandGroup, index: number): void {
  group.entries.splice(index, 1);
  group.totalError = '';
}

function clearQuantityError(group: DemandGroup, entry: DemandEntry): void {
  entry.quantityError = '';
  group.totalError = '';
}

function prepare(): { reason: string; lines: TaskMaterialEntryDto[] } | undefined {
  const reasonText = reason.value.trim();
  if (!props.initial && (!reasonText || [...reasonText].length > workOrderMaxLength.reason)) {
    reasonError.value = reasonText
      ? `追加原因最多可填写 ${workOrderMaxLength.reason} 个字符。`
      : '请填写追加原因。';
  }
  const used = new Set<string>();
  const lines: TaskMaterialEntryDto[] = [];
  let valid = !reasonError.value;
  for (const group of groups.value) {
    for (const entry of group.entries) {
      const materialVariantId = entry.variant?.materialVariantId;
      const quantity = parseProductionQuantity(entry.quantity);
      entry.variantError = !materialVariantId
        ? '请选择精确物料版本。'
        : used.has(materialVariantId)
          ? '同一精确版本只填一行。'
          : '';
      entry.quantityError = quantity === null ? invalidProductionQuantityMessage : '';
      if (!materialVariantId || quantity === null || entry.variantError) valid = false;
      if (materialVariantId) used.add(materialVariantId);
      if (materialVariantId && quantity !== null) lines.push({ materialVariantId, quantity });
    }
    group.totalError =
      group.basis && totalOf(group) !== BigInt(group.basis.requiredQuantity)
        ? `各版本合计须为 ${formatAmount(group.basis.requiredQuantity)} ${group.basis.unit}。`
        : '';
    if (group.totalError) valid = false;
  }
  return valid ? { reason: reasonText, lines } : undefined;
}
</script>

<style scoped>
.entry {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) 130px minmax(32px, auto) 38px;
  align-items: start;
  gap: 8px;
}
.entry + .entry {
  margin-top: 8px;
}
.entry :deep(.el-form-item) {
  margin: 0;
}
.entry :deep(.el-form-item__error) {
  position: static;
}
.quantity {
  width: 100%;
}
.entry-unit {
  line-height: 32px;
}
.secondary {
  color: var(--el-text-color-secondary);
}
.total-error {
  margin: 0;
  color: var(--el-color-danger);
}
</style>
