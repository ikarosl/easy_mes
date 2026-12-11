<template>
  <div
    class="table-expanded-viewport expanded-order"
    v-loading="loading"
  >
    <InlineHint
      v-if="error"
      tone="danger"
    >
      {{ error }}
      <el-button
        link
        type="primary"
        @click="load"
        >重试</el-button
      >
    </InlineHint>
    <InventoryOrderDetails
      v-if="order"
      embedded
      browse
      :order="order"
      :filters="filters"
      :line-id="locatedLineId"
      @open-batch="(id, transactionId) => $emit('open-batch', id, transactionId)"
      @open-order="(direction, location) => $emit('open-order', direction, location)"
      @correct="$emit('correct', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import type { InventoryDirection } from '@mes/contracts/inventory';
import { computed, onActivated, ref, shallowRef, watch } from 'vue';
import type { InventoryOrderDetailDto, InventoryOrderDto } from '../../api/generated/api.schemas';
import { getInventoryOrder } from '../../api/generated/inventory';
import InlineHint from '../../components/InlineHint.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import {
  inventoryOrderPermissions,
  type InboundFilters,
  type OrderLocation,
} from './inventory-navigation';
import InventoryOrderDetails from './InventoryOrderDetails.vue';
import { inventoryReadError } from './use-inventory-list';

const props = defineProps<{
  row: InventoryOrderDto;
  refreshKey: number;
  filters: InboundFilters;
}>();
defineEmits<{
  'open-order': [direction: InventoryDirection, location: OrderLocation];
  'open-batch': [id: string, transactionId?: string];
  correct: [lineId: string];
}>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const order = shallowRef<InventoryOrderDetailDto>();
const loading = ref(false);
const error = ref('');
const reads = useLatestReadRequest(() => (loading.value = false));
const locatedLineId = computed(() => {
  const { orderNo, receiptLineId } = props.filters;
  if (!orderNo || !receiptLineId) return;
  return order.value?.lines.find((line) => line.procurementReceiptLineId === receiptLineId)?.id;
});

async function load(): Promise<void> {
  if (!reads.isActive()) return;
  const row = props.row;
  const read = reads.begin(
    () =>
      props.row.id === row.id &&
      props.row.version === row.version &&
      auth.sessionGeneration === generation &&
      auth.hasPermission(inventoryOrderPermissions(row.direction, row.sourceType).view),
  );
  loading.value = true;
  error.value = '';
  try {
    const { data } = await getInventoryOrder(row.direction, row.id, { signal: read.signal });
    if (!read.isCurrent()) return;
    if (
      data.id !== row.id ||
      data.kind !== row.kind ||
      data.direction !== row.direction ||
      data.sourceType !== row.sourceType
    ) {
      error.value = '单据与当前库存范围不符，请刷新列表。';
      return;
    }
    order.value = data;
  } catch (cause) {
    if (read.isCurrent()) error.value = inventoryReadError(cause, '入库明细未加载，请重试。');
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  [() => props.row.id, () => props.row.version, () => props.refreshKey],
  () => {
    order.value = undefined;
    void load();
  },
  { immediate: true },
);
onActivated(() => {
  if (!order.value && !loading.value && !error.value) void load();
});
</script>

<style scoped>
.expanded-order {
  min-height: 64px;
  padding: 0 12px 0 24px;
}
</style>
