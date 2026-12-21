<template>
  <RouteDialog
    :model-value="recordsVisible"
    title="产出记录"
    width="min(1160px, calc(100% - 32px))"
    :before-close="requestClose"
  >
    <template #header="{ titleId, titleClass }">
      <div class="output-header">
        <h2
          :id="titleId"
          :class="titleClass"
        >
          产出记录
        </h2>
        <el-button
          v-if="canRegister"
          type="primary"
          :disabled="!!revoking"
          @click="registering = true"
          >登记产出</el-button
        >
      </div>
    </template>
    <ProductionOutputRecords
      kind="task"
      :owner="task"
      :visible="recordsVisible"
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
          <el-descriptions-item label="产品"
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
          只统计当前产品未撤销的产出。下方记录保留登记时的产品和数量，已入库的产出不能撤销。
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
  <ProductionOutputDialog
    v-if="registering"
    :visible="visible"
    :scope="scope"
    :task-id="task.id"
    :task="task"
    route-name="production-tasks"
    @close="registering = false"
  />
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
import { computed, ref, shallowRef } from 'vue';
import type { ProductionOutputRecordDto } from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useAuthStore } from '../../../stores/auth';
import ProductionOutputDialog from '../output/ProductionOutputDialog.vue';
import ProductionOutputRecords from '../output/ProductionOutputRecords.vue';
import RevokeOutputDialog from '../output/RevokeOutputDialog.vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionTaskItem } from './task-requests';

const props = defineProps<{
  task: ProductionTaskItem;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const canRegister = computed(
  () =>
    props.task.taskType === 'mass_production' &&
    props.task.status === 'doing' &&
    auth.hasPermission(productionOutputPermissions.confirm),
);
const registering = ref(false);
const recordsVisible = computed(() => props.visible && !registering.value);
const revoking = shallowRef<ProductionOutputRecordDto>();
function requestClose(): void {
  if (!registering.value && !revoking.value) emit('close');
}
</script>

<style scoped>
.output-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.output-header h2 {
  margin: 0;
  font-weight: normal;
}
.output-note {
  margin-top: 12px;
}
</style>
