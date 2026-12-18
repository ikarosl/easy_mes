<template>
  <el-input-number
    :key="displayVersion"
    :model-value="quantity"
    :min="minimum"
    :max="workOrderQuantityMax"
    :precision="0"
    :step="1"
    inputmode="numeric"
    :formatter="() => input"
    :parser="parseInput"
    @focus="focused = true"
    @blur="focused = false"
    @update:model-value="updateQuantity"
  />
</template>

<script setup lang="ts">
import { workOrderQuantityMax } from '@mes/contracts/production';
import { computed, ref, watch } from 'vue';
import { parseProductionQuantity } from './production-quantity';

const { minimum = 1 } = defineProps<{ minimum?: 0 | 1 }>();
const input = defineModel<string>({ required: true });
const quantity = computed(() => parseProductionQuantity(input.value, minimum));
const displayVersion = ref(0);
const focused = ref(false);

// 空值和无效输入的数字模型都是 null。其他字段联动清空或重算时，数字框不会自行更新原文。
watch(input, (_, previous) => {
  if (
    !focused.value &&
    quantity.value === null &&
    parseProductionQuantity(previous, minimum) === null
  )
    displayVersion.value++;
});

function parseInput(text: string): string {
  // 校验时保留原始输入，避免小数或越界值被数字框改成可保存的数量。
  input.value = text;
  return parseProductionQuantity(text, minimum) === null ? '' : text;
}

function updateQuantity(value?: number | null): void {
  if (value != null && value !== quantity.value) input.value = String(value);
}
</script>
