<template>
  <InventoryListPanel
    v-model:keyword="keyword"
    :label="`${directionLabel}单`"
    :keyword-label="canView ? '关键字' : undefined"
    :compact-filters="isMaterialInbound"
    placeholder="单号、对象编码、名称或批号"
    :loading="loading"
    :error="error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    total-suffix="张单据"
    @search="search"
    @reset="reset"
    @refresh="refreshOrders"
    @page-change="changePage"
    @page-size-change="changePageSize"
  >
    <template
      v-if="canView"
      #filters
    >
      <el-form-item
        v-if="isMaterialInbound"
        label="入库单号"
      >
        <el-input
          v-model="orderNo"
          clearable
          maxlength="100"
          placeholder="完整入库单号"
          @clear="search"
        />
      </el-form-item>
      <template
        v-if="
          isMaterialInbound &&
          (viewableSources.includes('purchase') || viewableSources.includes('other'))
        "
      >
        <el-form-item
          label="采购行 ID"
          :error="purchaseLineError"
        >
          <el-input
            v-model="purchaseOrderLineId"
            clearable
            inputmode="numeric"
            placeholder="采购明细 ID"
            @input="purchaseLineError = ''"
            @clear="search"
          />
        </el-form-item>
        <el-form-item label="到货单号">
          <el-input
            v-model="receiptNo"
            clearable
            maxlength="100"
            placeholder="完整到货单号"
            @clear="search"
          />
        </el-form-item>
        <el-form-item
          label="到货行 ID"
          :error="receiptLineError"
        >
          <el-input
            v-model="receiptLineId"
            clearable
            inputmode="numeric"
            placeholder="到货明细 ID"
            @input="receiptLineError = ''"
            @clear="search"
          />
        </el-form-item>
      </template>
      <el-form-item
        v-if="viewableSources.length > 1"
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
        v-if="canViewOutput"
        type="primary"
        @click="showOutputs = true"
        >产出入库</el-button
      >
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
        :type="canViewOutput || canCreatePurchase || canCreateProduction ? undefined : 'primary'"
        :icon="Plus"
        @click="localIntent = { mode: 'create' }"
        >新建其他{{ directionLabel }}单</el-button
      >
    </template>
    <TableStickyScrollbar
      v-if="canView"
      :table="ordersTable ?? undefined"
      share-expanded-scroll
      :aria-label="`${directionLabel}单横向滚动`"
    >
      <el-table
        ref="ordersTable"
        :expand-row-keys="expandedKeys"
        @expand-change="updateExpanded"
        v-loading="loading"
        :data="result?.items ?? []"
        row-key="id"
        :empty-text="error ? '单据列表未加载' : '当前筛选下暂无单据'"
      >
        <el-table-column
          v-if="direction === 'inbound'"
          type="expand"
          width="46"
        >
          <template #default="{ row }">
            <InventoryExpandedOrder
              :row="row"
              :filters="appliedSource"
              :refresh-key="refreshKey"
              @open-order="(target, location) => $emit('open-order', target, location)"
              @open-batch="(id, transactionId) => $emit('open-batch', id, transactionId)"
              @correct="correctLine(row, $event)"
            />
          </template>
        </el-table-column>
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
          v-if="kind === 'material' || canViewOutput"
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
          v-if="direction === 'outbound' || result?.items.some((item) => item.reason)"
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
          :width="direction === 'inbound' ? 160 : 138"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              v-if="
                direction === 'inbound' && actions(row.status, row.sourceType).includes('confirm')
              "
              link
              type="primary"
              @click="act('confirm', row.id, row.sourceType)"
              >确认入库</el-button
            >
            <el-button
              v-else
              link
              type="primary"
              @click="openOrder(row)"
              >详情</el-button
            >
            <el-dropdown
              v-if="menuActions(row).length"
              trigger="click"
              @command="act($event, row.id, row.sourceType)"
            >
              <el-button
                link
                type="primary"
                >{{ direction === 'inbound' ? '更多' : '办理' }}</el-button
              >
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    v-for="action in menuActions(row)"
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
    </TableStickyScrollbar>
  </InventoryListPanel>
  <OutputInboundDialog
    v-if="showOutputs && canViewOutput"
    ref="outputDialog"
    :active="active && !intent"
    @close="showOutputs = false"
    @confirmed="completeOutputInbound"
  />
  <InventoryOrderDialog
    ref="dialog"
    :kind="kind"
    :direction="direction"
    :intent="intent"
    :direct-correction-id="localIntent?.mode === 'detail' ? localIntent.correctionId : undefined"
    :line-id="orderLocation?.lineId"
    :show-corrections="orderLocation?.showCorrections"
    @close="closeDialog"
    @done="completeAction"
    @act="act"
    @open-order="(target, location) => $emit('open-order', target, location)"
    @open-batch="(id, transactionId) => $emit('open-batch', id, transactionId)"
    @line-corrected="completeLineCorrection"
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
import type { TableInstance } from 'element-plus';
import TableStickyScrollbar from '../../components/TableStickyScrollbar.vue';
import InventoryExpandedOrder from './InventoryExpandedOrder.vue';
import { listInventoryOrders } from '../../api/generated/inventory';
import type { InventoryOrderDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import InventoryListPanel from './InventoryListPanel.vue';
import InventoryOrderDialog from './InventoryOrderDialog.vue';
import OutputInboundDialog from './OutputInboundDialog.vue';
import {
  inventoryRouteNames,
  inventoryOrderPermissions,
  inventoryOrderSources,
  orderPermissions,
  inventoryId,
  type InboundFilters,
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
  createFromReceiptLineId?: string;
  inboundFilters?: InboundFilters;
}>();
const emit = defineEmits<{
  'open-order': [direction: InventoryDirection, location: OrderLocation];
  'open-batch': [id: string, transactionId?: string];
  'close-location': [];
  'changed-balance': [];
  'changed-allocations': [];
  'created-purchase-inbound': [location: OrderLocation];
  'filter-inbound': [filters: InboundFilters];
}>();
const auth = useAuthStore();
const direction = props.direction;
const directionLabel = inventoryDirectionLabels[direction];
const isMaterialInbound = props.kind === 'material' && direction === 'inbound';
const productionSource = direction === 'inbound' ? 'production_return' : 'production_issue';
const statuses = [pendingOrderStatus[direction], 'completed', 'cancelled'] as const;
const canViewOther = computed(() => auth.hasPermission(orderPermissions[direction].view));
const viewableSources = computed(() =>
  inventoryOrderSources(props.kind, direction).filter((source) =>
    auth.hasPermission(inventoryOrderPermissions(direction, source).view),
  ),
);
const canView = computed(() => viewableSources.value.length > 0);
const canViewOutput = computed(() => viewableSources.value.includes('production_output'));
const showOutputs = ref(false);
const canCreate = computed(
  () => canViewOther.value && auth.hasPermission(orderPermissions[direction].create),
);
const canCreatePurchase = computed(
  () => isMaterialInbound && auth.hasPermission(purchaseInboundPermissions.create),
);
const canCreateProduction = computed(() => {
  const permission = inventoryOrderPermissions(direction, productionSource).create;
  return props.kind === 'material' && !!permission && auth.hasPermission(permission);
});
const active = ref(true);
const localIntent = shallowRef<InventoryOrderIntent & { correctionId?: string }>();
const ordersTable = useTemplateRef<TableInstance>('ordersTable');
const expandedKeys = ref<string[]>([]);
const appliedSource = shallowRef<InboundFilters>({});
const completedPurchase = shallowRef<{ receiptLineId: string; id: string }>();
const intent = computed((): InventoryOrderIntent | undefined => {
  if (localIntent.value) return localIntent.value;
  if (props.orderLocation) return { mode: 'detail', ...props.orderLocation };
  if (props.createFromReceiptLineId && canCreatePurchase.value && !completedPurchase.value) {
    return { mode: 'create', sourceType: 'purchase', receiptLineId: props.createFromReceiptLineId };
  }
});
const dialog = useTemplateRef('dialog');
const outputDialog = useTemplateRef('outputDialog');
const closeStatus = computed(() => {
  const dialogs = [outputDialog.value?.closeStatus, dialog.value?.closeStatus];
  if (dialogs.includes('saving')) return 'saving';
  return dialogs.includes('dirty') ? 'dirty' : 'clean';
});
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

const keyword = ref('');
const orderNo = ref(props.inboundFilters?.orderNo ?? '');
const purchaseOrderLineId = ref(props.inboundFilters?.purchaseOrderLineId ?? '');
const purchaseLineError = ref('');
const receiptNo = ref(props.inboundFilters?.receiptNo ?? '');
const receiptLineId = ref(props.inboundFilters?.receiptLineId ?? '');
const receiptLineError = ref('');
const status = ref<InventoryOrderStatus | ''>('');
const sourceTypeFilter = ref<InventorySourceType | ''>('');
const revision = ref(0);
let filters: InboundFilters & {
  keyword?: string;
  status?: InventoryOrderStatus;
  sourceType?: InventorySourceType;
} = { ...props.inboundFilters };
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    enabled: () => canView.value,
    revision: () => revision.value,
    async fetchPage(page, signal) {
      const { receiptLineId, ...conditions } = filters;
      const { data } = await listInventoryOrders(
        direction,
        {
          ...page,
          ...conditions,
          kind: props.kind,
          procurementReceiptLineId: receiptLineId,
        },
        { signal },
      );
      return data;
    },
  });
