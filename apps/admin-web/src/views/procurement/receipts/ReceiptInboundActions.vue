<template>
  <RouterLink
    v-if="!voided && auth.hasPermission(purchaseInboundPermissions.create)"
    :to="{
      ...inventoryLocation('material', 'inbound', { createFromReceiptLineId: receiptLineId }),
      state: { inventoryParent: route.fullPath },
    }"
    class="receipt-inbound-action"
    aria-label="办理采购入库"
    >{{ compact ? '入库' : '办理采购入库' }}</RouterLink
  >
</template>

<script setup lang="ts">
import { purchaseInboundPermissions } from '@mes/contracts/inventory';
import { RouterLink, useRoute } from 'vue-router';
import { useAuthStore } from '../../../stores/auth';
import { inventoryLocation } from '../../inventory/inventory-navigation';

defineProps<{ receiptLineId: string; voided: boolean; compact?: boolean }>();
const auth = useAuthStore();
const route = useRoute();
</script>

<style scoped>
.receipt-inbound-action {
  color: var(--el-color-primary);
}
</style>
