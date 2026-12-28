<template>
  <el-descriptions
    :column="2"
    border
    size="small"
  >
    <el-descriptions-item label="累计实收">
      {{ formatInventoryQuantity(result.purchasePrice.cumulativeInboundQuantity) }} {{ unit }}
    </el-descriptions-item>
    <el-descriptions-item label="关联批次累计入库量">
      {{ formatInventoryQuantity(result.linkedBatchInboundQuantity) }} {{ unit }}
    </el-descriptions-item>
    <el-descriptions-item label="差额（批次累计入库量减实收）">
      {{ positive ? '+' : '' }}{{ formatInventoryQuantity(result.quantityDifference) }} {{ unit }}
    </el-descriptions-item>
    <el-descriptions-item label="当前采购推算价">
      {{ purchaseStockPriceLabel(result.purchasePrice) }}
    </el-descriptions-item>
  </el-descriptions>
  <InlineHint
    v-if="result.quantityDifference !== '0'"
    tone="warning"
  >
    关联批次累计入库量与该采购行累计实收有差额。
  </InlineHint>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PurchaseLineInventoryReconciliationDto } from '../../api/generated/api.schemas';
import InlineHint from '../../components/InlineHint.vue';
import { purchaseStockPriceLabel } from './batch-pricing-presentation';
import { formatInventoryQuantity } from './inventory-presentation';

const props = defineProps<{
  result: Pick<
    PurchaseLineInventoryReconciliationDto,
    'purchasePrice' | 'linkedBatchInboundQuantity' | 'quantityDifference'
  >;
}>();
const unit = computed(() => props.result.purchasePrice.unit);
const positive = computed(() => BigInt(props.result.quantityDifference) > 0n);
</script>
