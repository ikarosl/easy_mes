<template>
  <el-table
    :data="order.lines"
    :row-class-name="rowClass"
    row-key="id"
    empty-text="没有采购明细"
    size="small"
    border
  >
    <el-table-column
      label="物料与版本"
      min-width="190"
    >
      <template #default="{ row }">
        <strong :id="lineAnchor(row.id)">{{ row.materialName || row.materialCode }}</strong>
        <div>{{ row.variantCode }}</div>
      </template>
    </el-table-column>
    <el-table-column
      label="计划量"
      width="95"
      align="right"
    >
      <template #default="{ row }">{{ row.plannedQuantity }} {{ row.unit }}</template>
    </el-table-column>
    <el-table-column
      label="无税 / 含税单价"
      min-width="122"
      align="right"
    >
      <template #default="{ row }">
        <div>{{ row.taxExclusiveAmount ?? '—' }} / {{ row.taxInclusiveAmount ?? '—' }}</div>
        <div class="muted">税率 {{ Number(row.taxRatePercent) }}%</div>
      </template>
    </el-table-column>
    <el-table-column
      label="计划含税总额"
      min-width="112"
      align="right"
    >
      <template #default="{ row }">
        <div>{{ row.totalAmount ?? '待定' }}</div>
        <div
          v-if="row.totalAmountSource"
          class="muted"
        >
          {{ row.totalAmountSource === 'manual' ? '手填' : '计算' }}
        </div>
      </template>
    </el-table-column>
    <el-table-column
      label="累计到货 / 免收费"
      min-width="130"
      align="right"
    >
      <template #default="{ row }">
        <template v-if="row.status === 'open' || row.status === 'closed'">
          <div>{{ row.receivedQuantity }} / {{ row.giftQuantity }} {{ row.unit }}</div>
          <RouterLink
            v-if="canViewReceipts"
            :to="{ name: 'procurement-receipts', query: { purchaseOrderLineId: row.id } }"
            class="receipt-history-link"
            >到货记录</RouterLink
          >
        </template>
        <template v-else>—</template>
      </template>
    </el-table-column>
    <el-table-column
      label="计价量 / 累计货款"
      min-width="140"
      align="right"
    >
      <template #default="{ row }">
        <template v-if="row.status === 'open' || row.status === 'closed'">
          <div>{{ row.billableQuantity ?? '—' }} / {{ billingLabel(row) }}</div>
          <div
            v-if="row.pricingStatus === 'confirmed'"
            class="muted"
          >
            计价约定已确认
          </div>
          <div
            v-if="row.pricingNote"
            class="muted"
          >
            {{ row.pricingNote }}
          </div>
        </template>
        <template v-else>—</template>
      </template>
    </el-table-column>
    <el-table-column
      label="余量换单来源"
      min-width="130"
    >
      <template #default="{ row }">
        <el-button
          v-if="row.originOrderId && row.originOrderLineId"
          link
          type="primary"
          @click="emit('origin', row.originOrderId, row.originOrderLineId)"
        >
          {{ row.originPurchaseNo }}
        </el-button>
        <span v-else>—</span>
      </template>
    </el-table-column>
    <el-table-column
      label="状态"
      width="95"
    >
      <template #default="{ row }"
        ><el-tag size="small">{{ statusLabel(row) }}</el-tag></template
      >
    </el-table-column>
    <el-table-column
      v-if="canClose || canPrice || canCreate"
      label="行操作"
      min-width="148"
    >
      <template #default="{ row }">
        <div class="line-actions">
          <el-button
            v-if="canClose && row.status === 'open'"
            type="primary"
            link
            @click="emit('action', 'close-line', row)"
          >
            结束
          </el-button>
          <el-button
            v-if="canClose && row.status === 'closed'"
            type="primary"
            link
            @click="emit('action', 'reopen-line', row)"
          >
            恢复
          </el-button>
          <el-button
            v-if="canCreate && row.status === 'closed'"
            type="primary"
            link
            @click="emit('renew', row)"
          >
            余量换单
          </el-button>
          <el-button
            v-if="canPrice && (row.status === 'open' || row.status === 'closed')"
            type="primary"
            link
            @click="emit('action', 'update-pricing', row)"
          >
            计价约定
          </el-button>
        </div>
      </template>
    </el-table-column>
  </el-table>
</template>

<script setup lang="ts">
import { purchaseLineStatusLabels, receiptPermissions } from '@mes/contracts/procurement';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import type { PurchaseDetailDto, PurchaseLineDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';

const props = defineProps<{
  order: PurchaseDetailDto;
  canClose: boolean;
  canPrice: boolean;
  canCreate: boolean;
  focusLineId?: string;
  anchorPrefix: string;
}>();

const emit = defineEmits<{
  action: [action: 'close-line' | 'reopen-line' | 'update-pricing', line: PurchaseLineDto];
  origin: [orderId: string, lineId: string];
  renew: [line: PurchaseLineDto];
}>();
const auth = useAuthStore();
const canViewReceipts = computed(() => auth.hasPermission(receiptPermissions.view));

function statusLabel(row: PurchaseLineDto): string {
  return purchaseLineStatusLabels[row.status];
}

function rowClass({ row }: { row: PurchaseLineDto }): string {
  return row.id === props.focusLineId ? 'focused-purchase-line' : '';
}

function lineAnchor(id: string): string {
  return `${props.anchorPrefix}-purchase-line-${id}`;
}

function billingLabel(row: PurchaseLineDto): string {
  switch (row.billingStatus) {
    case 'calculated':
      return row.billableAmount ?? '—';
    case 'quantity_mismatch':
      return '免收费数超过到货，请核对';
    case 'pending':
      return '待确认';
    case 'unpriced':
      return '待定';
  }
}
</script>

<style scoped>
.muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.receipt-history-link {
  color: var(--el-color-primary);
}

.line-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 9px;
}

.line-actions :deep(.el-button + .el-button) {
  margin-inline-start: 0;
}

:deep(.focused-purchase-line) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
