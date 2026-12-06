<template>
  <InventoryDrawer
    kind="material"
    :location="target"
    :revision="revision"
    @open-batch="openBatch"
    @open-order="openOrder"
    @change-material-view="changeMaterialView"
    @change-trace="changeTrace"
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
  type MaterialStockSelection,
  type MaterialStockView,
  type OrderLocation,
  type StockLocation,
} from './inventory-navigation';

withDefaults(defineProps<{ revision?: number }>(), { revision: 0 });
const selection = defineModel<MaterialStockSelection | undefined>('location', { required: true });
const route = useRoute();
const router = useRouter();
const batch =
  shallowRef<Pick<StockLocation, 'batchId' | 'transactionId' | 'correctsTransactionId'>>();
const target = computed(() =>
  selection.value ? { ...selection.value, ...batch.value } : undefined,
);

watch(
  () => selection.value?.materialVariantId,
  () => (batch.value = undefined),
);

function openBatch(batchId: string): void {
  batch.value = { batchId };
}

function changeMaterialView(materialView: MaterialStockView): void {
  if (selection.value) selection.value = { ...selection.value, materialView };
}

function changeTrace(transactionId?: string, correctsTransactionId?: string): void {
  if (batch.value) batch.value = { ...batch.value, transactionId, correctsTransactionId };
}

function openOrder(direction: InventoryDirection, order: OrderLocation): void {
  void router.push({
    ...inventoryOrderLocation('material', direction, order),
    state: { inventoryParent: route.fullPath },
  });
}

function close(): void {
  if (batch.value) batch.value = undefined;
  else selection.value = undefined;
}
</script>
