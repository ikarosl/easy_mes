<template>
  <InventoryListPanel
    :label="`${directionLabel}单`"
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
      <el-form-item :label="`${directionLabel}单号`">
        <el-input
          v-model="orderNo"
          class="order-number-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="可输入部分单号"
          @clear="search"
        />
      </el-form-item>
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
      <el-form-item
        v-if="canViewShipment"
        label="发货单"
      >
        <el-select
          v-model="shipmentLinkStatus"
          clearable
          class="order-status-filter"
          placeholder="全部"
          :disabled="sourceTypeFilter === 'other' || status === 'cancelled'"
        >
          <el-option
            label="待关联"
            value="unlinked"
          />
          <el-option
            label="已关联"
            value="linked"
          />
        </el-select>
      </el-form-item>
    </template>
    <template #filterActions>
      <el-button
        link
        type="primary"
        :aria-expanded="moreFilters"
        @click="moreFilters = !moreFilters"
      >
        {{ moreFilters ? '收起筛选' : '更多筛选'
        }}<span v-if="!moreFilters && extraFilterCount">（{{ extraFilterCount }}）</span>
        <el-icon class="el-icon--right"><ArrowUp v-if="moreFilters" /><ArrowDown v-else /></el-icon>
      </el-button>
    </template>
    <template
      v-if="moreFilters"
      #extraFilters
    >
      <el-form-item :label="kind === 'material' ? '物料' : '产品'">
        <el-input
          v-model="itemKeyword"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="编码或名称"
          @clear="search"
        />
      </el-form-item>
      <el-form-item label="库存批号">
        <el-input
          v-model="batchCode"
          class="order-number-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="可输入部分批号"
          @clear="search"
        />
      </el-form-item>
      <template v-if="isMaterialInbound && viewableSources.includes('purchase')">
        <el-form-item
          label="采购行 ID"
          :error="purchaseLineError"
        >
          <el-input
            v-model="purchaseOrderLineId"
            class="order-number-filter"
            clearable
            inputmode="numeric"
            placeholder="采购明细 ID"
            @clear="search"
          />
        </el-form-item>
        <el-form-item
          v-if="showReceiptControls || inboundFilters?.receiptNo"
          label="到货单号"
          :error="receiptNoError"
        >
          <el-input
            v-model="receiptNo"
            clearable
            placeholder="完整到货单号"
            @clear="search"
          />
        </el-form-item>
        <el-form-item
          v-if="showReceiptControls || inboundFilters?.receiptLineId"
          label="到货行 ID"
          :error="receiptLineError"
        >
          <el-input
            v-model="receiptLineId"
            clearable
            inputmode="numeric"
            placeholder="到货明细 ID"
            @clear="search"
          />
        </el-form-item>
      </template>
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
        v-if="canCreateShipment"
        type="primary"
        :icon="Plus"
        @click="localIntent = { mode: 'create', sourceType: 'shipment' }"
        >新建发货出库单</el-button
      >
      <el-button
        v-if="canCreate"
        :type="
          canViewOutput || canCreatePurchase || canCreateProduction || canCreateShipment
            ? undefined
            : 'primary'
        "
        :icon="Plus"
        @click="localIntent = { mode: 'create' }"
        >新建其他{{ directionLabel }}单</el-button
      >
    </template>
    <TableStickyScrollbar
      v-if="canView"
      :table="ordersTable ?? undefined"
      :aria-label="`${directionLabel}单横向滚动`"
    >
      <el-table
        ref="ordersTable"
        v-loading="loading"
        :data="result?.items ?? []"
        row-key="id"
        :empty-text="error ? '单据列表未加载' : '当前筛选下暂无单据'"
      >
        <el-table-column
          label="单号"
          min-width="146"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              @click="openOrder(row)"
              >{{ row.orderNo }}</el-button
            >
            <div
              v-if="row.shipmentOutbound"
              class="task-no"
            >
              {{ row.shipmentOutbound.taskNo }}
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="业务类型"
          width="100"
        >
          <template #default="{ row }">{{
            inventoryOrderTypeLabel(direction, row.sourceType)
          }}</template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="88"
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
          width="64"
          align="center"
        />
        <el-table-column
          v-if="canViewShipment"
          label="发货单"
          min-width="148"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <el-tag
              v-if="
                row.shipmentOutbound &&
                !row.shipmentOutbound.shipmentId &&
                row.status !== 'cancelled'
              "
              type="warning"
              >待关联</el-tag
            >
            <span v-else>{{ row.shipmentOutbound?.shipmentNo || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="!canViewShipment || canViewOther"
          label="办理原因"
          min-width="128"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.reason || '—' }}</template>
        </el-table-column>
        <el-table-column
          label="制单时间"
          :min-width="canViewShipment ? 122 : 172"
        >
          <template #default="{ row }"
            ><span class="order-time">{{ formatInventoryTime(row.createdAt) }}</span></template
          >
        </el-table-column>
        <el-table-column
          :label="`确认${directionLabel}时间`"
          :min-width="canViewShipment ? 122 : 172"
        >
          <template #default="{ row }"
            ><span class="order-time">{{ formatInventoryTime(row.confirmedAt) }}</span></template
          >
        </el-table-column>
        <el-table-column
          label="操作"
          width="76"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              @click="openOrder(row)"
              >{{ canProcess(row) ? '办理' : '详情' }}</el-button
            >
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
    :filters="inboundFilters"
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
import { textLength } from '@mes/contracts/text';
import { ArrowDown, ArrowUp, Plus } from '@element-plus/icons-vue';
import {
  inventoryMaxLength,
  purchaseInboundPermissions,
  shipmentOutboundPermissions,
  type shipmentLinkStatuses,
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
import { showReceiptControls } from '../procurement/receipt-visibility';
import { shipmentRevision } from '../shipment-revision';
import { listInventoryOrders } from '../../api/generated/inventory';
import type { InventoryOrderDto } from '../../api/generated/api.schemas';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { textLimit } from '../../text-limit';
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
const canViewShipment = computed(() => viewableSources.value.includes('shipment'));
const canCreateShipment = computed(
  () =>
    props.kind === 'finished_product' &&
    direction === 'outbound' &&
    auth.hasPermission(shipmentOutboundPermissions.create),
);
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
const localIntent = shallowRef<InventoryOrderIntent>();
const ordersTable = useTemplateRef<TableInstance>('ordersTable');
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

const itemKeyword = ref('');
const batchCode = ref('');
const orderNo = ref(props.inboundFilters?.orderNo ?? '');
const purchaseOrderLineId = ref(props.inboundFilters?.purchaseOrderLineId ?? '');
const purchaseLineError = computed(() => lineIdError(purchaseOrderLineId.value));
const receiptNo = ref(props.inboundFilters?.receiptNo ?? '');
const receiptNoError = computed(() =>
  textLength(receiptNo.value.trim()) > inventoryMaxLength.keyword
    ? `到货单号最多 ${inventoryMaxLength.keyword} 个字符。`
    : '',
);
const receiptLineId = ref(props.inboundFilters?.receiptLineId ?? '');
const receiptLineError = computed(() => lineIdError(receiptLineId.value));
const extraFilterCount = computed(
  () =>
    [
      itemKeyword.value,
      batchCode.value,
      purchaseOrderLineId.value,
      receiptNo.value,
      receiptLineId.value,
    ].filter((value) => value.trim()).length,
);
const moreFilters = ref(extraFilterCount.value > 0);
const status = ref<InventoryOrderStatus | ''>('');
const sourceTypeFilter = ref<InventorySourceType | ''>('');
const shipmentLinkStatus = ref<(typeof shipmentLinkStatuses)[number] | ''>('');
watch([sourceTypeFilter, status], ([source, state]) => {
  if (source === 'other' || state === 'cancelled') shipmentLinkStatus.value = '';
});
const revision = ref(0);
let filters: InboundFilters & {
  itemKeyword?: string;
  batchCode?: string;
  status?: InventoryOrderStatus;
  sourceType?: InventorySourceType;
  shipmentLinkStatus?: (typeof shipmentLinkStatuses)[number];
} = { ...props.inboundFilters };
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    enabled: () => canView.value,
    revision: () => revision.value + (canViewShipment.value ? shipmentRevision.value : 0),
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
    receiptNo.value = value.receiptNo ?? '';
    receiptLineId.value = value.receiptLineId ?? '';
    itemKeyword.value = '';
    batchCode.value = '';
    status.value = '';
    sourceTypeFilter.value = '';
    moreFilters.value = extraFilterCount.value > 0;
    filters = { ...value };
    page.value = 1;
    result.value = undefined;
    revision.value += 1;
  },
);

