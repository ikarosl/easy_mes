<template>
  <section class="inventory-page">
    <el-tabs
      v-if="visibleTabs.length"
      :model-value="tab"
      @tab-change="changeTab"
    >
      <el-tab-pane
        v-for="item in visibleTabs"
        :key="item"
        :name="item"
        :label="inventoryTabLabels[item]"
      />
    </el-tabs>
    <el-button
      v-if="!canViewStock && canOpenAllocations"
      class="inventory-allocation-button"
      type="primary"
      @click="openAllocations({})"
      >库存分配</el-button
    >
    <KeepAlive>
      <InventorySummaryPanel
        v-if="tab === 'summary'"
        :revision="balanceRevision"
        :show-allocations="canOpenAllocations"
        @open-material="openMaterial"
        @open-allocations="openAllocations({})"
      />
      <InventoryBatchesPanel
        v-else-if="tab === 'batches'"
        :kind="kind"
        :revision="balanceRevision + batchRevision"
        :show-allocations="canOpenAllocations"
        @open-material="openMaterial"
        @open-batch="openBatch"
        @open-allocations="openAllocations({})"
      />
      <InventoryOrdersPanel
        v-else-if="tab"
        :key="tab"
        :kind="kind"
        :direction="tab"
        :order-location="orderLocation"
        :create-from-receipt-line-id="createFromReceiptLineId"
        :inbound-filters="inboundFilters"
        @open-order="openOrder"
        @open-batch="(id, transactionId) => openBatch(id, 'transactions', transactionId)"
        @close-location="closeLocation"
        @changed-balance="balanceRevision += 1"
        @changed-allocations="issueDraftRevision += 1"
        @created-purchase-inbound="finishPurchaseInbound"
        @filter-inbound="filterInbound"
      />
    </KeepAlive>
    <InventoryDrawer
      :kind="kind"
      :keep-open-on-tab-switch="kind === 'material'"
      :location="stockLocation"
      :revision="balanceRevision + batchRevision"
      @batch-saved="onBatchSaved"
      :show-allocations="canOpenAllocations"
      @open-batch="openBatch"
      @open-order="openOrder"
      @open-allocations="openAllocations"
      @change-material-view="changeMaterialView"
      @change-batch-view="changeBatchView"
      @clear-trace="clearTrace"
      @close="closeLocation"
    />
    <MaterialAllocationDialog
      v-if="allocationScope && canOpenAllocations"
      :key="allocationOpening"
      ref="allocationDialog"
      :scope="allocationScope"
      :revision="balanceRevision + issueDraftRevision"
      :visible="!orderLocation"
      @close="allocationScope = undefined"
      @changed="balanceRevision += 1"
      @open-order="openOrder('outbound', { id: $event, sourceType: 'production_issue' })"
    />
  </section>
</template>

<script setup lang="ts">
import {
  inventoryViewPermissions,
  materialAllocationPermissions,
  purchaseInboundPermissions,
  readablePurchaseSourceOrders,
  type InventoryDirection,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationNamedRaw } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { showReceiptControls } from '../procurement/receipt-visibility';
import InventoryBatchesPanel from './InventoryBatchesPanel.vue';
import InventoryDrawer from './InventoryDrawer.vue';
import InventoryOrdersPanel from './InventoryOrdersPanel.vue';
import InventorySummaryPanel from './InventorySummaryPanel.vue';
import MaterialAllocationDialog from './MaterialAllocationDialog.vue';
import {
  inventoryId,
  inventoryLocation,
  inventoryOrderLocation,
  inventoryOrderPermissions,
  inventoryOrderSources,
  inventoryRouteNames,
  inventoryTabLabels,
  isMaterialStockView,
  type BatchView,
  type InboundFilters,
  type InventoryTab,
  type MaterialAllocationScope,
  type MaterialStockView,
  type OrderLocation,
  type StockLocation,
} from './inventory-navigation';

const props = defineProps<{ kind: InventoryItemKind }>();
const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const routeName = inventoryRouteNames[props.kind];
const query = shallowRef(route.query);
const balanceRevision = shallowRef(0);
const batchRevision = shallowRef(0);
const issueDraftRevision = shallowRef(0);
const allocationScope = shallowRef<MaterialAllocationScope>();
const allocationOpening = shallowRef(0);
const allocationDialog =
  useTemplateRef<InstanceType<typeof MaterialAllocationDialog>>('allocationDialog');
