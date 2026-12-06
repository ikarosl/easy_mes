<template>
  <el-table
    v-loading="loading"
    :data="rows"
    row-key="id"
    max-height="260"
    :scrollbar-tabindex="0"
    :empty-text="emptyText"
  >
    <el-table-column
      prop="variantCode"
      label="完整物料编码"
      min-width="150"
      show-overflow-tooltip
    />
    <el-table-column
      prop="materialName"
      label="物料"
      min-width="120"
      show-overflow-tooltip
    />
    <el-table-column
      label="剩余需求"
      min-width="105"
      align="right"
    >
      <template #default="{ row }">{{
        formatQuantity(row.outstandingQuantity, row.unit)
      }}</template>
    </el-table-column>
    <el-table-column
      v-if="$slots.action"
      label="处理方式"
      min-width="280"
    >
      <template #default="{ row }">
        <slot
          name="action"
          :row="row"
        />
      </template>
    </el-table-column>
  </el-table>
</template>

<script setup lang="ts">
import type { TaskMaterialDemandLineDto } from '../../../api/generated/api.schemas';
import { formatQuantity } from '../work-orders/work-order-presentation';

defineProps<{
  rows: TaskMaterialDemandLineDto[];
  loading: boolean;
  emptyText: string;
}>();
defineSlots<{ action?(props: { row: TaskMaterialDemandLineDto }): unknown }>();
</script>
