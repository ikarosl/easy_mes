<template>
  <InventoryDrawer
    kind="material"
    :location="target"
    :revision="revision + batchRevision"
    @batch-saved="batchRevision += 1"
    @open-batch="openBatch"
    @change-batch-view="batchView = $event"
    @open-order="openOrder"
    @change-material-view="changeMaterialView"
    @close="close"
  />
</template>

<script setup lang="ts">
import type { InventoryDirection } from '@mes/contracts/inventory';
import { computed, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import InventoryDrawer from './InventoryDrawer.vue';
import {
  inventoryOrderLocation,
  type BatchView,
  type MaterialStockSelection,
  type MaterialStockView,
  type OrderLocation,
} from './inventory-navigation';

withDefaults(defineProps<{ revision?: number }>(), { revision: 0 });
const selection = defineModel<MaterialStockSelection | undefined>('location', { required: true });
const route = useRoute();
const router = useRouter();
const batchId = shallowRef<string>();
const batchView = shallowRef<BatchView>('transactions');
const batchRevision = shallowRef(0);
const target = computed(() =>
  selection.value
    ? { ...selection.value, batchId: batchId.value, batchView: batchView.value }
    : undefined,
);

watch(
  () => selection.value?.materialId,
  () => (batchId.value = undefined),
);

function openBatch(id: string, view: BatchView): void {
  batchId.value = id;
  batchView.value = view;
}

function changeMaterialView(materialView: MaterialStockView): void {
  if (selection.value) selection.value = { ...selection.value, materialView };
}

function openOrder(direction: InventoryDirection, order: OrderLocation): void {
  void router.push({
    ...inventoryOrderLocation('material', direction, order),
    state: { inventoryParent: route.fullPath },
  });
}

function close(): void {
  if (batchId.value) batchId.value = undefined;
  else selection.value = undefined;
}
</script>
