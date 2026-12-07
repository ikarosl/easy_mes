<template>
  <section class="inventory-page">
    <el-tabs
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
        :revision="balanceRevision"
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
        :correction-location="correctionLocation"
        :create-from-receipt-line-id="createFromReceiptLineId"
        :receipt-line-id="filteredReceiptLineId"
        :receipt-no="filteredReceiptNo"
        @open-order="openOrder"
        @open-batch="openBatch"
        @open-correction="openCorrection"
        @close-location="closeLocation"
        @changed-balance="balanceRevision += 1"
        @created-correction="finishCorrection"
        @created-purchase-inbound="finishPurchaseInbound"
        @clear-receipt-filter="clearReceiptFilter"
      />
    </KeepAlive>
    <InventoryDrawer
      :kind="kind"
      :keep-open-on-tab-switch="kind === 'material'"
      :location="stockLocation"
      :revision="balanceRevision"
      :show-allocations="canOpenAllocations"
      @open-batch="openBatch"
      @open-order="openOrder"
      @open-allocations="openAllocations"
      @change-material-view="changeMaterialView"
      @change-trace="changeTrace"
      @close="closeLocation"
    />
    <MaterialAllocationDialog
      v-if="allocationScope && canOpenAllocations"
      :scope="allocationScope"
      :revision="balanceRevision"
      @close="allocationScope = undefined"
      @changed="balanceRevision += 1"
    />
  </section>
</template>