const tabScroll = new Map<InventoryTab, number>();
const canViewStock = computed(() => inventoryViewPermissions[props.kind].some(auth.hasPermission));
const canOpenAllocations = computed(
  () => props.kind === 'material' && auth.hasPermission(materialAllocationPermissions.view),
);
const visibleTabs = computed((): InventoryTab[] => {
  const items: InventoryTab[] = [];
  if (canViewStock.value) {
    if (props.kind === 'material') items.push('summary');
    items.push('batches');
  }
  for (const direction of ['inbound', 'outbound'] as const) {
    const hasOrderTab = inventoryOrderSources(props.kind, direction).some((source) => {
      const permissions = inventoryOrderPermissions(direction, source);
      return (
        auth.hasPermission(permissions.view) ||
        (source !== 'other' && permissions.create && auth.hasPermission(permissions.create))
      );
    });
    if (hasOrderTab) items.push(direction);
  }
  return items;
});
const tab = computed(
  () => visibleTabs.value.find((item) => item === query.value.tab) ?? visibleTabs.value[0],
);

watch(
  () => [route.name, route.query] as const,
  ([name, value]) => {
    if (name !== routeName) return;
    query.value = value;
    const taskId = inventoryId(value.allocationTaskId);
    if (taskId && canOpenAllocations.value) void openTaskAllocations(taskId);
  },
  { immediate: true },
);

watch(
  () => [route.name, tab.value] as const,
  ([name, current], [previousName, previous]) => {
    if (
      name !== routeName ||
      previousName !== routeName ||
      !current ||
      !previous ||
      current === previous
    )
      return;
    const content = document.getElementById('admin-content');
    if (!content) return;
    tabScroll.set(previous, content.scrollTop);
    void nextTick(() => {
      if (route.name === routeName && tab.value === current)
        content.scrollTop = tabScroll.get(current) ?? 0;
    });
  },
);

const stockLocation = computed((): StockLocation | undefined => {
  if (!canViewStock.value) return;
  const materialId = props.kind === 'material' ? inventoryId(query.value.materialId) : undefined;
  const batchId = inventoryId(query.value.batchId);
  if (!materialId && !batchId) return;
  const materialView = query.value.materialView;
  return {
    materialId,
    batchId,
    batchView: query.value.batchView === 'history' ? 'history' : 'transactions',
    materialView: isMaterialStockView(materialView) ? materialView : 'available',
    transactionId: inventoryId(query.value.transactionId),
  };
});
const orderLocation = computed((): OrderLocation | undefined => {
  const direction = tab.value;
  if (
    stockLocation.value ||
    (direction !== 'inbound' && direction !== 'outbound') ||
    direction !== query.value.tab
  )
    return;
  const id = inventoryId(query.value.orderId);
  const sourceType = inventoryOrderSources(props.kind, direction).find(
    (source) => source === query.value.sourceType,
  );
  if (
    query.value.sourceType &&
    (!sourceType || !auth.hasPermission(inventoryOrderPermissions(direction, sourceType).view))
  )
    return;
  return id
    ? {
        id,
        lineId: inventoryId(query.value.lineId),
        sourceType,
        showCorrections: query.value.corrections === '1',
      }
    : undefined;
});
const createFromReceiptLineId = computed(() => {
  if (
    showReceiptControls &&
    props.kind === 'material' &&
    tab.value === 'inbound' &&
    query.value.tab === 'inbound' &&
    !stockLocation.value &&
    !orderLocation.value &&
    auth.hasPermission(purchaseInboundPermissions.create)
  ) {
    return inventoryId(query.value.createFromReceiptLineId);
  }
});
const inboundFilters = computed((): InboundFilters | undefined => {
  if (props.kind !== 'material' || tab.value !== 'inbound') return;
  const { orderNo, purchaseOrderLineId, receiptNo, receiptLineId } = query.value;
  const canViewPurchase = readablePurchaseSourceOrders(auth.hasPermission).length > 0;
  return {
    orderNo: typeof orderNo === 'string' ? orderNo : undefined,
    purchaseOrderLineId: canViewPurchase ? inventoryId(purchaseOrderLineId) : undefined,
    receiptNo: canViewPurchase && typeof receiptNo === 'string' ? receiptNo : undefined,
    receiptLineId: canViewPurchase ? inventoryId(receiptLineId) : undefined,
  };
});

let savedInboundFilters: InboundFilters | undefined;
function onBatchSaved(balanceChanged: boolean): void {
  if (balanceChanged) balanceRevision.value += 1;
  else batchRevision.value += 1;
}

