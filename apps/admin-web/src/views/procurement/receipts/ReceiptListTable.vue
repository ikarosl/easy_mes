<template>
  <TableStickyScrollbar
    :table="receiptTable"
    share-expanded-scroll
    aria-label="到货单列表横向滚动"
  >
    <el-table
      ref="receiptTable"
      :data="receipts"
      :row-key="rowKey"
      :expand-row-keys="expandedKeys"
      :preserve-expanded-content="preserveExpandedContent"
      :empty-text="emptyText"
      :header-cell-style="{ background: 'var(--el-fill-color-light)' }"
      @expand-change="(receipt: T) => $emit('toggle', receipt)"
    >
      <el-table-column
        type="expand"
        width="48"
      >
        <template #default="{ row, expanded }">
          <div class="receipt-lines table-expanded-viewport">
            <slot
              name="lines"
              :receipt="row"
              :expanded="expanded"
            />
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="到货单号"
        min-width="136"
      >
        <template #default="{ row }"
          ><strong>{{ row.receiptNo }}</strong></template
        >
      </el-table-column>
      <el-table-column
        prop="supplierName"
        label="供应商"
        min-width="120"
        v-if="showSourceColumns"
      />
      <el-table-column
        prop="purchaseNo"
        label="采购单号"
        min-width="136"
        v-if="showSourceColumns"
      />
      <template
        v-for="column in statusFirst ? ['status', 'time'] : ['time', 'status']"
        :key="column"
      >
        <el-table-column
          v-if="column === 'status'"
          label="状态"
          width="80"
        >
          <template #default="{ row }">
            <el-tag :type="row.isVoided ? 'info' : 'success'">{{
              row.isVoided ? '已作废' : '有效'
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-else
          label="到货时间"
          min-width="154"
        >
          <template #default="{ row }">{{ formatBeijingDateTime(row.receivedAt) }}</template>
        </el-table-column>
      </template>
      <el-table-column
        :label="quantityLabel"
        :min-width="quantityLabel === '物料行' ? 78 : 150"
        :width="fixedQuantity ? 100 : undefined"
        :fixed="fixedQuantity ? 'right' : undefined"
      >
        <template #default="{ row }">
          <slot
            name="quantity"
            :receipt="row"
            >{{ row.lineCount ?? '—' }}</slot
          >
        </template>
      </el-table-column>
      <el-table-column
        v-if="$slots.actions"
        label="主单操作"
        width="92"
        fixed="right"
      >
        <template #default="{ row }"
          ><slot
            name="actions"
            :receipt="row"
        /></template>
      </el-table-column>
    </el-table>
  </TableStickyScrollbar>
</template>

<script
  setup
  lang="ts"
  generic="
    T extends Pick<
      ReceiptListItemDto,
      'receiptNo' | 'purchaseNo' | 'supplierName' | 'receivedAt' | 'isVoided'
    > & { lineCount?: number }
  "
>
import { formatBeijingDateTime } from '@mes/utils';
import type { TableInstance } from 'element-plus';
import { ref } from 'vue';
import TableStickyScrollbar from '../../../components/TableStickyScrollbar.vue';
import type { ReceiptListItemDto } from '../../../api/generated/api.schemas';

const receiptTable = ref<TableInstance>();

withDefaults(
  defineProps<{
    receipts: T[];
    rowKey: keyof T & string;
    expandedKeys: string[];
    emptyText: string;
    quantityLabel?: string;
    fixedQuantity?: boolean;
    statusFirst?: boolean;
    preserveExpandedContent?: boolean;
    showSourceColumns?: boolean;
  }>(),
  { quantityLabel: '物料行', showSourceColumns: true },
);
defineEmits<{ toggle: [receipt: T] }>();
defineSlots<{
  lines(props: { receipt: T; expanded: boolean }): unknown;
  quantity?(props: { receipt: T }): unknown;
  actions?(props: { receipt: T }): unknown;
}>();
</script>

<style scoped>
.receipt-lines {
  padding: 8px 12px 12px;
  background: var(--el-fill-color-lighter);
}

.receipt-lines :deep(.el-table) {
  --el-table-tr-bg-color: var(--el-fill-color-lighter);
  --el-table-header-bg-color: var(--el-fill-color-light);
}
</style>
