<template>
  <tr>
    <td>
      <el-button
        link
        :icon="expanded ? ArrowDown : ArrowRight"
        :aria-expanded="expanded"
        :aria-label="`第 ${index + 1} 行补充信息`"
        title="实际入库时间、有效期至、库位、参数和批次备注"
        @click="expanded = !expanded"
      />
    </td>
    <td
      v-if="showReceiptColumn"
      class="receipt-cell"
    >
      <RemoteSearchSelect
        v-if="showReceiptControls"
        :model-value="line.source?.receiptLineId ?? null"
        :options="receiptOptions"
        :loading="receipts.loading.value"
        :error="receipts.failed.value"
        :has-more="receipts.hasMore.value"
        paginated
        :missing-selection-label="line.source ? receiptLabel(line.source) : undefined"
        :aria-label="`第 ${index + 1} 行到货行`"
        placeholder="选择到货行"
        @open="receipts.open"
        @search="receipts.search"
        @load-more="receipts.loadMore"
        @refresh="receipts.refresh"
        @update:model-value="selectReceipt"
      />
      <span v-else-if="line.source">{{ receiptLabel(line.source) }}</span>
      <div
        v-if="line.source"
        class="secondary-text"
      >
        到货 {{ formatInventoryQuantity(line.source.receivedQuantity) }} · 已入库
        {{ formatInventoryQuantity(line.source.inboundQuantity) }} {{ line.source.unit }}
        <div v-if="difference">
          确认后比到货{{ difference < 0n ? '少' : '多' }}
          {{ formatInventoryQuantity((difference < 0n ? -difference : difference).toString()) }}
          {{ line.source.unit }}
        </div>
        <div v-if="line.source.isVoided">本次到货已作废</div>
      </div>
    </td>
    <td class="purchase-cell">
      <el-form-item :error="showErrors && !line.purchase ? '请选择采购行。' : undefined">
        <RemoteSearchSelect
          :model-value="purchaseId ?? null"
          :disabled="purchaseLocked"
          :options="purchaseOptions"
          :loading="purchases.loading.value"
          :error="purchases.failed.value"
          :has-more="purchases.hasMore.value"
          paginated
          :missing-selection-label="
            line.purchase ? purchaseCandidateLabel(line.purchase) : undefined
          "
          :selected-label="line.purchase ? purchaseLabel(line.purchase) : undefined"
          :aria-label="`第 ${index + 1} 行采购行`"
          placeholder="采购单号、行 ID、供应商或物料编码"
          @open="purchases.open"
          @search="purchases.search"
          @load-more="purchases.loadMore"
          @refresh="purchases.refresh"
          @update:model-value="selectPurchase"
        />
      </el-form-item>
      <div
        v-if="line.purchase"
        class="secondary-text"
      >
        供应商 {{ line.purchase.supplierName }}
      </div>
    </td>
    <td>
      <el-form-item :error="showErrors ? lineQuantityError(line.quantity) || undefined : undefined">
        <div class="quantity-input">
          <el-input-number
            :key="purchaseId"
            v-model="line.quantity"
            :aria-label="`第 ${index + 1} 行本次实收`"
            :disabled="!purchaseId"
            controls-position="right"
          /><span>{{ line.purchase?.unit }}</span>
        </div>
      </el-form-item>
    </td>
    <td class="batch-cell">
      <RemoteSearchSelect
        :model-value="line.batch?.id ?? 'new'"
        :options="batchOptions"
        :loading="batches.loading.value"
        :error="batches.failed.value"
        :has-more="batches.hasMore.value"
        paginated
        :disabled="!purchaseId"
        :missing-selection-label="selectedBatch ? purchaseBatchLabel(selectedBatch) : undefined"
        :selected-label="selectedBatch?.batchCode"
        :aria-label="`第 ${index + 1} 行库存批次`"
        placeholder="搜索库存批号"
        @open="batches.open"
        @search="batches.search"
        @refresh="batches.refresh"
        @load-more="batches.loadMore"
        @update:model-value="selectBatch"
      />
    </td>
    <td class="remark-cell">
      <el-input
        v-model="line.remark"
        type="textarea"
        :autosize="{ minRows: 1, maxRows: 3 }"
        v-bind="textLimit(inventoryMaxLength.lineRemark)"
        show-word-limit
        word-limit-position="outside"
        :aria-label="`第 ${index + 1} 行备注`"
      />
    </td>
    <td>
      <el-button
        link
        type="danger"
        :disabled="lines.length < 2"
        :aria-label="`移除第 ${index + 1} 行`"
        @click="$emit('remove')"
        >移除</el-button
      >
    </td>
  </tr>
  <tr
    v-if="expanded"
    class="details-row"
  >
    <td :colspan="showReceiptColumn ? 7 : 6">
      <BatchDetailsFields
        :inbound="line"
        :fields="line.batchFields"
        :read-only="!!line.batch"
      />
    </td>
  </tr>
