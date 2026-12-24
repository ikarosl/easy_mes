<template>
  <el-form
    size="small"
    label-position="top"
    :disabled="disabled"
    @submit.prevent
  >
    <InlineHint
      v-if="duplicates.size"
      tone="warning"
      >同一到货行只保留一行，请核对本次实收数量。</InlineHint
    >
    <div class="inbound-actions">
      <el-button
        :icon="Plus"
        :disabled="draft.lines.length >= inventoryMaxLines"
        @click="draft.lines.push(newPurchaseInboundLine())"
        >添加明细</el-button
      >
    </div>
    <div class="inbound-table-scroll">
      <table class="inbound-draft-table">
        <thead>
          <tr>
            <th
              scope="col"
              class="expand-column"
              aria-label="补充信息"
            ></th>
            <th
              v-if="showReceiptColumn"
              scope="col"
            >
              {{ showReceiptControls ? '到货行（选填）' : '到货来源' }}
            </th>
            <th scope="col">采购行</th>
            <th scope="col">本次实收</th>
            <th scope="col">库存批次</th>
            <th scope="col">备注</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <PurchaseInboundDraftRow
            v-for="(line, index) in draft.lines"
            :key="line.key"
            :line="line"
            :index="index"
            :lines="draft.lines"
            :disabled="disabled"
            :show-receipt-column="showReceiptColumn"
            :active="active"
            :show-errors="showErrors"
            @remove="draft.lines.splice(index, 1)"
          />
        </tbody>
      </table>
    </div>
  </el-form>
</template>
<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import { inventoryMaxLines } from '@mes/contracts/inventory';
import { computed } from 'vue';
import InlineHint from '../../components/InlineHint.vue';
import { showReceiptControls } from '../procurement/receipt-visibility';
import PurchaseInboundDraftRow from './PurchaseInboundDraftRow.vue';
import {
  duplicateReceiptLineIds,
  newPurchaseInboundLine,
  type PurchaseInboundDraft,
} from './purchase-inbound-draft';
defineProps<{ active: boolean; disabled: boolean; showErrors: boolean }>();
const draft = defineModel<PurchaseInboundDraft>({ required: true });
const showReceiptColumn = computed(
  () => showReceiptControls || draft.value.lines.some((line) => line.source),
);
const duplicates = computed(() =>
  duplicateReceiptLineIds(draft.value.lines.map((line) => line.source?.receiptLineId)),
);
</script>
<style scoped>
.inbound-actions {
  margin-bottom: 12px;
}
.inbound-table-scroll {
  overflow-x: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.inbound-draft-table {
  width: 100%;
  min-width: 770px;
  border-collapse: collapse;
  text-align: left;
}
.inbound-draft-table th {
  background: var(--el-fill-color-light);
}
.inbound-draft-table th,
.inbound-draft-table :deep(td) {
  padding: 7px 6px;
  vertical-align: top;
}
.expand-column {
  width: 36px;
}
.inbound-draft-table {
  font-size: 13px;
}
.inbound-draft-table :deep(.details-row) {
  background: var(--el-fill-color-lighter);
}
.inbound-draft-table :deep(tr + tr td) {
  border-top: 1px solid var(--el-border-color-lighter);
}
</style>
