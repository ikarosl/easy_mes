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
        v-bind="textLimit(workOrderMaxLength.reason)"
        show-word-limit
        @input="reasonError = ''"
      />
    </el-form-item>
    <InlineHint class="quantity-hint">
      需求量 = 单耗 × 计划数量。直接填写需求量会清空该行的计划数量。
    </InlineHint>
    <div class="material-actions">
      <el-button @click="entries.push(newEntry())">添加物料</el-button>
      <el-button
        type="primary"
        plain
        @click="importBom"
        >从 BOM 导入</el-button
      >
      <el-button
        class="clear-empty"
        type="danger"
        link
        :disabled="!emptyEntries.length"
        @click="clearEmptyEntries"
        >清除未填写行</el-button
      >
    </div>
    <el-table
      :data="rows"
      row-key="key"
      empty-text="请添加物料或从 BOM 导入"
      max-height="50vh"
    >
      <el-table-column
        label="物料"
        min-width="240"
      >
        <template #default="{ row, $index }">
          <el-form-item :error="row.materialError">
            <TaskMaterialPicker
              :model-value="row.entry.material"
              :task-id="basis.taskId"
              :label="`第 ${$index + 1} 行物料`"
              :visible="visible"
              :disabled="disabled"
              @update:model-value="selectMaterial(row.entry, $event)"
            />
          </el-form-item>
        </template>
      </el-table-column>
      <el-table-column
        label="单位"
        width="74"
      >
        <template #default="{ row }">{{ row.entry.material?.unit ?? '—' }}</template>
      </el-table-column>
      <el-table-column
        label="单耗"
        width="105"
        align="right"
      >
        <template #default="{ row }">{{ row.bom?.quantityPerUnit ?? '—' }}</template>
      </el-table-column>
      <el-table-column
        label="计划数量"
        width="200"
        align="center"
      >
        <template #default="{ row, $index }">
          <el-form-item
            v-if="row.bom"
            :error="row.planError"
          >
            <ProductionQuantityInput
              :model-value="row.entry.plan"
              :aria-label="`第 ${$index + 1} 行计划数量`"
              @update:model-value="setPlan(row.entry, $event)"
            />
          </el-form-item>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        label="需求量"
        width="200"
        align="center"
      >
        <template #default="{ row, $index }">
          <el-form-item :error="row.quantityError">
            <ProductionQuantityInput
              :model-value="row.quantity"
              :aria-label="`第 ${$index + 1} 行需求量`"
              @update:model-value="setQuantity(row.entry, $event)"
            />
          </el-form-item>
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="78"
      >
        <template #default="{ $index }">
          <el-button
            type="danger"
            link
            :aria-label="`移除第 ${$index + 1} 行`"
            @click="entries.splice($index, 1)"
            >移除</el-button
          >
        </template>
      </el-table-column>
    </el-table>
  </el-form>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import { workOrderMaxLength, workOrderQuantityMax } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref } from 'vue';
import type {
  TaskMaterialEntryDto,
  TaskMaterialOptionDto,
  TaskMaterialPreviewDto,
} from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import { RouteMessageBox } from '../../../utils/route-message-box';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import TaskMaterialPicker from './TaskMaterialPicker.vue';

interface DemandEntry {
  key: number;
  material: TaskMaterialOptionDto | null;
  plan: string;
  quantity: string;
}

const props = defineProps<{
  basis: TaskMaterialPreviewDto;
  repeatMaterial?: TaskMaterialOptionDto;
  visible: boolean;
  disabled: boolean;
}>();
let nextKey = 0;
const reason = ref('');
const reasonError = ref('');
const showMissing = ref(false);
const entries = ref<DemandEntry[]>([newEntry(props.repeatMaterial)]);
const hasEntries = computed(() => entries.value.length > 0);
const bomById = computed(() => new Map(props.basis.lines.map((line) => [line.materialId, line])));
const fingerprint = () =>
  JSON.stringify([
    reason.value,
    entries.value.map((entry) => [entry.material?.materialId, entry.plan, entry.quantity]),
  ]);
const original = fingerprint();
const dirty = computed(() => fingerprint() !== original);
defineExpose({ dirty, hasEntries, prepare });

function newEntry(material?: TaskMaterialOptionDto): DemandEntry {
  return { key: nextKey++, material: material ?? null, plan: '', quantity: '' };
}