function lineIdError(value: string): string {
  const id = value.trim();
  if (!id) return '';
  if (id.length > 20) return '行 ID 最多 20 位。';
  return inventoryId(id) && (id.length < 20 || id <= '18446744073709551615')
    ? ''
    : '请输入有效的行 ID。';
}

function search(): void {
  const purchaseId = purchaseOrderLineId.value.trim();
  const id = receiptLineId.value.trim();
  if (purchaseLineError.value || receiptNoError.value || receiptLineError.value) {
    moreFilters.value = true;
    return;
  }
  const inbound = {
    orderNo: orderNo.value.trim() || undefined,
    purchaseOrderLineId: purchaseId || undefined,
    receiptNo: receiptNo.value.trim() || undefined,
    receiptLineId: id || undefined,
  };
  if (isMaterialInbound && !sameInboundFilters(inbound)) emit('filter-inbound', inbound);
  filters = {
    ...inbound,
    itemKeyword: itemKeyword.value.trim() || undefined,
    batchCode: batchCode.value.trim() || undefined,
    status: status.value || undefined,
    sourceType: sourceTypeFilter.value || undefined,
    shipmentLinkStatus: shipmentLinkStatus.value || undefined,
  };
  changePage(1);
}

function reset(): void {
  itemKeyword.value = '';
  batchCode.value = '';
  status.value = '';
  sourceTypeFilter.value = '';
  shipmentLinkStatus.value = '';
  orderNo.value = '';
  purchaseOrderLineId.value = '';
  receiptNo.value = '';
  receiptLineId.value = '';
  search();
}

