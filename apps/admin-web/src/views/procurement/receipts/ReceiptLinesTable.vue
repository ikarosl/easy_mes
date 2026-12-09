<template>
  <el-table
    :data="lines"
    row-key="id"
    :row-class-name="rowClass"
    empty-text="没有到货明细"
  >
    <el-table-column
      :prop="showLineId ? 'id' : 'lineNo'"
      :label="showLineId ? 'ID' : '行号'"
      :width="showLineId ? 104 : 68"
    />
    <el-table-column
      prop="materialName"
      label="物料名称"
      min-width="150"
    >
      <template #default="{ row }">
        <slot
          name="material"
          :line="row"
          >{{ row.materialName }}</slot
        >
      </template>
    </el-table-column>
    <el-table-column
      prop="variantCode"
      label="精确版本"
      min-width="175"
    />
    <el-table-column
      label="本次到货数量"
      min-width="122"
    >
      <template #default="{ row }">{{ row.receivedQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      label="累计入库"
      min-width="105"
    >
      <template #default="{ row }">{{ row.cumulativeInboundQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      v-if="showDetails"
      label="操作"
      :width="$slots.actions ? 260 : 96"
      fixed="right"
    >
      <template #default="{ row }">
        <el-button
          link
          type="primary"
          @click="$emit('detail', row.id)"
          >查看明细</el-button
        >
        <slot
          name="actions"
          :line="row"
        />
      </template>
    </el-table-column>
  </el-table>
</template>

<script setup lang="ts">
import type { ReceiptLineDto } from '../../../api/generated/api.schemas';

const props = defineProps<{
  lines: ReceiptLineDto[];
  showLineId?: boolean;
  showDetails?: boolean;
  highlightedLineId?: string;
}>();
defineEmits<{ detail: [lineId: string] }>();
defineSlots<{
  material?: (props: { line: ReceiptLineDto }) => unknown;
  actions?: (props: { line: ReceiptLineDto }) => unknown;
}>();

function rowClass({ row }: { row: ReceiptLineDto }): string {
  return row.id === props.highlightedLineId ? 'highlighted-line' : '';
}
</script>

<style scoped>
:deep(.highlighted-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
:deep(.receipt-inbound-actions) {
  margin-inline-start: 12px;
}
</style>
