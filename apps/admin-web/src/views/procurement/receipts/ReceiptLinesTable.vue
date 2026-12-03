<template>
  <el-table
    :data="lines"
    row-key="id"
    empty-text="没有到货明细"
  >
    <el-table-column
      prop="lineNo"
      label="行号"
      width="68"
    />
    <el-table-column
      label="物料 / 精确版本"
      min-width="300"
    >
      <template #default="{ row }">
        <strong>{{ row.materialName }}</strong>
        <div class="material-codes">{{ row.materialCode }} · {{ row.variantCode }}</div>
      </template>
    </el-table-column>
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

defineProps<{ lines: ReceiptLineDto[]; showDetails?: boolean }>();
defineEmits<{ detail: [lineId: string] }>();
</script>

<style scoped>
.material-codes {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
</style>