</template>

<script setup lang="ts">
import { inventoryMaxLength } from '@mes/contracts/inventory';
import { computed, ref, shallowRef, watch } from 'vue';
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue';
import { showReceiptControls } from '../procurement/receipt-visibility';
import BatchDetailsFields from './BatchDetailsFields.vue';
import type { PurchaseInboundSourceDto } from '../../api/generated/api.schemas';
import {
  listPurchaseDraftSources,
  listPurchaseInboundBatches,
  listPurchaseInboundSources,
} from '../../api/generated/inventory';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { textLimit } from '../../text-limit';
import { batchFieldsFrom, lineQuantityError } from './inventory-draft';
import { formatInventoryQuantity } from './inventory-presentation';
import {
  purchaseFromReceipt,
  purchaseBatchLabel,
  purchaseInboundDifference,
  type PurchaseInboundDraftLine,
} from './purchase-inbound-draft';
const props = defineProps<{
  line: PurchaseInboundDraftLine;
  index: number;
  lines: PurchaseInboundDraftLine[];
  disabled: boolean;
  showReceiptColumn: boolean;
  active: boolean;
  showErrors: boolean;
}>();
defineEmits<{ remove: [] }>();
const expanded = ref(false);
const purchaseId = computed(() => props.line.purchase?.purchaseOrderLineId);
const purchaseLocked = computed(() => !!props.line.source);
const active = () => props.active && !props.disabled;
const purchases = usePagedSearchOptions({
  active: () => active() && !purchaseLocked.value,
  async fetchPage(query, signal) {
    const { data } = await listPurchaseDraftSources(query, { signal, skipErrorHandling: true });
    return { ...data, items: data.items.map((row) => ({ ...row, id: row.purchaseOrderLineId })) };
  },
});
type DraftPurchase = NonNullable<PurchaseInboundDraftLine['purchase']>;
function purchaseLabel(p: DraftPurchase) {
  return p.purchaseNo + ' · 行 ID ' + p.purchaseOrderLineId;
}
function purchaseCandidateLabel(p: DraftPurchase) {
  return [purchaseLabel(p), p.materialName, p.materialCode, p.supplierName]
    .filter(Boolean)
    .join(' · ');
}
const purchaseOptions = computed(() =>
  purchases.items.value.map((p) => ({
    value: p.id,
    label: purchaseCandidateLabel(p),
  })),
);
function selectPurchase(id: string | null) {
  if (purchaseLocked.value || id === purchaseId.value) return;
  if (props.line.batch) props.line.batchFields = batchFieldsFrom();
  props.line.purchase = purchases.items.value.find((p) => p.id === id) ?? null;
  props.line.batch = null;
  props.line.quantity = undefined;
}
const receipts = usePagedSearchOptions({
  active: () => showReceiptControls && active(),
  async fetchPage(query, signal) {
    const { data } = await listPurchaseInboundSources(
      { ...query, purchaseOrderLineId: purchaseId.value },
      { signal, skipErrorHandling: true },
    );
    return { ...data, items: data.items.map((row) => ({ ...row, id: row.receiptLineId })) };
  },
});
function receiptLabel(r: PurchaseInboundSourceDto) {
  return r.receiptNo + ' · 行 ID ' + r.receiptLineId;
}
const receiptOptions = computed(() =>
  receipts.items.value
    .filter((r) => !purchaseId.value || r.purchaseOrderLineId === purchaseId.value)
    .map((r) => {
      const used = props.lines.findIndex(
        (l) => l.key !== props.line.key && l.source?.receiptLineId === r.id,
      );
      return {
        value: r.id,
        label: (used < 0 ? '' : '第 ' + (used + 1) + ' 行已选 · ') + receiptLabel(r),
        disabled: used >= 0,
      };
    }),
);
function selectReceipt(id: string | null) {
  const receipt = receipts.items.value.find((r) => r.id === id);
  if (
    id &&
    (!receipt ||
      (purchaseId.value && receipt.purchaseOrderLineId !== purchaseId.value) ||
      props.lines.some((l) => l.key !== props.line.key && l.source?.receiptLineId === id))
  )
    return;
  props.line.source = receipt ?? null;
  if (receipt) props.line.purchase = purchaseFromReceipt(receipt);
}
const batches = usePagedSearchOptions({
  active: () => active() && !!purchaseId.value,
  async fetchPage({ keyword, ...page }, signal) {
    const id = purchaseId.value!;
    const { data } = await listPurchaseInboundBatches(
      { ...page, purchaseOrderLineId: id, batchCode: keyword },
      { signal, skipErrorHandling: true },
    );
    return { ...data, items: data.items.map((row) => ({ ...row, searchPurchaseLineId: id })) };
  },
});
const batchCandidates = computed(() =>
  batches.items.value.filter((batch) => batch.searchPurchaseLineId === purchaseId.value),
);
const selectedBatch = shallowRef(props.line.batch);
watch(
  () => props.line.batch,
  (batch) => {
    selectedBatch.value = batch;
  },
);
watch(batchCandidates, (candidates) => {
  const current = candidates.find((batch) => batch.id === props.line.batch?.id);
  if (current) selectedBatch.value = current;
});
const batchOptions = computed(() => [
  { value: 'new', label: '新建批次' },
  ...batchCandidates.value.map((batch) => ({ value: batch.id, label: purchaseBatchLabel(batch) })),
]);
function selectBatch(id: string | null) {
  const batch = batchCandidates.value.find((candidate) => candidate.id === id);
  props.line.batchFields = batchFieldsFrom(batch);
  props.line.batch = batch
    ? {
        id: batch.id,
        batchCode: batch.batchCode,
        supplierName: batch.supplierName,
        code: batch.code,
        batchPurchaseSource: batch.batchPurchaseSource,
      }
    : null;
}
const difference = computed(() => {
  const { source, quantity } = props.line;
  if (!source || quantity === undefined || lineQuantityError(quantity)) return;
  return purchaseInboundDifference(source, quantity);
});
</script>
<style scoped>
.el-textarea {
  margin-bottom: 14px;
}
.purchase-cell {
  width: 34%;
}
.receipt-cell + .purchase-cell {
  width: 24%;
}
.receipt-cell {
  width: 18%;
}
.batch-cell {
  width: 20%;
}
.remark-cell {
  min-width: 150px;
}
.quantity-input {
  display: flex;
  align-items: center;
  gap: 6px;
}
.quantity-input .el-input-number {
  width: 108px;
}
.secondary-text {
  overflow-wrap: anywhere;
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
.el-form-item {
  margin-bottom: 0;
}
.el-form-item.is-error {
  margin-bottom: 16px;
}
</style>
