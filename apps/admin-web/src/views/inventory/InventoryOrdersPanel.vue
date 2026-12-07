<template>
  <InventoryListPanel
    v-model:keyword="keyword"
    :label="`${directionLabel}单`"
    :keyword-label="canView ? '关键字' : undefined"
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
    <template
      v-if="canView"
      #filters
    >
      <el-form-item
        v-if="viewableSources.length > 1 && !receiptLineId"
        label="业务类型"
      >
        <el-select
          v-model="sourceTypeFilter"
          clearable
          class="order-status-filter"
          placeholder="全部"
        >
          <el-option
            v-for="source in viewableSources"
            :key="source"
            :value="source"
            :label="inventoryOrderTypeLabel(direction, source)"
          />
        </el-select>
      </el-form-item>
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
    <template #actions>
      <el-button
        v-if="canCreatePurchase"
        type="primary"
        :icon="Plus"
        @click="localIntent = { mode: 'create', sourceType: 'purchase' }"
        >新建采购入库单</el-button
      >
      <el-button
        v-if="canCreateProduction"
        :type="canCreatePurchase ? undefined : 'primary'"
        :icon="Plus"
        @click="localIntent = { mode: 'create', sourceType: productionSource }"
        >新建{{ inventoryOrderTypeLabel(direction, productionSource) }}单</el-button
      >
      <el-button
        v-if="canCreate"
        :type="canCreatePurchase || canCreateProduction ? undefined : 'primary'"
        :icon="Plus"
        @click="localIntent = { mode: 'create' }"
        >新建其他{{ directionLabel }}单</el-button
      >
      <el-tag
        v-if="receiptLineId"
        closable
        @close="$emit('clear-receipt-filter')"
        >{{ receiptNo ? `到货单 ${receiptNo} · 所选行` : '所选到货行' }}</el-tag
      >
    </template>
    <el-table
      v-if="canView"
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
            @click="openOrder(row)"
            >{{ row.orderNo }}</el-button
          >
        </template>
      </el-table-column>
      <el-table-column
        v-if="kind === 'material'"
        label="业务类型"
        width="112"
      >
        <template #default="{ row }">{{
          inventoryOrderTypeLabel(direction, row.sourceType)
        }}</template>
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
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.reason || '—' }}</template>
      </el-table-column>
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
            @click="openOrder(row)"
            >详情</el-button
          >
          <el-dropdown
            v-if="actions(row.status, row.sourceType).length"
            trigger="click"
            @command="act($event, row.id, row.sourceType)"
          >
            <el-button
              link
              type="primary"
              >办理</el-button
            >
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item
                  v-for="action in actions(row.status, row.sourceType)"
                  :key="action"
                  :command="action"
                  >{{ actionLabel(action, row.sourceType) }}</el-dropdown-item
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
    @open-order="(target, location) => $emit('open-order', target, location)"
    @open-batch="
      (id, transactionId, correctsTransactionId) =>
        $emit('open-batch', id, transactionId, correctsTransactionId)
    "
    @open-correction="(target, source) => $emit('open-correction', target, source)"
  />
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import {
  isProductionStockSource,
  purchaseInboundPermissions,
  type InventoryDirection,
  type InventoryItemKind,
  type InventoryOrderStatus,
  type InventorySourceType,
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
import type { InventoryOrderDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import InventoryListPanel from './InventoryListPanel.vue';
import InventoryOrderDialog from './InventoryOrderDialog.vue';
import {
  inventoryRouteNames,
  inventoryOrderPermissions,
  inventoryOrderSources,
  orderPermissions,
  type CorrectionLocation,
  type OrderLocation,
} from './inventory-navigation';
import {
  formatInventoryTime,
  inventoryDirectionLabels,
  inventoryOrderConfirmLabel,
  inventoryOrderTypeLabel,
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
  createFromReceiptLineId?: string;
  receiptLineId?: string;
  receiptNo?: string;
}>();
const emit = defineEmits<{
  'open-order': [direction: InventoryDirection, location: OrderLocation];
  'open-batch': [id: string, transactionId?: string, correctsTransactionId?: string];
  'open-correction': [direction: InventoryDirection, source: CorrectionLocation];
  'close-location': [];
  'changed-balance': [];
  'created-correction': [direction: InventoryDirection, location: OrderLocation];
  'created-purchase-inbound': [location: OrderLocation];
  'clear-receipt-filter': [];
}>();
const auth = useAuthStore();
const direction = props.direction;
const directionLabel = inventoryDirectionLabels[direction];
const isMaterialInbound = props.kind === 'material' && direction === 'inbound';
const productionSource = direction === 'inbound' ? 'production_return' : 'production_issue';
const statuses = [pendingOrderStatus[direction], 'completed', 'cancelled'] as const;
const canViewOther = computed(() => auth.hasPermission(orderPermissions[direction].view));
const viewableSources = computed(() =>
  inventoryOrderSources(props.kind).filter((source) =>
    auth.hasPermission(inventoryOrderPermissions(direction, source).view),
  ),
);
const canView = computed(() => viewableSources.value.length > 0);
const canCreate = computed(
  () => canViewOther.value && auth.hasPermission(orderPermissions[direction].create),
);
const canCreatePurchase = computed(
  () => isMaterialInbound && auth.hasPermission(purchaseInboundPermissions.create),
);
const canCreateProduction = computed(
  () =>
    props.kind === 'material' &&
    auth.hasPermission(inventoryOrderPermissions(direction, productionSource).create),
);
const active = ref(true);
const localIntent = shallowRef<InventoryOrderIntent>();
const completedCorrection = shallowRef<{ source: CorrectionLocation; id: string }>();
const completedPurchase = shallowRef<{ receiptLineId: string; id: string }>();
const intent = computed((): InventoryOrderIntent | undefined => {
  if (localIntent.value) return localIntent.value;
  if (props.correctionLocation && !completedCorrection.value) {
    const permissions = inventoryOrderPermissions(direction, props.correctionLocation.sourceType);
    if (auth.hasPermission(permissions.create)) {
      return { mode: 'correction', source: props.correctionLocation };
    }
  }
  if (props.orderLocation) return { mode: 'detail', ...props.orderLocation };
  if (props.createFromReceiptLineId && canCreatePurchase.value && !completedPurchase.value) {
    return { mode: 'create', sourceType: 'purchase', receiptLineId: props.createFromReceiptLineId };
  }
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
  [() => props.createFromReceiptLineId, completedPurchase, active],
  ([receiptLineId, completed, isActive]) => {
    if (!completed) return;
    if (receiptLineId !== completed.receiptLineId) completedPurchase.value = undefined;
    else if (isActive)
      emit('created-purchase-inbound', { id: completed.id, sourceType: 'purchase' });
  },
);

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
      emit('created-correction', direction, { id: completed.id, sourceType: source.sourceType });
    }
  },
);

