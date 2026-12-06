<template>
  <div class="inventory-transactions">
    <h3>库存流水</h3>
    <InventoryListPanel
      label="库存流水"
      :loading="loading"
      :error="error"
      :page="page"
      :page-size="pageSize"
      :total="result?.total"
      compact
      @refresh="load"
      @page-change="changePage"
      @page-size-change="changePageSize"
    >
      <template
        v-if="transactionId || correctsTransactionId"
        #actions
      >
        <span>{{ transactionId ? '已定位到单据行对应的库存流水' : '原流水的更正记录' }}</span>
        <el-button
          link
          type="primary"
          @click="$emit('change-trace')"
          >查看全部流水</el-button
        >
      </template>
      <el-table
        v-loading="loading"
        :data="result?.items ?? []"
        row-key="id"
        :row-class-name="rowClass"
        :empty-text="emptyText"
      >
        <el-table-column
          label="单号"
          min-width="152"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <el-button
              v-if="canViewOrder(row.direction, row.sourceType)"
              link
              type="primary"
              @click="
                $emit('open-order', row.direction, {
                  id: row.orderId,
                  lineId: row.lineId,
                  sourceType: row.sourceType,
                })
              "
            >
              {{ row.orderNo }}
            </el-button>
            <span v-else>{{ row.orderNo }}</span>
            <div class="transaction-line">
              第 {{ row.lineNo }} 行 ·
              {{ inventoryOrderTypeLabel(row.direction, row.sourceType) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="数量变化"
          min-width="110"
          align="right"
        >
          <template #default="{ row }"
            >{{ row.quantityChange > 0 ? '+' : ''
            }}{{ formatInventoryQuantity(row.quantityChange) }} {{ unit }}</template
          >
        </el-table-column>
        <el-table-column
          label="库存状态"
          width="90"
        >
          <template #default="{ row }">{{ stockStatusLabel(row.stockStatus) }}</template>
        </el-table-column>
        <el-table-column
          label="入账时间"
          min-width="165"
        >
          <template #default="{ row }">{{ formatInventoryTime(row.postedAt) }}</template>
        </el-table-column>
        <el-table-column
          label="更正"
          min-width="117"
        >
          <template #default="{ row }">
            <el-button
              v-if="row.correctsTransactionId"
              link
              type="primary"
              @click="$emit('change-trace', row.correctsTransactionId)"
              >查看原流水</el-button
            >
            <el-button
              v-else
              link
              type="primary"
              @click="$emit('change-trace', undefined, row.id)"
              >查看更正</el-button
            >
          </template>
        </el-table-column>
      </el-table>
    </InventoryListPanel>
  </div>
</template>

<script setup lang="ts">
import type { InventoryDirection } from '@mes/contracts/inventory';
import { computed } from 'vue';
import { listInventoryTransactions } from '../../api/generated/inventory';
import type { InventoryTransactionDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';
import InventoryListPanel from './InventoryListPanel.vue';
import { inventoryOrderPermissions, type OrderLocation } from './inventory-navigation';
import {
  formatInventoryQuantity,
  formatInventoryTime,
  inventoryOrderTypeLabel,
  stockStatusLabel,
} from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

const props = defineProps<{
  batchId: string;
  unit: string;
  transactionId?: string;
  correctsTransactionId?: string;
  enabled: boolean;
  revision: number;
}>();
defineEmits<{
  'open-order': [direction: InventoryDirection, order: OrderLocation];
  'change-trace': [transactionId?: string, correctsTransactionId?: string];
}>();
const auth = useAuthStore();
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => props.revision,
    enabled: () => props.enabled,
    async fetchPage(page, signal) {
      const { data } = await listInventoryTransactions(
        {
          ...page,
          batchId: props.batchId,
          transactionId: props.transactionId,
          correctsTransactionId: props.correctsTransactionId,
        },
        { signal },
      );
      return data;
    },
  });
const emptyText = computed(() => {
  if (error.value) return '库存流水未加载';
  if (props.transactionId) return '该批次未找到对应流水';
  if (props.correctsTransactionId) return '该流水暂无更正记录';
  return '该批次暂无库存流水';
});

function canViewOrder(direction: InventoryDirection, sourceType: string): boolean {
  return auth.hasPermission(inventoryOrderPermissions(direction, sourceType).view);
}

function rowClass({ row }: { row: InventoryTransactionDto }): string {
  return row.id === props.transactionId ? 'located-transaction' : '';
}
</script>

<style scoped>
.inventory-transactions h3 {
  margin: 16px 0 10px;
}
.transaction-line {
  color: var(--el-text-color-secondary);
}
.inventory-transactions :deep(.located-transaction) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