function updateExpanded(_row: InventoryOrderDto, rows: InventoryOrderDto[]): void {
  expandedKeys.value = rows.map((row) => row.id);
}

function correctLine(row: InventoryOrderDto, correctionId: string): void {
  localIntent.value = { mode: 'detail', id: row.id, sourceType: row.sourceType, correctionId };
}

const refreshKey = ref(0);
function refreshOrders(): void {
  refreshKey.value += 1;
  void load();
}

let resetExpansion = true;
watch(result, (data) => {
  if (direction !== 'inbound' || !data) return;
  appliedSource.value = filters;
  const autoExpand = filters.purchaseOrderLineId || filters.receiptNo || filters.receiptLineId;
  expandedKeys.value = data.items
    .filter((row) => (resetExpansion ? autoExpand : expandedKeys.value.includes(row.id)))
    .map((row) => row.id);
  resetExpansion = false;
});
watch([page, pageSize], () => {
  resetExpansion = true;
});

function sameInboundFilters(value: InboundFilters): boolean {
  return (
    filters.purchaseOrderLineId === value.purchaseOrderLineId &&
    filters.receiptLineId === value.receiptLineId &&
    filters.receiptNo === value.receiptNo &&
    filters.orderNo === value.orderNo
  );
}

watch(
  () => props.inboundFilters,
  (value) => {
    const state = window.history.state;
    const fromSource = !active.value && (state?.fromReceipt || state?.fromPurchase);
    if (!value || (!fromSource && sameInboundFilters(value))) return;
    orderNo.value = value.orderNo ?? '';
    purchaseOrderLineId.value = value.purchaseOrderLineId ?? '';
    purchaseLineError.value = '';
    receiptNo.value = value.receiptNo ?? '';
    receiptLineId.value = value.receiptLineId ?? '';
    receiptLineError.value = '';
    keyword.value = '';
    status.value = '';
    sourceTypeFilter.value = '';
    resetExpansion = true;
    filters = { ...value };
    page.value = 1;
    result.value = undefined;
    revision.value += 1;
  },
);

