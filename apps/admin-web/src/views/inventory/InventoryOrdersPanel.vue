<template>
  <InventoryListPanel
    v-model:keyword="keyword"
    :label="`${directionLabel}单`"
    keyword-label="关键字"
    placeholder="搜索单号、对象编码、名称或批号"
    :loading="loading"
    :error="error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    total-suffix="张单据"
    @search="search"
    @reset="reset"
    @refresh="load"
    @page-change="changePage"
    @page-size-change="changePageSize"
  >
    <template #filters>
      <el-form-item label="状态">
        <el-select
          v-model="status"
          clearable
          class="order-status-filter"
          placeholder="全部"
        >
          <el-option
            v-for="item in statuses"
            :key="item"
            :value="item"
            :label="orderStatusMeta(item).label"
          />
        </el-select>
      </el-form-item>
    </template>
    <template
      v-if="canCreate"
      #actions
    >
      <el-button
        type="primary"
        :icon="Plus"
        @click="localIntent = { mode: 'create' }"
        >新建其他{{ directionLabel }}单</el-button
      >
    </template>
    <el-table
      v-loading="loading"
      :data="result?.items ?? []"
      row-key="id"
      :empty-text="error ? '单据列表未加载' : '当前筛选下暂无单据'"
    >
      <el-table-column
        label="单号"
        min-width="162"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-order', direction, { id: row.id })"
            >{{ row.orderNo }}</el-button
          >
        </template>
      </el-table-column>
      <el-table-column
        label="状态"
        width="100"
      >
        <template #default="{ row }">
          <el-tag :type="orderStatusMeta(row.status).type">{{
            orderStatusMeta(row.status).label
          }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="明细"
        prop="lineCount"
        width="88"
        align="center"
      />
      <el-table-column
        label="办理原因"
        prop="reason"
        min-width="180"
        show-overflow-tooltip
      />
      <el-table-column
        label="制单时间"
        min-width="162"
      >
        <template #default="{ row }">{{ formatInventoryTime(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column
        :label="`确认${directionLabel}时间`"
        min-width="162"
      >
        <template #default="{ row }">{{ formatInventoryTime(row.confirmedAt) }}</template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="138"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="$emit('open-order', direction, { id: row.id })"
            >详情</el-button
          >
          <el-dropdown
            v-if="actions(row.status).length"
            trigger="click"
            @command="act($event, row.id)"
          >
            <el-button
              link
              type="primary"
              >办理</el-button
            >
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item
                  v-for="action in actions(row.status)"
                  :key="action"
                  :command="action"
                  >{{ actionLabel(action) }}</el-dropdown-item
                >
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </template>
      </el-table-column>
    </el-table>
  </InventoryListPanel>
  <InventoryOrderDialog
    ref="dialog"
    :kind="kind"
    :direction="direction"
    :intent="intent"
    :line-id="orderLocation?.lineId"
    @close="closeDialog"
    @done="completeAction"
    @act="act"
    @open-batch="
      (id, transactionId, correctsTransactionId) =>
        $emit('open-batch', id, transactionId, correctsTransactionId)
    "
    @open-correction="(target, source) => $emit('open-correction', target, source)"
  />
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import type {
  InventoryDirection,
  InventoryItemKind,
  InventoryOrderStatus,
} from '@mes/contracts/inventory';
import {
  computed,
  onActivated,
  onDeactivated,
  onScopeDispose,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import { listInventoryOrders } from '../../api/generated/inventory';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import InventoryListPanel from './InventoryListPanel.vue';
import InventoryOrderDialog from './InventoryOrderDialog.vue';
import {
  inventoryRouteNames,
  orderPermissions,
  type CorrectionLocation,
  type OrderLocation,
} from './inventory-navigation';
import {
  formatInventoryTime,
  inventoryDirectionLabels,
  orderStatusMeta,
  pendingOrderStatus,
} from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';
import {
  inventoryOrderActions,
  type InventoryOrderAction,
  type InventoryOrderIntent,
  type OrderCompletion,
} from './use-inventory-order-dialog';

const props = defineProps<{
  kind: InventoryItemKind;
  direction: InventoryDirection;
  orderLocation?: OrderLocation;
  correctionLocation?: CorrectionLocation;
}>();
const emit = defineEmits<{
  'open-order': [direction: InventoryDirection, location: OrderLocation];
  'open-batch': [id: string, transactionId?: string, correctsTransactionId?: string];
  'open-correction': [direction: InventoryDirection, source: CorrectionLocation];
  'close-location': [];
  'changed-balance': [];
  'created-correction': [direction: InventoryDirection, location: OrderLocation];
}>();
const auth = useAuthStore();
const direction = props.direction;
const directionLabel = inventoryDirectionLabels[direction];
const statuses = [pendingOrderStatus[direction], 'completed', 'cancelled'] as const;
const canCreate = computed(() => auth.hasPermission(orderPermissions[direction].create));
const active = ref(true);
const localIntent = shallowRef<InventoryOrderIntent>();
const completedCorrection = shallowRef<{ source: CorrectionLocation; id: string }>();
const intent = computed((): InventoryOrderIntent | undefined => {
  if (localIntent.value) return localIntent.value;
  if (props.correctionLocation && canCreate.value && !completedCorrection.value)
    return { mode: 'correction', source: props.correctionLocation };
  if (props.orderLocation) return { mode: 'detail', id: props.orderLocation.id };
});
const dialog = useTemplateRef('dialog');
const closeStatus = computed(() => dialog.value?.closeStatus ?? 'clean');
const unregisterCloseGuard = useTabsStore().registerCloseGuard(
  inventoryRouteNames[props.kind],
  () => closeStatus.value,
);

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

watch(closeStatus, (status) => {
  if (status === 'clean') window.removeEventListener('beforeunload', warnBeforeUnload);
  else window.addEventListener('beforeunload', warnBeforeUnload);
});
onScopeDispose(() => {
  unregisterCloseGuard();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
onActivated(() => (active.value = true));
onDeactivated(() => (active.value = false));

watch(
  [() => props.correctionLocation, completedCorrection, active],
  ([source, completed, isActive]) => {
    if (!completed || !isActive) return;
    if (
      !source ||
      completed.source.direction !== source.direction ||
      completed.source.orderId !== source.orderId ||
      completed.source.lineId !== source.lineId
    ) {
      completedCorrection.value = undefined;
    } else {
      emit('created-correction', direction, { id: completed.id });
    }
  },
);

const keyword = ref('');
const status = ref<InventoryOrderStatus | ''>('');
const revision = ref(0);
let filters: { keyword?: string; status?: InventoryOrderStatus } = {};
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => revision.value,
    async fetchPage(page, signal) {
      const { data } = await listInventoryOrders(
        direction,
        { ...page, ...filters, kind: props.kind },
        { signal },
      );
      return data;
    },
  });

function search(): void {
  filters = { keyword: keyword.value.trim() || undefined, status: status.value || undefined };
  changePage(1);
}

function reset(): void {
  keyword.value = '';
  status.value = '';
  search();
}

function actions(status: string): InventoryOrderAction[] {
  return inventoryOrderActions(direction, status, auth.hasPermission);
}

function actionLabel(action: InventoryOrderAction): string {
  if (action === 'confirm') return `确认${directionLabel}`;
  return action === 'edit' ? '编辑' : '取消';
}

function act(action: unknown, id: string): void {
  if (action === 'edit' || action === 'confirm' || action === 'cancel')
    localIntent.value = { mode: action, id };
}

function closeDialog(): void {
  if (localIntent.value) localIntent.value = undefined;
  else emit('close-location');
}

function completeAction({ mode, id }: OrderCompletion): void {
  revision.value += 1;
  if (mode === 'confirm') emit('changed-balance');
  if (mode === 'correction' && props.correctionLocation) {
    completedCorrection.value = { source: props.correctionLocation, id };
  } else {
    localIntent.value = undefined;
  }
}
</script>

<style scoped>
.order-status-filter {
  width: 132px;
}
.el-dropdown {
  margin-left: 12px;
  vertical-align: middle;
}
</style>