function selectMaterial(entry: DemandEntry, material: TaskMaterialOptionDto | null): void {
  if (entry.material?.materialId === material?.materialId) return;
  if (!entry.material && material && !entry.quantity) entry.quantity = '1';
  entry.material = material;
  entry.plan = '';
}

function setPlan(entry: DemandEntry, input: string): void {
  entry.plan = input;
  entry.quantity = '';
}

function setQuantity(entry: DemandEntry, input: string): void {
  entry.quantity = input;
  entry.plan = '';
}

const rows = computed(() => {
  const used = new Set<string>();
  return entries.value.map((entry) => {
    const id = entry.material?.materialId;
    const bom = id ? bomById.value.get(id) : undefined;
    let materialError = '';
    if (!id && showMissing.value) materialError = '请选择物料。';
    else if (id && used.has(id)) materialError = '同一物料只填一行。';
    else if (bom && !bom.selectable) materialError = '物料或直属分类已停用，请改选或移除。';
    if (id) used.add(id);

    let quantity = entry.quantity;
    let planError = '';
    let quantityError = '';
    if (entry.plan) {
      const plan = parseProductionQuantity(entry.plan);
      if (!bom) materialError = '物料已不在清单中，请直接填写需求量。';
      else if (plan === null) planError = invalidProductionQuantityMessage;
      else {
        const amount = BigInt(plan) * BigInt(bom.quantityPerUnit);
        quantity = String(amount);
        if (amount > BigInt(workOrderQuantityMax)) quantityError = '需求量不能超过 99,999,999。';
      }
    } else if (!quantity && showMissing.value) quantityError = '请填写需求量。';
    else if (quantity && parseProductionQuantity(quantity) === null)
      quantityError = invalidProductionQuantityMessage;
    return { key: entry.key, entry, bom, quantity, materialError, planError, quantityError };
  });
});

const emptyEntries = computed(() =>
  entries.value.filter((entry) => !entry.plan.trim() && !entry.quantity.trim()),
);

function importBom(): void {
  const { lines } = props.basis;
  if (!lines.length) {
    ElMessage.info('当前产品没有物料清单，请手动添加物料。');
    return;
  }
  const selected = new Set(entries.value.map((entry) => entry.material?.materialId));
  const additions = lines.filter((line) => !selected.has(line.materialId));
  if (!additions.length) {
    ElMessage.info('物料清单中的物料都已添加。');
    return;
  }
  const blanks = emptyEntries.value.filter((entry) => !entry.material);
  for (const material of additions) {
    const blank = blanks.shift();
    if (blank) blank.material = material;
    else entries.value.push(newEntry(material));
  }
}

async function clearEmptyEntries(): Promise<void> {
  const empty = new Set(emptyEntries.value);
  if (!empty.size) return;
  try {
    await RouteMessageBox.confirm(
      `将移除 ${empty.size} 行未填写需求量的物料，确定移除吗？`,
      '清除未填写行',
      { type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  entries.value = entries.value.filter((entry) => !empty.has(entry));
}

function prepare(): { reason: string; lines: TaskMaterialEntryDto[] } | undefined {
  showMissing.value = true;
  const reasonText = reason.value.trim();
  if (!reasonText || [...reasonText].length > workOrderMaxLength.reason) {
    reasonError.value = reasonText
      ? `追加原因最多可填写 ${workOrderMaxLength.reason} 个字符。`
      : '请填写追加原因。';
  }
  const lines: TaskMaterialEntryDto[] = [];
  for (const row of rows.value) {
    const materialId = row.entry.material?.materialId;
    const quantity = parseProductionQuantity(row.quantity);
    if (!materialId || row.materialError || row.planError || row.quantityError || quantity === null)
      return;
    lines.push({ materialId, quantity });
  }
  if (!reasonError.value && lines.length) return { reason: reasonText, lines };
}
</script>

<style scoped>
:deep(.el-table .el-form-item) {
  margin: 0;
}
:deep(.el-table .el-form-item__error) {
  position: static;
}
.quantity-hint,
.material-actions {
  margin-bottom: 12px;
}
.material-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.material-actions .el-button {
  margin-left: 0;
}
.material-actions .clear-empty {
  margin-left: auto;
}
:deep(.el-table .el-form-item__content) {
  justify-content: center;
}
</style>
