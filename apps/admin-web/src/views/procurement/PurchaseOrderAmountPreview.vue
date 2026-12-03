<template>
  <div
    class="amount-preview"
    aria-live="polite"
  >
    <div :title="preview.error">
      {{ preview.amounts?.totalAmount ?? (preview.error ? '—' : '待定') }}
    </div>
    <small v-if="preview.amounts?.totalAmount != null">
      {{ Number(quantity) }} × {{ preview.amounts.taxExclusiveAmount }} × （1 +
      {{ preview.amounts.taxRatePercent }}%）
    </small>
  </div>
</template>

<script setup lang="ts">
import { calculatePurchaseLineAmount } from '@mes/utils/procurement-amount';
import { computed } from 'vue';
import type { PurchaseQuoteFields } from './purchase-order-form';

const props = defineProps<{
  quantity: string | number;
  quote: PurchaseQuoteFields;
}>();

const preview = computed(() => {
  if (String(props.quantity).trim() === '') return {};
  try {
    return {
      amounts: calculatePurchaseLineAmount({ plannedQuantity: props.quantity, ...props.quote }),
    };
  } catch (cause) {
    return { error: cause instanceof RangeError ? cause.message : '无法计算采购金额' };
  }
});
</script>

<style scoped>
.amount-preview {
  overflow-wrap: anywhere;
}

small {
  display: block;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}
</style>
