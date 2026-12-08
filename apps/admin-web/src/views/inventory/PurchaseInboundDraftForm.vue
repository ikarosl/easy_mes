<template>
  <el-form
    label-position="top"
    :disabled="disabled"
    @submit.prevent
  >
    <div
      v-if="allowSources"
      class="inbound-actions"
    >
      <el-button
        :icon="Plus"
        :disabled="draft.lines.length >= inventoryMaxLines"
        @click="draft.lines.push(newPurchaseInboundLine())"
        >添加到货行</el-button
      >
    </div>
    <div class="inbound-table-scroll">
      <table class="inbound-draft-table">
        <thead>
          <tr>
            <th scope="col">到货行</th>
            <th scope="col">本次实收</th>
            <th scope="col">到货与已入库</th>
            <th
              v-if="allowSources"
              scope="col"
            >
              操作
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(line, index) in draft.lines"
            :key="line.key"
          >
            <td>
              <el-form-item
                v-if="allowSources"
                :error="showErrors && !line.source ? '请选择到货行。' : undefined"
              >
                <RemoteSearchSelect
                  :model-value="line.source?.receiptLineId ?? null"
                  :options="sourceOptions"
                  :loading="sources.loading.value"
                  :error="sources.failed.value"
                  :has-more="sources.hasMore.value"
                  :missing-selection-label="line.source ? sourceLabel(line.source) : undefined"
                  :aria-label="`第 ${index + 1} 行的到货来源`"
                  placeholder="搜索到货单、采购单、供应商或物料"
                  paginated
                  @open="sources.open"
                  @search="sources.search"
                  @refresh="sources.refresh"
                  @load-more="sources.loadMore"
                  @update:model-value="selectSource(line, $event)"
                />
              </el-form-item>
              <div v-else-if="line.source">
                <strong>{{ line.source.name }}</strong>
                <div class="secondary-text">
                  {{ line.source.code }} · {{ line.source.receiptNo }}
                </div>
              </div>
              <InlineHint
                v-else
                tone="warning"
                >到货明细无法读取。</InlineHint
              >
              <div
                v-if="line.source"
                class="secondary-text"
              >
                {{ line.source.purchaseNo }} · {{ line.source.supplierName }}
              </div>
              <InlineHint
                v-if="line.source?.isVoided"
                tone="warning"
                >本次到货已作废。</InlineHint
              >
            </td>
            <td>
              <el-form-item
                :error="showErrors ? lineQuantityError(line.quantity) || undefined : undefined"
              >
                <div class="quantity-input">
                  <el-input-number
                    v-model="line.quantity"
                    :aria-label="`第 ${index + 1} 行本次实收`"
                    :disabled="!line.source || (!line.id && line.source.isVoided)"
                    controls-position="right"
                  />
                  <span>{{ line.source?.unit }}</span>
                </div>
              </el-form-item>
            </td>
            <td v-if="line.source">
              <div>
                到货 {{ formatInventoryQuantity(line.source.receivedQuantity) }}
                {{ line.source.unit }}
              </div>
              <div>
                已入库 {{ formatInventoryQuantity(line.source.inboundQuantity) }}
                {{ line.source.unit }}
              </div>
              <div
                v-if="differences.get(line.source.receiptLineId)"
                class="secondary-text"
              >
                确认后{{ differenceLabel(differences.get(line.source.receiptLineId)!) }}
                {{ line.source.unit }}
              </div>
            </td>
            <td v-else>—</td>
            <td v-if="allowSources">
              <el-button
                link
                type="danger"
                :disabled="draft.lines.length < 2"
                :aria-label="`移除第 ${index + 1} 行`"
                @click="draft.lines.splice(index, 1)"
                >移除</el-button
              >
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </el-form>
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import { inventoryMaxLines } from '@mes/contracts/inventory';
import { computed } from 'vue';
import type { PurchaseInboundSourceDto } from '../../api/generated/api.schemas';
import { listPurchaseInboundSources } from '../../api/generated/inventory';
import InlineHint from '../../components/InlineHint.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { lineQuantityError } from './inventory-draft';
import { formatInventoryQuantity } from './inventory-presentation';
import {
  newPurchaseInboundLine,
  purchaseInboundDifference,
  type PurchaseInboundDraft,
  type PurchaseInboundDraftLine,
} from './purchase-inbound-draft';

const props = defineProps<{
  active: boolean;
  allowSources: boolean;
  disabled: boolean;
  showErrors: boolean;
}>();
const draft = defineModel<PurchaseInboundDraft>({ required: true });
const sources = usePagedSearchOptions<PurchaseInboundSourceDto & { id: string }>({
  active: () => props.active && props.allowSources && !props.disabled,
  async fetchPage(query, signal) {
    const { data } = await listPurchaseInboundSources(query, { signal, skipErrorHandling: true });
    return {
      total: data.total,
      items: data.items.map((source) => ({ ...source, id: source.receiptLineId })),
    };
  },
});
const sourceOptions = computed(() =>
  sources.items.value.map((source) => ({
    value: source.receiptLineId,
    label: sourceLabel(source),
  })),
);
const differences = computed(() => {
  const quantities = new Map<string, number>();
  for (const { source, quantity } of draft.value.lines) {
    if (!source || quantity === undefined || lineQuantityError(quantity)) continue;
    const id = source.receiptLineId;
    quantities.set(id, (quantities.get(id) ?? 0) + quantity);
  }
  const values = new Map<string, bigint>();
  for (const { source } of draft.value.lines) {
    if (!source) continue;
    const quantity = quantities.get(source.receiptLineId);
    if (quantity !== undefined) {
      values.set(source.receiptLineId, purchaseInboundDifference(source, quantity));
    }
  }
  return values;
});

function sourceLabel(source: PurchaseInboundSourceDto): string {
  return [source.receiptNo, source.code, source.name].join(' · ');
}

function selectSource(line: PurchaseInboundDraftLine, id: string | null): void {
  const source = sources.items.value.find((item) => item.receiptLineId === id) ?? null;
  if (line.source?.receiptLineId === source?.receiptLineId) return;
  line.source = source;
  line.quantity = undefined;
}

function differenceLabel(difference: bigint): string {
  const magnitude = (difference < 0n ? -difference : difference).toString();
  return `比到货${difference < 0n ? '少' : '多'} ${formatInventoryQuantity(magnitude)}`;
}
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
  min-width: 530px;
  border-collapse: collapse;
  text-align: left;
}
.inbound-draft-table th {
  background: var(--el-fill-color-light);
}
.inbound-draft-table th,
.inbound-draft-table td {
  padding: 10px;
  vertical-align: top;
}
.inbound-draft-table tr + tr {
  border-top: 1px solid var(--el-border-color-lighter);
}
.inbound-draft-table .el-form-item {
  margin-bottom: 14px;
}
.quantity-input {
  display: flex;
  gap: 6px;
  align-items: center;
}
.quantity-input .el-input-number {
  width: 132px;
}
.secondary-text {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
