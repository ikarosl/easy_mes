<template>
  <RemoteSearchSelect
    :model-value="modelValue?.id ?? null"
    :aria-label="label"
    :placeholder="placeholder"
    :options="items.map((item) => ({ value: item.id, label: item.label }))"
    :disabled="disabled"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :missing-selection-label="modelValue?.label"
    paginated
    @update:model-value="select"
    @open="open"
    @search="search"
    @refresh="refresh"
    @load-more="loadMore"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  listPurchaseMaterialOptions,
  listPurchaseOrderOrigins,
  listPurchaseSupplierOptions,
} from '../../api/generated/purchase-orders';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { purchaseMaterialLabel, type PurchaseOption } from './purchase-order-form';

const props = defineProps<{
  kind: 'supplier' | 'material' | 'origin';
  active: boolean;
  disabled?: boolean;
  materialVariantId?: string;
}>();
const modelValue = defineModel<PurchaseOption | null>({ required: true });
const label = computed(
  () =>
    ({
      supplier: '供应商',
      material: '物料版本',
      origin: '余量换单来源',
    })[props.kind],
);
const placeholder = computed(
  () =>
    ({
      supplier: '搜索供应商',
      material: '搜索物料名称或版本编码',
      origin: '按采购单号或供应商查找',
    })[props.kind],
);

const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<PurchaseOption>({
    active: () => props.active && !props.disabled,
    async fetchPage(query, signal) {
      const options = { signal, skipErrorHandling: true };
      switch (props.kind) {
        case 'supplier': {
          const { data } = await listPurchaseSupplierOptions(query, options);
          return {
            total: data.total,
            items: data.items.map((item) => ({ id: item.id, label: item.supplierName })),
          };
        }
        case 'material': {
          const { data } = await listPurchaseMaterialOptions(query, options);
          return {
            total: data.total,
            items: data.items.map((item) => ({
              id: item.materialVariantId,
              label: `${purchaseMaterialLabel(item)}${item.variantStatus === 0 ? '（版本已停用）' : ''}`,
              unit: item.unit,
            })),
          };
        }
        case 'origin': {
          const { data } = await listPurchaseOrderOrigins(
            { ...query, materialVariantId: props.materialVariantId },
            options,
          );
          return {
            total: data.total,
            items: data.items.map((item) => ({
              id: item.id,
              label: `${item.purchaseNo} 第 ${item.lineNo} 行 / ${item.supplierName}`,
            })),
          };
        }
      }
    },
  });

function select(id: string | null): void {
  modelValue.value = items.value.find((item) => item.id === id) ?? null;
}
</script>