function changeTab(value: string | number): void {
  const target = visibleTabs.value.find((item) => item === value);
  if (!target || target === tab.value) return;
  if (tab.value === 'inbound') savedInboundFilters = inboundFilters.value;
  void router.push(
    inventoryLocation(props.kind, target, target === 'inbound' ? savedInboundFilters : undefined),
  );
}

function openLocation(location: RouteLocationNamedRaw): void {
  if (route.name === routeName) {
    void router.push({ ...location, state: { inventoryParent: route.fullPath } });
  }
}

async function closeLocation(): Promise<void> {
  if (route.name !== routeName) return;
  const hasParent = typeof window.history.state?.inventoryParent === 'string';
  if (!hasParent || createFromReceiptLineId.value) {
    // 返回到货页前，先让库存标签记住列表地址，清掉已关闭的新建表单。
    const failure = await router.replace(inventoryLocation(props.kind, tab.value));
    if (failure) return;
  }
  if (hasParent) router.back();
}

function openMaterial(id: string, view: MaterialStockView): void {
  if (!canViewStock.value) return;
  openLocation(inventoryLocation(props.kind, tab.value, { materialId: id, materialView: view }));
}

function openAllocations(scope: MaterialAllocationScope): void {
  if (!canOpenAllocations.value) return;
  allocationOpening.value += 1;
  allocationScope.value = scope;
}

async function openTaskAllocations(taskId: string): Promise<void> {
  const targetQuery = route.query;
  const isTarget = () => route.name === routeName && route.query === targetQuery;
  if (allocationScope.value) await nextTick();
  if (!isTarget()) return;
  const canReplace = !allocationDialog.value || (await allocationDialog.value.confirmClose());
  if (!isTarget()) return;
  if (canReplace) {
    const taskNo = targetQuery.allocationTaskNo;
    openAllocations({ taskId, taskNo: typeof taskNo === 'string' ? taskNo : undefined });
  }
  void router.replace({
    name: routeName,
    query: { ...targetQuery, allocationTaskId: undefined, allocationTaskNo: undefined },
  });
}

function openBatch(id: string, view: BatchView, transactionId?: string): void {
  if (!canViewStock.value) return;
  openLocation(
    inventoryLocation(props.kind, tab.value, {
      ...inboundFilters.value,
      materialId: stockLocation.value?.materialId,
      materialView: stockLocation.value?.materialView,
      batchId: id,
      batchView: view === 'history' ? view : undefined,
      transactionId,
    }),
  );
}

function changeBatchView(view: BatchView): void {
  if (!stockLocation.value?.batchId || route.name !== routeName) return;
  void router.replace({
    name: routeName,
    query: { ...query.value, batchView: view === 'history' ? view : undefined },
  });
}

function changeMaterialView(view: MaterialStockView): void {
  const id = stockLocation.value?.materialId;
  if (!id || !canViewStock.value) return;
  void router.replace(
    inventoryLocation(props.kind, tab.value, {
      ...inboundFilters.value,
      materialId: id,
      materialView: view,
    }),
  );
}

function clearTrace(): void {
  if (!stockLocation.value?.batchId) return;
  void router.replace({
    name: routeName,
    query: { ...query.value, transactionId: undefined },
  });
}

function openOrder(direction: InventoryDirection, order: OrderLocation): void {
  if (!auth.hasPermission(inventoryOrderPermissions(direction, order.sourceType).view)) return;
  const target = inventoryOrderLocation(props.kind, direction, order);
  openLocation({
    ...target,
    query: {
      ...target.query,
      ...(direction === 'inbound' ? inboundFilters.value : undefined),
    },
  });
}

function finishPurchaseInbound(order: OrderLocation): void {
  if (!auth.hasPermission(purchaseInboundPermissions.view)) {
    if (createFromReceiptLineId.value) void closeLocation();
    return;
  }
  if (route.name !== routeName || tab.value !== 'inbound') return;
  if (createFromReceiptLineId.value) {
    void router.replace(inventoryOrderLocation(props.kind, 'inbound', order));
  } else {
    openOrder('inbound', order);
  }
}

function filterInbound(filters: InboundFilters): void {
  if (route.name !== routeName || tab.value !== 'inbound') return;
  void router.replace({
    name: routeName,
    query: { ...query.value, ...filters },
  });
}
</script>

<style scoped>
.inventory-page {
  min-width: 0;
}
.inventory-allocation-button {
  margin-bottom: 12px;
}
</style>