const keyword = ref('');
const status = ref<InventoryOrderStatus | ''>('');
const sourceTypeFilter = ref<InventorySourceType | ''>('');
const revision = ref(0);
let filters: {
  keyword?: string;
  status?: InventoryOrderStatus;
  sourceType?: InventorySourceType;
} = {};
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    enabled: () => canView.value,
    revision: () => revision.value,
    async fetchPage(page, signal) {
      const { data } = await listInventoryOrders(
        direction,
        {
          ...page,
          ...filters,
          kind: props.kind,
          sourceType: props.receiptLineId ? 'purchase' : filters.sourceType,
          procurementReceiptLineId: props.receiptLineId,
        },
        { signal },
      );
      return data;
    },
  });
watch(
  () => props.receiptLineId,
  () => {
    keyword.value = '';
    status.value = '';
    sourceTypeFilter.value = '';
    filters = {};
    page.value = 1;
    result.value = undefined;
    revision.value += 1;
  },
);

function search(): void {
  filters = {
    keyword: keyword.value.trim() || undefined,
    status: status.value || undefined,
    sourceType: sourceTypeFilter.value || undefined,
  };
  changePage(1);
}

function reset(): void {
  keyword.value = '';
  status.value = '';
  sourceTypeFilter.value = '';
  if (props.receiptLineId) {
    emit('clear-receipt-filter');
  } else {
    search();
  }
}

function openOrder(row: InventoryOrderDto): void {
  emit('open-order', direction, { id: row.id, sourceType: row.sourceType });
}

function actions(status: string, sourceType: InventorySourceType): InventoryOrderAction[] {
  return inventoryOrderActions(direction, status, auth.hasPermission, sourceType);
}

function actionLabel(action: InventoryOrderAction, sourceType: InventorySourceType): string {
  if (action === 'confirm') return inventoryOrderConfirmLabel(direction, sourceType);
  return action === 'edit' ? '编辑' : '取消';
}

function act(action: unknown, id: string, sourceType: InventorySourceType): void {
  if (action === 'edit' || action === 'confirm' || action === 'cancel')
    localIntent.value = { mode: action, id, sourceType };
}

function closeDialog(): void {
  if (localIntent.value) localIntent.value = undefined;
  else emit('close-location');
}

function completeAction({ mode, id, sourceType }: OrderCompletion): void {
  revision.value += 1;
  if (mode === 'confirm') emit('changed-balance');
  if (mode === 'correction' && props.correctionLocation) {
    completedCorrection.value = { source: props.correctionLocation, id };
  } else {
    localIntent.value = undefined;
    if (mode === 'create' && sourceType === 'purchase') {
      if (props.createFromReceiptLineId) {
        completedPurchase.value = { receiptLineId: props.createFromReceiptLineId, id };
      } else if (active.value) {
        emit('created-purchase-inbound', { id, sourceType });
      }
    } else if (
      mode === 'create' &&
      sourceType &&
      isProductionStockSource(sourceType) &&
      active.value
    ) {
      emit('open-order', direction, { id, sourceType });
    }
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
