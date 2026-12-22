<template>
  <el-descriptions
    v-if="draft.shipment?.original && draft.shipment.task"
    class="saved-shipment"
    :column="2"
    border
  >
    <el-descriptions-item label="生产任务">
      {{ taskLabel(draft.shipment.task) }}
    </el-descriptions-item>
    <el-descriptions-item label="发货单">
      {{ draft.shipment.original.shipmentNo ?? '待关联' }}
      <span v-if="draft.shipment.original.shipmentId">
        · 发货数量 {{ formatInventoryQuantity(draft.shipment.original.quantity) }}
        {{ draft.shipment.original.unit }}
      </span>
    </el-descriptions-item>
  </el-descriptions>
  <div
    v-else
    class="shipment-fields"
  >
    <el-form-item
      label="生产任务"
      required
      :error="showErrors && !draft.shipment?.task ? '请选择生产任务。' : undefined"
    >
      <RemoteSearchSelect
        :model-value="draft.shipment?.task?.taskId ?? null"
        :options="taskOptions"
        :loading="tasks.loading.value"
        :error="tasks.failed.value"
        :has-more="tasks.hasMore.value"
        :selected-label="draft.shipment?.task ? taskLabel(draft.shipment.task) : undefined"
        placeholder="搜索任务号"
        paginated
        @update:model-value="selectTask"
        @open="tasks.open"
        @search="tasks.search"
        @refresh="tasks.refresh"
        @load-more="tasks.loadMore"
      />
    </el-form-item>
    <ShipmentOptionField
      v-if="draft.shipment?.task && auth.hasPermission(shipmentPermissions.link)"
      :key="draft.shipment.task.taskId"
      v-model="draft.shipment.record"
      :task-id="draft.shipment.task.taskId"
      :product-id="draft.shipment.task.productId"
      :quantity="total"
      :show-errors="showErrors"
      :active="active"
    />
  </div>
</template>

<script setup lang="ts">
import { shipmentPermissions } from '@mes/contracts/inventory';
import { computed } from 'vue';
import { listShipmentTaskOptions } from '../../api/generated/inventory';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { useAuthStore } from '../../stores/auth';
import { RouteMessageBox } from '../../utils/route-message-box';
import { newInventoryLine, type InventoryDraft, type ShipmentDraftTask } from './inventory-draft';
import { formatInventoryQuantity } from './inventory-presentation';
import ShipmentOptionField from './ShipmentOptionField.vue';

const props = defineProps<{ active: boolean; showErrors: boolean; total: number }>();
const draft = defineModel<InventoryDraft>({ required: true });
const auth = useAuthStore();
const tasks = usePagedSearchOptions({
  active: () => props.active,
  async fetchPage({ keyword, ...page }, signal) {
    const { data } = await listShipmentTaskOptions(
      { taskNo: keyword, ...page },
      { signal, skipErrorHandling: true },
    );
    return { ...data, items: data.items.map((task) => ({ ...task, id: task.taskId })) };
  },
});
const taskOptions = computed(() =>
  tasks.items.value.map((task) => ({ value: task.id, label: taskLabel(task) })),
);

function taskLabel(task: ShipmentDraftTask) {
  return [task.taskNo, task.productCode, task.productName].join(' · ');
}

async function selectTask(id: string | null): Promise<void> {
  if (!props.active || id === draft.value.shipment?.task?.taskId) return;
  const task = tasks.items.value.find((item) => item.taskId === id);
  if (id && !task) return;
  if (
    draft.value.shipment?.record ||
    draft.value.lines.some((line) => line.batch || line.remark || line.quantity !== 1)
  ) {
    const discard = await RouteMessageBox.confirm(
      '切换任务将清除本单已选的发货单和出库明细。',
      '切换生产任务',
      { type: 'warning', confirmButtonText: '切换任务', cancelButtonText: '保留当前任务' },
    ).then(
      () => true,
      () => false,
    );
    if (!discard || !props.active) return;
  }
  draft.value = { ...draft.value, shipment: { task }, lines: [newInventoryLine('outbound')] };
}
</script>

<style scoped>
.saved-shipment {
  margin-bottom: 16px;
}
.shipment-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  column-gap: 16px;
}
.shipment-fields :deep(.el-form-item) {
  min-width: 0;
}
</style>
