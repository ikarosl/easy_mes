<template>
  <span class="receipt-inbound-actions">
    <RouterLink
      v-if="canCreate"
      :to="location('create')"
      >办理采购入库</RouterLink
    >
    <RouterLink
      v-if="canView"
      :to="location('list')"
      >查看入库单</RouterLink
    >
  </span>
</template>

<script setup lang="ts">
import { purchaseInboundPermissions } from '@mes/contracts/inventory';
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAuthStore } from '../../../stores/auth';
import { purchaseInboundLocation } from '../../inventory/inventory-navigation';

const props = defineProps<{ receiptLineId: string; receiptNo: string; voided: boolean }>();
const auth = useAuthStore();
const route = useRoute();
const canView = computed(() => auth.hasPermission(purchaseInboundPermissions.view));
const canCreate = computed(
  () => !props.voided && auth.hasPermission(purchaseInboundPermissions.create),
);

function location(mode: 'create' | 'list') {
  const target = purchaseInboundLocation(props.receiptLineId, mode, props.receiptNo);
  return mode === 'create' ? { ...target, state: { inventoryParent: route.fullPath } } : target;
}
</script>

<style scoped>
.receipt-inbound-actions {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.receipt-inbound-actions a {
  color: var(--el-color-primary);
}
</style>