function canProcess(row: InventoryOrderDto): boolean {
  return (
    inventoryOrderActions(
      direction,
      row.status,
      auth.hasPermission,
      row.sourceType,
      row.shipmentOutbound,
    ).length > 0
  );
}

function openOrder(row: InventoryOrderDto): void {
  emit('open-order', direction, { id: row.id, sourceType: row.sourceType });
}

function act(action: InventoryOrderAction, id: string, sourceType: InventorySourceType): void {
  localIntent.value = { mode: action, id, sourceType };
}

function closeDialog(): void {
  if (localIntent.value) localIntent.value = undefined;
  else emit('close-location');
}

function completeAction({ mode, id, sourceType }: OrderCompletion): void {
  if (sourceType === 'shipment') shipmentRevision.value += 1;
  else revision.value += 1;
  if (mode === 'confirm') emit('changed-balance');
  if (sourceType === 'production_issue' && (mode === 'create' || mode === 'cancel'))
    emit('changed-allocations');
  if (mode === 'confirm' && !localIntent.value) {
    emit('close-location');
    return;
  }
  localIntent.value = undefined;
  if (mode === 'create' && sourceType === 'purchase') {
    if (props.createFromReceiptLineId) {
      completedPurchase.value = { receiptLineId: props.createFromReceiptLineId, id };
    } else if (active.value) {
      emit('created-purchase-inbound', { id, sourceType });
    }
  } else if (mode === 'create' && active.value) {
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
.order-number-filter {
  max-width: 184px;
}
.order-status-filter {
  width: 124px;
}
.order-time {
  word-break: normal;
}
.task-no {
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
</style>
