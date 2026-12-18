<template>
  <RouteDialog
    :model-value="visible"
    title="产出与成品入库"
    width="min(1160px, calc(100% - 32px))"
    :before-close="requestClose"
  >
    <ProductionOutputRecords
      kind="task"
      :owner="task"
      :visible="visible"
      :scope="scope"
      :can-revoke="auth.hasPermission(productionOutputPermissions.revoke)"
      @revoke="revoking = $event"
    >
      <template #summary="{ summary }">
        <el-descriptions
          :column="2"
          border
        >
          <el-descriptions-item label="任务号">
            <strong>{{ task.taskNo }}</strong>
          </el-descriptions-item>
          <el-descriptions-item label="成品"
            >{{ task.productCode }} / {{ task.productName }}</el-descriptions-item
          >
          <el-descriptions-item label="订单数量">{{
            formatQuantity(task.plannedQuantity, task.unit)
          }}</el-descriptions-item>
          <el-descriptions-item label="已确认产出">
            {{ formatQuantity(summary.availableQuantity, task.unit) }}（{{
              summary.confirmedOutputCount
            }}
            笔）
          </el-descriptions-item>
          <el-descriptions-item label="已入库">{{
            formatQuantity(summary.inboundQuantity, task.unit)
          }}</el-descriptions-item>
          <el-descriptions-item label="待入库">{{
            formatQuantity(summary.pendingInboundQuantity, task.unit)
          }}</el-descriptions-item>
        </el-descriptions>
        <InlineHint class="output-note">
          只统计当前成品未撤销的产出。下方记录保留登记时的成品和数量，已入库的产出不能撤销。
        </InlineHint>
      </template>
    </ProductionOutputRecords>
    <template #footer>
      <el-button
        :disabled="!!revoking"
        @click="requestClose"
        >关闭</el-button
      >
    </template>
  </RouteDialog>
  <RevokeOutputDialog
    v-if="revoking"
    :visible="visible"
    :scope="scope"
    :record="revoking"
    @close="revoking = undefined"
  />
</template>

<script setup lang="ts">
import { productionOutputPermissions } from '@mes/contracts/production';
import { shallowRef } from 'vue';
import type { ProductionOutputRecordDto } from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useAuthStore } from '../../../stores/auth';
import ProductionOutputRecords from '../output/ProductionOutputRecords.vue';
import RevokeOutputDialog from '../output/RevokeOutputDialog.vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionTaskItem } from './task-requests';

defineProps<{
  task: ProductionTaskItem;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const revoking = shallowRef<ProductionOutputRecordDto>();
function requestClose(): void {
  if (!revoking.value) emit('close');
}
</script>

<style scoped>
.output-note {
  margin-top: 12px;
}
</style>
