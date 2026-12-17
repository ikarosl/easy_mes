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
      :width="showLineId ? 54 : 68"
    />
    <el-table-column
      prop="materialName"
      :label="showDetails ? '物料名称 / 编码' : '物料名称'"
      min-width="138"
    >
      <template #default="{ row }">
        <slot
          name="material"
          :line="row"
          >{{ row.materialName }}</slot
        >
        <div
          v-if="showDetails"
          class="material-code"
        >
          {{ row.materialCode }}
        </div>
      </template>
    </el-table-column>
    <el-table-column
      v-if="!showDetails"
      prop="materialCode"
      label="物料编码"
      min-width="175"
    />
    <el-table-column
      label="本次到货"
      min-width="86"
    >
      <template #default="{ row }">{{ row.receivedQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      label="累计入库"
      min-width="86"
    >
      <template #default="{ row }">{{ row.cumulativeInboundQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      v-if="$slots.inbound"
      label="入库单"
      min-width="108"
    >
      <template #default="{ row }">
        <slot
          name="inbound"
          :line="row"
        />
      </template>
    </el-table-column>
    <el-table-column
      v-if="showDetails"
      label="行操作"
      :width="$slots.actions ? 108 : 76"
      fixed="right"
    >
      <template #default="{ row }">
        <el-button
          link
          type="primary"
          @click="$emit('detail', row.id)"
          aria-label="查看明细"
          >详情</el-button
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
  inbound?: (props: { line: ReceiptLineDto }) => unknown;
  actions?: (props: { line: ReceiptLineDto }) => unknown;
}>();

function rowClass({ row }: { row: ReceiptLineDto }): string {
  return row.id === props.highlightedLineId ? 'highlighted-line' : '';
}
</script>

<style scoped>
.material-code {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
  overflow-wrap: anywhere;
}
:deep(.highlighted-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
:deep(.receipt-inbound-action) {
  margin-inline-start: 12px;
}
</style>