<script setup lang="ts">
import {
  inventoryPermissions,
  materialAllocationPermissions,
  purchaseInboundPermissions,
  type InventoryDirection,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { computed, nextTick, shallowRef, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationNamedRaw } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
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
  type CorrectionLocation,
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
const allocationScope = shallowRef<MaterialAllocationScope>();
const tabScroll = new Map<InventoryTab, number>();
const canViewStock = computed(() => auth.hasPermission(inventoryPermissions.view));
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
    const hasOrderTab = inventoryOrderSources(props.kind).some((source) => {
      const permissions = inventoryOrderPermissions(direction, source);
      const canCreateHere =
        direction === 'inbound'
          ? source === 'purchase' || source === 'production_return'
          : source === 'production_issue';
      return (
        auth.hasPermission(permissions.view) ||
        (canCreateHere && auth.hasPermission(permissions.create))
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
    if (name === routeName) query.value = value;
  },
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
  const materialVariantId =
    props.kind === 'material' ? inventoryId(query.value.materialVariantId) : undefined;
  const batchId = inventoryId(query.value.batchId);
  if (!materialVariantId && !batchId) return;
  const materialView = query.value.materialView;
  return {
    materialVariantId,
    batchId,
    materialView: isMaterialStockView(materialView) ? materialView : 'available',
    transactionId: inventoryId(query.value.transactionId),
    correctsTransactionId: inventoryId(query.value.correctsTransactionId),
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
  const sourceType = inventoryOrderSources(props.kind).find(
    (source) => source === query.value.sourceType,
  );
  if (
    query.value.sourceType &&
    (!sourceType || !auth.hasPermission(inventoryOrderPermissions(direction, sourceType).view))
  )
    return;
  return id ? { id, lineId: inventoryId(query.value.lineId), sourceType } : undefined;
});
const correctionLocation = computed((): CorrectionLocation | undefined => {
  if (stockLocation.value || orderLocation.value || tab.value !== query.value.tab) return;
  const direction = query.value.sourceDirection;
  const orderId = inventoryId(query.value.sourceOrderId);
  const lineId = inventoryId(query.value.sourceLineId);
  if ((direction === 'inbound' || direction === 'outbound') && orderId && lineId) {
    const sourceType = inventoryOrderSources(props.kind).find(
      (source) => source === query.value.sourceType,
    );
    if (
      (query.value.sourceType && !sourceType) ||
      !auth.hasPermission(inventoryOrderPermissions(direction, sourceType).view)
    )
      return;
    return { direction, orderId, lineId, sourceType };
  }
});
const createFromReceiptLineId = computed(() => {
  if (
    props.kind === 'material' &&
    tab.value === 'inbound' &&
    query.value.tab === 'inbound' &&
    !stockLocation.value &&
    !orderLocation.value &&
    !correctionLocation.value &&
    auth.hasPermission(purchaseInboundPermissions.create)
  ) {
    return inventoryId(query.value.createFromReceiptLineId);
  }
});
const filteredReceiptLineId = computed(() =>
  props.kind === 'material' &&
  tab.value === 'inbound' &&
  auth.hasPermission(purchaseInboundPermissions.view)
    ? inventoryId(query.value.receiptLineId)
    : undefined,
);
const filteredReceiptNo = computed(() =>
  filteredReceiptLineId.value && typeof query.value.receiptNo === 'string'
    ? query.value.receiptNo
    : undefined,
);

function changeTab(value: string | number): void {
  const target = visibleTabs.value.find((item) => item === value);
  if (target && target !== tab.value) void router.push(inventoryLocation(props.kind, target));
}

function openLocation(location: RouteLocationNamedRaw): void {
  if (route.name === routeName) {
    void router.push({ ...location, state: { inventoryParent: route.fullPath } });
  }
}

function closeLocation(): void {
  if (route.name !== routeName) return;
  if (typeof window.history.state?.inventoryParent === 'string') {
    router.back();
  } else {
    void router.replace(inventoryLocation(props.kind, tab.value));
  }
}

function openMaterial(id: string, view: MaterialStockView): void {
  if (!canViewStock.value) return;
  openLocation(
    inventoryLocation(props.kind, tab.value, { materialVariantId: id, materialView: view }),
  );
}

function openAllocations(scope: MaterialAllocationScope): void {
  if (canOpenAllocations.value) allocationScope.value = scope;
}

function openBatch(id: string, transactionId?: string, correctsTransactionId?: string): void {
  if (!canViewStock.value) return;
  openLocation(
    inventoryLocation(props.kind, tab.value, {
      materialVariantId: stockLocation.value?.materialVariantId,
      materialView: stockLocation.value?.materialView,
      batchId: id,
      transactionId,
      correctsTransactionId,
    }),
  );
}

function changeMaterialView(view: MaterialStockView): void {
  const id = stockLocation.value?.materialVariantId;
  if (!id || !canViewStock.value) return;
  void router.replace(
    inventoryLocation(props.kind, tab.value, { materialVariantId: id, materialView: view }),
  );
}

function changeTrace(transactionId?: string, correctsTransactionId?: string): void {
  if (!stockLocation.value?.batchId) return;
  void router.replace({
    name: routeName,
    query: { ...query.value, transactionId, correctsTransactionId },
  });
}

function openOrder(direction: InventoryDirection, order: OrderLocation): void {
  if (!auth.hasPermission(inventoryOrderPermissions(direction, order.sourceType).view)) return;
  const target = inventoryOrderLocation(props.kind, direction, order);
  openLocation({
    ...target,
    query: {
      ...target.query,
      receiptLineId: direction === 'inbound' ? filteredReceiptLineId.value : undefined,
      receiptNo: direction === 'inbound' ? filteredReceiptNo.value : undefined,
    },
  });
}

function openCorrection(direction: InventoryDirection, source: CorrectionLocation): void {
  const permissions = inventoryOrderPermissions(direction, source.sourceType);
  if (!auth.hasPermission(permissions.view) || !auth.hasPermission(permissions.create)) return;
  openLocation(
    inventoryLocation(props.kind, direction, {
      sourceDirection: source.direction,
      sourceOrderId: source.orderId,
      sourceLineId: source.lineId,
      sourceType: source.sourceType === 'other' ? undefined : source.sourceType,
    }),
  );
}

function finishCorrection(direction: InventoryDirection, order: OrderLocation): void {
  if (route.name === routeName && tab.value === direction && correctionLocation.value) {
    void router.replace(inventoryOrderLocation(props.kind, direction, order));
  }
}

function finishPurchaseInbound(order: OrderLocation): void {
  if (!auth.hasPermission(purchaseInboundPermissions.view)) {
    if (createFromReceiptLineId.value) closeLocation();
    return;
  }
  if (route.name !== routeName || tab.value !== 'inbound') return;
  if (createFromReceiptLineId.value) {
    void router.replace(inventoryOrderLocation(props.kind, 'inbound', order));
  } else {
    openOrder('inbound', order);
  }
}

function clearReceiptFilter(): void {
  if (route.name !== routeName) return;
  void router.replace({
    name: routeName,
    query: { ...query.value, receiptLineId: undefined, receiptNo: undefined },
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
