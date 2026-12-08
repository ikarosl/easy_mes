<template>
  <InventoryListPanel
    :label="selectedOrder ? '工单内任务需求' : '未完成需求'"
    :loading="loading"
    :error="error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    :total-suffix="selectedOrder ? '项任务' : '条记录'"
    compact
    @refresh="refresh"
    @page-change="changePage"
    @page-size-change="changePageSize"
  >
    <template
      v-if="selectedOrder"
      #actions
    >
      <el-button
        link
        type="primary"
        @click="backToGroups"
        >返回工单汇总</el-button
      >
      <span class="selected-order">{{ selectedOrder.label }}</span>
    </template>
    <el-table
      v-loading="loading"
      :data="result?.items ?? []"
      :row-key="rowKey"
      :empty-text="error ? '未完成需求未加载' : '暂无未完成需求'"
    >
      <el-table-column
        :label="selectedOrder ? '任务' : '工单或独立任务'"
        min-width="145"
      >
        <template #default="{ row }">
          <template v-if="row.taskId">
            <RouterLink
              v-if="canViewTask"
              :to="{ name: 'production-tasks', query: { taskId: row.taskId } }"
              class="record-link"
              >{{ row.taskNo }}</RouterLink
            >
            <span v-else>{{ row.taskNo }}</span>
            <div
              v-if="!row.workOrderId"
              class="independent-task"
            >
              独立任务
            </div>
          </template>
          <template v-else>
            <RouterLink
              v-if="canViewWorkOrder && row.workOrderNo"
              :to="{ name: 'production-orders', query: { workOrderId: row.workOrderId } }"
              class="record-link"
              >{{ workOrderLabel(row) }}</RouterLink
            >
            <span v-else>{{ workOrderLabel(row) }}</span>
          </template>
        </template>
      </el-table-column>
      <el-table-column
        label="未完成需求"
        min-width="125"
        align="right"
      >
        <template #default="{ row }">
          {{ formatInventoryQuantity(row.outstandingQuantity) }} {{ unit }}
        </template>
      </el-table-column>
      <el-table-column
        v-if="!selectedOrder || showAllocations"
        label="操作"
        width="110"
        align="center"
      >
        <template #default="{ row }">
          <el-button
            v-if="!row.taskId && row.workOrderId"
            link
            type="primary"
            @click="openTasks(row)"
            >查看任务</el-button
          >
          <el-button
            v-else-if="showAllocations && row.taskId"
            link
            type="primary"
            @click="$emit('open-allocations', row.taskId, row.taskNo)"
            >查看分配</el-button
          >
        </template>
      </el-table-column>
    </el-table>
  </InventoryListPanel>
</template>

<script setup lang="ts">
import { taskPermissions, workOrderPermissions } from '@mes/contracts/production';
import { computed, shallowRef } from 'vue';
import { RouterLink } from 'vue-router';
import type { InventoryMaterialDemandDto } from '../../api/generated/api.schemas';
import { listInventoryMaterialDemands } from '../../api/generated/inventory';
import { useAuthStore } from '../../stores/auth';
import InventoryListPanel from './InventoryListPanel.vue';
import { formatInventoryQuantity } from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

const props = defineProps<{
  materialVariantId: string;
  unit: string;
  enabled: boolean;
  revision: number;
  showAllocations?: boolean;
}>();
const emit = defineEmits<{ refresh: []; 'open-allocations': [taskId: string, taskNo: string] }>();
const auth = useAuthStore();
const canViewTask = computed(() => auth.hasPermission(taskPermissions.view));
const canViewWorkOrder = computed(() => auth.hasPermission(workOrderPermissions.view));
const selectedOrder = shallowRef<{ id: string; label: string }>();
let groupsPage = 1;

const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => props.revision,
    enabled: () => props.enabled,
    async fetchPage(pagination, signal) {
      const { data } = await listInventoryMaterialDemands(
        props.materialVariantId,
        { ...pagination, workOrderId: selectedOrder.value?.id },
        { signal },
      );
      return data;
    },
  });

function rowKey(row: InventoryMaterialDemandDto): string {
  return row.taskId ? `task:${row.taskId}` : `work-order:${row.workOrderId}`;
}

function workOrderLabel(row: InventoryMaterialDemandDto): string {
  return row.workOrderNo ?? `工单 #${row.workOrderId}`;
}

function openTasks(row: InventoryMaterialDemandDto): void {
  if (!row.workOrderId) return;
  groupsPage = page.value;
  selectedOrder.value = { id: row.workOrderId, label: workOrderLabel(row) };
  result.value = undefined;
  changePage(1);
}

function backToGroups(): void {
  selectedOrder.value = undefined;
  result.value = undefined;
  changePage(groupsPage);
}

function refresh(): void {
  void load();
  emit('refresh');
}
</script>

<style scoped>
.record-link {
  color: var(--el-color-primary);
  text-decoration: none;
}
.record-link:hover,
.record-link:focus-visible {
  text-decoration: underline;
}
.independent-task,
.selected-order {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
</style>