function validOptionalId(id: string): boolean {
  return !id || Boolean(inventoryId(id) && (id.length < 20 || id <= '18446744073709551615'));
}

function search(): void {
  const purchaseId = purchaseOrderLineId.value.trim();
  const id = receiptLineId.value.trim();
  purchaseLineError.value = validOptionalId(purchaseId) ? '' : '请输入有效的采购行 ID。';
  receiptLineError.value = validOptionalId(id) ? '' : '请输入有效的到货行 ID。';
  if (purchaseLineError.value || receiptLineError.value) return;
  const inbound = {
    orderNo: orderNo.value.trim() || undefined,
    purchaseOrderLineId: purchaseId || undefined,
    receiptNo: receiptNo.value.trim() || undefined,
    receiptLineId: id || undefined,
  };
  if (isMaterialInbound && !sameInboundFilters(inbound)) emit('filter-inbound', inbound);
  resetExpansion = true;
  filters = {
    ...inbound,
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
  orderNo.value = '';
  purchaseOrderLineId.value = '';
  receiptNo.value = '';
  receiptLineId.value = '';
  search();
}

function openOrder(row: InventoryOrderDto): void {
  emit('open-order', direction, { id: row.id, sourceType: row.sourceType });
}

function actions(status: string, sourceType: InventorySourceType): InventoryOrderAction[] {
  return inventoryOrderActions(direction, status, auth.hasPermission, sourceType);
}

function menuActions(row: InventoryOrderDto): InventoryOrderAction[] {
  return actions(row.status, row.sourceType).filter(
    (action) => direction !== 'inbound' || action !== 'confirm',
  );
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
  if (sourceType === 'production_issue' && (mode === 'create' || mode === 'cancel'))
    emit('changed-allocations');
  if (mode === 'confirm' && sourceType === 'purchase' && !localIntent.value) {
    emit('close-location');
    return;
  }
  localIntent.value = undefined;
  if (
    mode === 'edit' &&
    sourceType === 'purchase' &&
    !props.orderLocation &&
    auth.hasPermission(purchaseInboundPermissions.confirm)
  ) {
    localIntent.value = { mode: 'confirm', id, sourceType };
  } else if (mode === 'create' && sourceType === 'purchase') {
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

function completeOutputInbound(id: string): void {
  showOutputs.value = false;
  revision.value += 1;
  emit('changed-balance');
  if (active.value) emit('open-order', 'inbound', { id, sourceType: 'production_output' });
}

function completeLineCorrection(): void {
  revision.value += 1;
  emit('changed-balance');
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
