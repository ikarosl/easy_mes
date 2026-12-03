<template>
  <article
    class="receipt-group"
    :data-receipt-id="receipt.receiptId"
  >
    <div class="receipt-header">
      <el-button
        :icon="expanded ? ArrowDown : ArrowRight"
        text
        circle
        :aria-label="`${expanded ? '收起' : '展开'}到货单 ${receipt.receiptNo}`"
        :aria-expanded="expanded"
        @click="$emit('toggle')"
      />
      <div class="receipt-title">
        <span
          >到货单 <strong>{{ receipt.receiptNo }}</strong></span
        >
        <el-tag
          v-if="receipt.isVoided"
          type="info"
          >已作废</el-tag
        >
      </div>
      <div class="receipt-meta">
        <span
          >供应商 <strong>{{ receipt.supplierName }}</strong></span
        >
        <span
          >采购单 <strong>{{ receipt.purchaseNo }}</strong></span
        >
        <time :datetime="receipt.receivedAt">{{ formatBeijingDateTime(receipt.receivedAt) }}</time>
        <span v-if="lineCount !== undefined">{{ lineCount }} 条物料</span>
      </div>
    </div>
    <div
      v-if="expanded"
      v-loading="state?.loading"
      class="receipt-lines"
    >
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
      <table v-if="state?.items?.length">
        <thead>
          <tr>
            <th scope="col">物料</th>
            <th scope="col">规格型号</th>
            <th scope="col">本次到货</th>
            <th scope="col">报告记录</th>
            <th scope="col">当前报告</th>
            <th scope="col">合格 / 不合格</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="line in state.items"
            :key="line.receiptLineId"
            :data-receipt-line-id="line.receiptLineId"
            :class="{ highlighted: line.receiptLineId === highlightedLineId }"
          >
            <td>
              <strong>{{ line.materialName }}</strong>
              <div class="secondary">{{ line.materialCode }}</div>
            </td>
            <td>{{ line.variantCode }}</td>
            <td>{{ line.receivedQuantity }} {{ line.unit }}</td>
            <td>{{ line.reportCount }} 条</td>
            <td>
              <template v-if="line.currentReport">
                <el-button
                  link
                  type="primary"
                  @click="$emit('open', line.receiptLineId, line.currentReport.id)"
                >
                  {{ line.currentReport.reportNo }}
                </el-button>
                <div class="secondary">
                  {{ formatBeijingDateTime(line.currentReport.inspectedAt) }} ·
                  {{ incomingInspectionMethodLabels[line.currentReport.inspectionMethod] }}
                </div>
              </template>
              <span
                v-else
                class="secondary"
                >尚未填写报告</span
              >
            </td>
            <td v-if="line.currentReport">
              {{ line.currentReport.qualifiedQuantity }} /
              {{ line.currentReport.unqualifiedQuantity }} {{ line.unit }}
            </td>
            <td v-else>—</td>
            <td>
              <el-button
                link
                type="primary"
                @click="$emit('open', line.receiptLineId)"
              >
                {{
                  line.isVoided || (!canInspect && !line.currentReport)
                    ? '查看报告历史'
                    : line.currentReport
                      ? '查看报告'
                      : '填写报告'
                }}
              </el-button>
            </td>
          </tr>
        </tbody>
      </table>
      <div
        v-else-if="!state?.error"
        class="empty-lines"
      >
        {{ state?.loading ? '正在读取到货物料…' : '暂无到货物料' }}
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { incomingInspectionMethodLabels } from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue';
import { computed } from 'vue';
import type { InspectionReceiptDto } from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import type { InspectionReceiptLinesState } from '../use-incoming-inspection-receipts';

const props = defineProps<{
  receipt: Omit<InspectionReceiptDto, 'lineCount'> & { lineCount?: number };
  state?: InspectionReceiptLinesState;
  expanded: boolean;
  highlightedLineId?: string;
  canInspect: boolean;
}>();
defineEmits<{ toggle: []; retry: []; open: [receiptLineId: string, reportId?: string] }>();
const lineCount = computed(() => props.receipt.lineCount ?? props.state?.items?.length);
</script>

<style scoped>
.receipt-group {
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.receipt-header,
.receipt-title,
.receipt-meta,
.receipt-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}
.receipt-header {
  padding: 7px 12px;
}
.receipt-meta,
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.receipt-meta {
  gap: 6px 18px;
}
.receipt-meta strong {
  color: var(--el-text-color-primary);
}
.receipt-lines {
  overflow-x: auto;
  border-top: 1px solid var(--el-border-color-lighter);
}
.receipt-lines table {
  width: 100%;
  min-width: 870px;
  border-collapse: collapse;
  text-align: left;
}
.receipt-lines th,
.receipt-lines td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  overflow-wrap: anywhere;
}
.receipt-lines th {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
}
.receipt-lines tr:last-child td {
  border-bottom: 0;
}
.highlighted {
  background: var(--el-color-primary-light-9);
}
.empty-lines,
.receipt-error {
  min-height: 48px;
  padding: 10px 14px;
  color: var(--el-text-color-secondary);
}
</style>
