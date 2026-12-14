<template>
  <span
    v-if="line.inboundOrderCount === 0"
    class="muted"
    >暂无入库单</span
  >
  <RouterLink
    v-else-if="line.singleInboundOrderNo"
    :to="location(line.singleInboundOrderNo)"
    class="order-link"
    >{{ line.singleInboundOrderNo }}</RouterLink
  >
  <RelatedRecordsPopover
    v-else-if="line.inboundOrderCount"
    :key="line.id"
    :label="line.inboundOrderCount + ' 张入库单'"
    :load-page="loadPage"
    :to="(order) => location(order.orderNo)"
    :all-to="location()"
    :item-label="(order) => order.orderNo"
  >
    <template #value="{ item }">
      <span v-if="item.matchedReceiptQuantity !== undefined"
        >{{ formatInventoryQuantity(item.matchedReceiptQuantity) }} {{ line.unit }}</span
      >
    </template>
    <template #default="{ item }">
      <div class="meta">
        <span>{{ formatInventoryTime(item.createdAt) }}</span>
        <span>{{ orderStatusMeta(item.status).label }}</span>
      </div>
    </template>
  </RelatedRecordsPopover>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';
import type { ReceiptLineDto } from '../../../api/generated/api.schemas';
import { listInventoryOrders } from '../../../api/generated/inventory';
import RelatedRecordsPopover from '../../../components/RelatedRecordsPopover.vue';
import { inventoryLocation } from '../../inventory/inventory-navigation';
import {
  formatInventoryQuantity,
  formatInventoryTime,
  orderStatusMeta,
} from '../../inventory/inventory-presentation';

const props = defineProps<{ line: ReceiptLineDto; receiptNo: string }>();

function location(orderNo?: string) {
  return {
    ...inventoryLocation('material', 'inbound', {
      orderNo,
      receiptNo: props.receiptNo,
      receiptLineId: props.line.id,
    }),
    state: { fromReceipt: true },
  };
}

async function loadPage(page: number, pageSize: number, signal: AbortSignal) {
  const { data } = await listInventoryOrders(
    'inbound',
    {
      kind: 'material',
      procurementReceiptLineId: props.line.id,
      page,
      pageSize,
    },
    { signal, skipErrorHandling: true },
  );
  return data;
}
</script>

<style scoped>
.order-link {
  color: var(--el-color-primary);
  font-size: var(--el-font-size-small);
  font-weight: normal;
}
.muted,
.meta {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
.meta {
  display: flex;
  justify-content: space-between;
}
</style>
