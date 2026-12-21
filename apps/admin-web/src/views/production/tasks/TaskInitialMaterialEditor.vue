<template>
  <InlineHint
    tone="warning"
    class="initial-hint"
  >
    订单数量 <strong>{{ formatQuantity(basis.plannedQuantity, unit) }}</strong
    >。计划数量可逐行修改，需求量 = 单耗 × 计划数量。确认后只能人工追加或关闭剩余需求。
  </InlineHint>
  <el-table
    :data="rows"
    row-key="materialId"
    max-height="50vh"
  >
    <el-table-column
      prop="materialCode"
      label="物料编码"
      min-width="155"
    />
    <el-table-column
      label="物料名称"
      min-width="150"
    >
      <template #default="{ row }">
        {{ row.materialName }}
        <div
          v-if="!row.selectable"
          class="line-error"
        >
          物料或直属分类已停用
        </div>
      </template>
    </el-table-column>
    <el-table-column
      prop="unit"
      label="单位"
      width="80"
      align="center"
    />
    <el-table-column
      prop="quantityPerUnit"
      label="单耗"
      min-width="95"
      align="center"
    />
    <el-table-column
      label="计划数量"
      width="210"
      align="center"
    >
      <template #default="{ row }">
        <ProductionQuantityInput
          :model-value="row.input"
          :aria-label="row.materialCode + ' 计划数量'"
          :disabled="disabled"
          @update:model-value="setPlan(row.materialId, $event)"
        />
        <div
          v-if="row.plannedQuantity === null"
          class="line-error"
          role="alert"
        >
          {{ invalidProductionQuantityMessage }}
        </div>
      </template>
    </el-table-column>
    <el-table-column
      label="需求量"
      min-width="136"
      align="center"
    >
      <template #default="{ row }">
        {{ row.amount === null ? '—' : formatter.format(row.amount) }}
        <div
          v-if="row.overLimit"
          class="line-error"
          role="alert"
        >
          需求量不能超过 {{ formatter.format(workOrderQuantityMax) }}
        </div>
      </template>
    </el-table-column>
  </el-table>
</template>

<script setup lang="ts">
import { workOrderQuantityMax } from '@mes/contracts/production';
import { computed, ref } from 'vue';
import type {
  ConfirmTaskInitialMaterialsDto,
  TaskMaterialPreviewDto,
} from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import { formatQuantity } from '../work-orders/work-order-presentation';

const props = defineProps<{
  basis: TaskMaterialPreviewDto;
  unit?: string | null;
  disabled: boolean;
}>();
const formatter = new Intl.NumberFormat('zh-CN');
const edits = ref(new Map<string, string>());
const defaultPlan = computed(() => String(props.basis.plannedQuantity));

function setPlan(materialId: string, value: string): void {
  if (value === defaultPlan.value) edits.value.delete(materialId);
  else edits.value.set(materialId, value);
}

const rows = computed(() =>
  props.basis.lines.map((line) => {
    const input = edits.value.get(line.materialId) ?? defaultPlan.value;
    const plannedQuantity = parseProductionQuantity(input);
    const amount =
      plannedQuantity === null ? null : BigInt(plannedQuantity) * BigInt(line.quantityPerUnit);
    return {
      ...line,
      input,
      plannedQuantity,
      amount,
      overLimit: amount !== null && amount > BigInt(workOrderQuantityMax),
    };
  }),
);
const dirty = computed(() => rows.value.some((row) => row.input !== defaultPlan.value));
const lines = computed(() => {
  const result: ConfirmTaskInitialMaterialsDto['lines'] = [];
  for (const { materialId, plannedQuantity, overLimit, selectable } of rows.value) {
    if (plannedQuantity === null || overLimit || !selectable) return;
    result.push({ materialId, plannedQuantity });
  }
  return result;
});
defineExpose({ dirty, lines });
</script>

<style scoped>
.initial-hint {
  margin-bottom: 12px;
}
.initial-hint strong {
  padding: 1px 5px;
  border-radius: 3px;
  background: #ffea99;
  color: #513700;
}
.line-error {
  color: var(--el-color-danger);
  font-size: var(--el-font-size-small);
  line-height: 1.5;
}
</style>
