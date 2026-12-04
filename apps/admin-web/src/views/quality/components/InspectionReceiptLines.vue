<template>
  <div v-loading="state?.loading">
    <div
      v-if="state?.error"
      class="receipt-error"
    >
      <InlineHint tone="danger">{{ state.error }}</InlineHint>
      <el-button
        link
        type="primary"
        @click="$emit('retry')"
        >重试到货物料</el-button
      >
    </div>
    <el-table
      v-if="state?.items?.length || !state?.error"
      :data="state?.items ?? []"
      scrollbar-always-on
      row-key="receiptLineId"
      :row-class-name="lineClass"
      :empty-text="state?.loading ? '正在读取到货物料…' : '暂无到货物料'"
    >
      <el-table-column
        prop="materialName"
        label="物料名称"
        min-width="115"
      />
      <el-table-column
        prop="variantCode"
        label="精确版本"
        min-width="140"
      />
      <el-table-column
        label="本次到货数量"
        min-width="88"
      >
        <template #default="{ row }">{{ row.receivedQuantity }} {{ row.unit }}</template>
      </el-table-column>
      <el-table-column
        label="报告记录"
        width="85"
      >
        <template #default="{ row }">{{ row.reportCount }} 条</template>
      </el-table-column>
      <el-table-column
        label="当前报告"
        min-width="142"
      >
        <template #default="{ row }">
          <template v-if="row.currentReport">
            <el-button
              link
              type="primary"
              @click="$emit('open', row.receiptLineId, row.currentReport.id)"
            >
              {{ row.currentReport.reportNo }}
            </el-button>
            <div class="secondary">
              {{ formatBeijingDateTime(row.currentReport.inspectedAt) }} ·
              {{
                incomingInspectionMethodLabels[
                  row.currentReport.inspectionMethod as IncomingInspectionMethod
                ]
              }}
            </div>
          </template>
          <span
            v-else
            class="secondary"
            >尚未填写报告</span
          >
        </template>
      </el-table-column>
      <el-table-column
        label="合格 / 不合格"
        min-width="104"
      >
        <template #default="{ row }">
          <template v-if="row.currentReport"
            >{{ row.currentReport.qualifiedQuantity }} / {{ row.currentReport.unqualifiedQuantity }}
            {{ row.unit }}</template
          >
          <template v-else>—</template>
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="110"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open', row.receiptLineId)"
          >
            {{
              row.isVoided || (!canInspect && !row.currentReport)
                ? '查看报告历史'
                : row.currentReport
                  ? '查看报告'
                  : '填写报告'
            }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { incomingInspectionMethodLabels } from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import type {
  IncomingInspectionMethod,
  InspectionReceiptLineDto,
} from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import type { InspectionReceiptLinesState } from '../use-incoming-inspection-receipts';

const props = defineProps<{
  state?: InspectionReceiptLinesState;
  highlightedLineId?: string;
  canInspect: boolean;
}>();
defineEmits<{ retry: []; open: [receiptLineId: string, reportId?: string] }>();
function lineClass({ row }: { row: InspectionReceiptLineDto }): string {
  return row.receiptLineId === props.highlightedLineId ? 'highlighted-line' : '';
}
</script>

<style scoped>
.receipt-error {
  display: flex;
  align-items: center;
  gap: 12px;
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
:deep(.highlighted-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
