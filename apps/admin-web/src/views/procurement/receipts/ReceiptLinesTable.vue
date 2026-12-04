<template>
  <el-table
    :data="lines"
    :scrollbar-always-on="showDetails"
    row-key="id"
    :row-class-name="rowClass"
    empty-text="没有到货明细"
  >
    <el-table-column
      v-if="!hideLineNumber"
      prop="lineNo"
      label="行号"
      width="68"
    />
    <el-table-column
      prop="materialName"
      label="物料名称"
      min-width="150"
    />
    <el-table-column
      prop="variantCode"
      label="精确版本"
      min-width="175"
    />
    <el-table-column
      label="本次到货数量"
      min-width="145"
    >
      <template #default="{ row }">{{ row.receivedQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      v-if="showDetails"
      label="操作"
      width="96"
      fixed="right"
    >
      <template #default="{ row }">
        <el-button
          link
          type="primary"
          @click="$emit('detail', row.id)"
          >查看明细</el-button
        >
      </template>
    </el-table-column>
  </el-table>
</template>

<script setup lang="ts">
import type { ReceiptLineDto } from '../../../api/generated/api.schemas';

const props = defineProps<{
  lines: ReceiptLineDto[];
  hideLineNumber?: boolean;
  showDetails?: boolean;
  highlightedLineId?: string;
}>();
defineEmits<{ detail: [lineId: string] }>();

function rowClass({ row }: { row: ReceiptLineDto }): string {
  return row.id === props.highlightedLineId ? 'highlighted-line' : '';
}
</script>

<style scoped>
:deep(.highlighted-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
