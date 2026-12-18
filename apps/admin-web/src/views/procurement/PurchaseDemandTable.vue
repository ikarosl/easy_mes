<template>
  <el-table
    v-loading="loading"
    :data="items"
    row-key="materialId"
    aria-label="任务未完成需求"
    max-height="30vh"
    size="small"
    border
    :empty-text="error ? '需求未加载，请重新查询' : '没有匹配的未完成需求'"
  >
    <el-table-column
      width="105"
      align="center"
    >
      <template #header>
        <el-checkbox
          :model-value="pageChecked"
          :indeterminate="selectedCount > 0 && !pageChecked"
          :disabled="disabled || loading || !selectable.length"
          @change="emit('toggle', selectable, $event === true)"
          >全选本页</el-checkbox
        >
      </template>
      <template #default="{ row }">
        <el-checkbox
          :model-value="selectedIds.has(row.materialId)"
          :disabled="disabled || loading || !!row.blockedReason"
          :aria-label="`选择 ${row.materialCode} ${row.materialName}`"
          @change="emit('toggle', [row], $event === true)"
        />
      </template>
    </el-table-column>
    <el-table-column
      label="物料"
      min-width="187"
    >
      <template #default="{ row }">
        <strong>{{ row.materialCode }}</strong> · {{ row.materialName }}（{{ row.unit }}）
        <div
          v-if="row.blockedReason"
          class="unavailable"
        >
          {{ row.blockedReason }}
        </div>
      </template>
    </el-table-column>
    <el-table-column
      label="需求明细"
      min-width="135"
    >
      <template #default="{ row }">
        <div
          v-for="source in row.sources"
          :key="source.demandId"
          class="demand-source"
        >
          <span>需求 #{{ source.demandId }}</span>
          <span>{{ source.outstandingQuantity }} {{ row.unit }}</span>
        </div>
      </template>
    </el-table-column>
    <el-table-column
      prop="outstandingQuantity"
      label="任务未完成需求"
      align="right"
      min-width="115"
    />
    <el-table-column
      label="可用库存"
      align="right"
      min-width="95"
    >
      <template #default="{ row }">{{ row.blockedReason ? '—' : row.availableQuantity }}</template>
    </el-table-column>
    <el-table-column
      label="本任务采购中"
      align="right"
      min-width="160"
    >
      <template #default="{ row }">
        <template v-if="!row.blockedReason">
          {{ purchasing(row) }}
          <div class="details">
            草稿 {{ row.draftQuantity }} · 已下单未入库 {{ row.pendingQuantity }}
          </div>
        </template>
        <span v-else>—</span>
      </template>
    </el-table-column>
    <el-table-column
      label="建议采购量"
      align="right"
      min-width="100"
    >
      <template #default="{ row }">{{ row.blockedReason ? '—' : row.suggestedQuantity }}</template>
    </el-table-column>
  </el-table>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PurchaseDemandDto } from '../../api/generated/api.schemas';

const props = defineProps<{
  items: PurchaseDemandDto[];
  selectedIds: ReadonlySet<string>;
  loading: boolean;
  disabled: boolean;
  error: boolean;
}>();
const emit = defineEmits<{ toggle: [items: PurchaseDemandDto[], checked: boolean] }>();

const selectable = computed(() => props.items.filter((item) => !item.blockedReason));
const selectedCount = computed(
  () => selectable.value.filter((item) => props.selectedIds.has(item.materialId)).length,
);
const pageChecked = computed(
  () => selectedCount.value > 0 && selectedCount.value === selectable.value.length,
);

function purchasing(item: PurchaseDemandDto): string {
  return String(BigInt(item.draftQuantity) + BigInt(item.pendingQuantity));
}
</script>

<style scoped>
.demand-source {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}
.details {
  color: var(--el-text-color-secondary);
}
.unavailable {
  color: var(--el-color-danger);
}
</style>
