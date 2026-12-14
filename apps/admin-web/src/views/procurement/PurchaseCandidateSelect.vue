<template>
  <RemoteSearchSelect
    :model-value="modelValue?.id ?? null"
    :aria-label="label"
    :placeholder="placeholder"
    :options="items.map((item) => ({ value: item.id, label: item.label }))"
    :loading="loading"
    :disabled="disabled"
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
  listPurchaseSupplierOptions,
} from '../../api/generated/purchase-orders';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { purchaseMaterialLabel, type PurchaseOption } from './purchase-order-form';

const props = defineProps<{
  kind: 'supplier' | 'material';
  active: boolean;
  disabled?: boolean;
}>();
const modelValue = defineModel<PurchaseOption | null>({ required: true });
const label = computed(
  () =>
    ({
      supplier: '供应商',
      material: '物料版本',
    })[props.kind],
);
const placeholder = computed(
  () =>
    ({
      supplier: '搜索供应商',
      material: '搜索物料名称或版本编码',
    })[props.kind],
);

const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<PurchaseOption>({
    active: () => props.active,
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
      }
    },
  });

function select(id: string | null): void {
  modelValue.value = items.value.find((item) => item.id === id) ?? null;
}
</script>
