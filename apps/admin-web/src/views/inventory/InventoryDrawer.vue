<template>
  <el-drawer
    :model-value="visible"
    :title="title"
    :size="contentLocation?.batchId ? 'min(860px, 100%)' : 'min(680px, 100%)'"
    append-to="body"
    :append-to-body="false"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :before-close="close"
    modal-class="route-dialog-overlay"
    class="inventory-drawer"
  >
    <div
      v-loading="loading"
      class="inventory-drawer-content"
    >
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
      >
        <el-button
          link
          type="primary"
          @click="load"
          >重试</el-button
        >
      </el-alert>
      <template v-if="batch && batch.id === contentLocation?.batchId">
        <el-descriptions
          :column="2"
          border
        >
          <el-descriptions-item label="库存批号">{{ batch.batchCode }}</el-descriptions-item>
          <el-descriptions-item label="批次状态">
            <el-tag :type="batchStatusMeta(batch.batchStatus).type">{{
              batchStatusMeta(batch.batchStatus).label
            }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item :label="inventoryItemKindLabels[kind]"
            >{{ batch.code }} · {{ batch.name }}</el-descriptions-item
          >
          <el-descriptions-item label="基本单位">{{ batch.unit }}</el-descriptions-item>
          <el-descriptions-item label="可用库存"
            >{{ formatInventoryQuantity(batch.availableQuantity) }}
            {{ batch.unit }}</el-descriptions-item
          >
          <el-descriptions-item
            v-if="kind === 'material'"
            label="可再分配量"
          >
            {{ formatInventoryQuantity(batch.availableToAllocateQuantity) }} {{ batch.unit }}
          </el-descriptions-item>
          <el-descriptions-item label="其他库存"
            >{{ formatInventoryQuantity(batch.otherQuantity) }}
            {{ batch.unit }}</el-descriptions-item
          >
          <el-descriptions-item
            v-if="showAllocations && batch.materialVariantId"
            label="库存分配"
          >
            <el-button
              link
              type="primary"
              @click="
                $emit('open-allocations', {
                  materialVariantId: batch.materialVariantId,
                  batchId: batch.id,
                  label: batch.batchCode,
                })
              "
              >查看批次分配</el-button
            >
          </el-descriptions-item>
        </el-descriptions>
        <BatchPricingPanel
          v-if="kind === 'material' && canViewPricing"
          :key="batch.id"
          ref="batchPricing"
          :batch-id="batch.id"
          :unit="batch.unit"
          :enabled="visible"
          show-reconciliation
        />
        <InventoryTransactions
          :key="
            [batch.id, contentLocation.transactionId, contentLocation.correctsTransactionId].join(
              '/',
            )
          "
          :batch-id="batch.id"
          :unit="batch.unit"
          :transaction-id="contentLocation.transactionId"
          :corrects-transaction-id="contentLocation.correctsTransactionId"
          :enabled="visible"
          :revision="revision"
          @open-order="openOrder"
          @change-trace="(id, correctsId) => $emit('change-trace', id, correctsId)"
        />
      </template>
      <div
        v-if="material && material.materialVariantId === contentLocation?.materialVariantId"
        v-show="!contentLocation.batchId"
      >
        <el-descriptions
          :column="2"
          border
        >
          <el-descriptions-item label="完整物料编码">{{ material.code }}</el-descriptions-item>
          <el-descriptions-item label="物料名称">{{ material.name }}</el-descriptions-item>
          <el-descriptions-item label="基本单位">{{ material.unit }}</el-descriptions-item>
          <el-descriptions-item
            v-if="showAllocations"
            label="库存分配"
          >
            <el-button
              link
              type="primary"
              @click="
                $emit('open-allocations', {
                  materialVariantId: material.materialVariantId,
                  label: material.code,
                })
              "
              >查看物料分配</el-button
            >
          </el-descriptions-item>
        </el-descriptions>
        <el-tabs
          :model-value="contentLocation.materialView"
          @tab-change="changeMaterialView"
        >
          <el-tab-pane
            label="库存汇总"
            name="summary"
          />
          <el-tab-pane
            label="可用库存"
            name="available"
          />
          <el-tab-pane
            label="未完成需求"
            name="demand"
          />
        </el-tabs>
        <el-descriptions
          v-if="contentLocation.materialView !== 'available'"
          :column="2"
          border
        >
          <el-descriptions-item label="可用库存">
            <el-button
              link
              type="primary"
              @click="$emit('change-material-view', 'available')"
            >
              {{ formatInventoryQuantity(material.availableQuantity) }} {{ material.unit }}
            </el-button>
          </el-descriptions-item>
          <el-descriptions-item label="可领用账面量">
            {{ formatInventoryQuantity(material.issuableQuantity) }} {{ material.unit }}
            <span
              v-if="!material.issuable"
              class="issuance-state"
              >（当前不可领用）</span
            >
          </el-descriptions-item>
          <el-descriptions-item label="可再分配量">
            {{ formatInventoryQuantity(material.availableToAllocateQuantity) }} {{ material.unit }}
          </el-descriptions-item>
          <el-descriptions-item label="未完成需求">
            <el-button
              v-if="contentLocation.materialView === 'summary'"
              link
              type="primary"
              @click="$emit('change-material-view', 'demand')"
            >
              {{ formatInventoryQuantity(material.outstandingQuantity) }} {{ material.unit }}
            </el-button>
            <template v-else>
              {{ formatInventoryQuantity(material.outstandingQuantity) }} {{ material.unit }}
            </template>
          </el-descriptions-item>
          <el-descriptions-item label="库存缺口">
            <el-button
              v-if="contentLocation.materialView === 'summary'"
              link
              :type="material.shortageQuantity === '0' ? 'primary' : 'danger'"
              @click="$emit('change-material-view', 'demand')"
            >
              {{ formatInventoryQuantity(material.shortageQuantity) }} {{ material.unit }}
            </el-button>
            <strong
              v-else
              :class="{ 'shortage-value': material.shortageQuantity !== '0' }"
              >{{ formatInventoryQuantity(material.shortageQuantity) }} {{ material.unit }}</strong
            >
          </el-descriptions-item>
          <el-descriptions-item
            v-if="contentLocation.materialView === 'summary'"
            label="其他库存"
          >
            {{ formatInventoryQuantity(material.otherQuantity) }} {{ material.unit }}
          </el-descriptions-item>
        </el-descriptions>
        <InventoryBatchesPanel
          v-show="contentLocation.materialView === 'available'"
          :key="material.materialVariantId"
          kind="material"
          :material-variant-id="material.materialVariantId"
          :enabled="
            visible && !contentLocation.batchId && contentLocation.materialView === 'available'
          "
          :revision="revision"
          @open-batch="$emit('open-batch', $event)"
        />
        <InventoryMaterialDemandPanel
          v-show="contentLocation.materialView === 'demand'"
          :key="material.materialVariantId"
          :material-variant-id="material.materialVariantId"
          :unit="material.unit"
          :enabled="
            visible && !contentLocation.batchId && contentLocation.materialView === 'demand'
          "
          :revision="revision"
          :show-allocations="showAllocations"
          @open-allocations="openTaskAllocations"
          @refresh="load"
        />
      </div>
    </div>
    <template #footer>
      <el-button @click="close">关闭</el-button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import {
  batchPricingPermissions,
  inventoryItemKindLabels,
  type InventoryDirection,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import type { InventoryBalanceDto, InventoryBatchDto } from '../../api/generated/api.schemas';
import { listInventoryBalances, listInventoryBatches } from '../../api/generated/inventory';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import BatchPricingPanel from './BatchPricingPanel.vue';
import InventoryBatchesPanel from './InventoryBatchesPanel.vue';
import InventoryMaterialDemandPanel from './InventoryMaterialDemandPanel.vue';
import InventoryTransactions from './InventoryTransactions.vue';
import {
  isMaterialStockView,
  type MaterialAllocationScope,
  type MaterialStockView,
  type OrderLocation,
  type StockLocation,
} from './inventory-navigation';
import { batchStatusMeta, formatInventoryQuantity } from './inventory-presentation';
import { inventoryReadError } from './use-inventory-list';

const props = defineProps<{
  kind: InventoryItemKind;
  location?: StockLocation;
  revision: number;
  showAllocations?: boolean;
}>();
const emit = defineEmits<{
  'open-batch': [id: string];
  'open-order': [direction: InventoryDirection, location: OrderLocation];
  'open-allocations': [scope: MaterialAllocationScope];
  'change-material-view': [view: MaterialStockView];
  'change-trace': [transactionId?: string, correctsTransactionId?: string];
  close: [];
}>();
const auth = useAuthStore();
const canViewPricing = computed(() => auth.hasPermission(batchPricingPermissions.view));
const batchPricing = useTemplateRef('batchPricing');
const generation = auth.sessionGeneration;
const active = ref(true);
const visible = computed(() => active.value && Boolean(props.location));
const loading = ref(false);
const error = ref('');
const contentLocation = shallowRef<StockLocation>();
const material = shallowRef<InventoryBalanceDto>();
const batch = shallowRef<InventoryBatchDto>();
const reads = useLatestReadRequest(() => (loading.value = false));
const targetKey = computed(() => contentKey(props.location));
const title = computed(() => (contentLocation.value?.batchId ? '库存批次详情' : '物料库存明细'));
let loadedBatchRevision: number | undefined;
let loadedMaterialRevision: number | undefined;

watch(
  () => props.location,
  (location) => {
    if (location) {
      if (targetKey.value !== contentKey(contentLocation.value)) error.value = '';
      contentLocation.value = location;
    }
  },
  { immediate: true },
);

watch(
  [targetKey, visible, () => props.revision],
  ([target, open], previous) => {
    if (!target || !open) {
      reads.invalidate();
    } else if (!hasCurrentTarget()) {
      void load();
    } else if (target !== previous?.[0]) {
      reads.invalidate();
    }
  },
  { immediate: true },
);

onActivated(() => void nextTick(() => (active.value = reads.isActive())));
onDeactivated(() => (active.value = false));

function contentKey(location?: StockLocation): string {
  if (location?.batchId) return `batch:${location.batchId}`;
  return location?.materialVariantId ? `material:${location.materialVariantId}` : '';
}

function hasCurrentTarget(): boolean {
  const location = props.location;
  if (!location) return false;
  return location.batchId
    ? batch.value?.id === location.batchId && loadedBatchRevision === props.revision
    : material.value?.materialVariantId === location.materialVariantId &&
        loadedMaterialRevision === props.revision;
}

async function load(): Promise<void> {
  const location = props.location;
  if (!location || !visible.value || !reads.isActive()) return;
  const { batchId, materialVariantId } = location;
  const key = targetKey.value;
  const revision = props.revision;
  const read = reads.begin(
    () => auth.sessionGeneration === generation && visible.value && targetKey.value === key,
  );
  loading.value = true;
  error.value = '';
  try {
    if (batchId) {
      const { data } = await listInventoryBatches(
        { kind: props.kind, batchId, materialVariantId, page: 1, pageSize: 1 },
        { signal: read.signal },
      );
      if (!read.isCurrent()) return;
      batch.value = data.items[0];
      loadedBatchRevision = revision;
      if (!batch.value) error.value = '找不到该库存批次。';
    } else if (materialVariantId) {
      const { data } = await listInventoryBalances(
        { materialVariantId, page: 1, pageSize: 1 },
        { signal: read.signal },
      );
      if (!read.isCurrent()) return;
      material.value = data.items[0];
      loadedMaterialRevision = revision;
      if (!material.value) error.value = '找不到该物料版本。';
    }
  } catch (cause) {
    if (read.isCurrent()) error.value = inventoryReadError(cause, '库存明细未加载，请重试。');
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

function changeMaterialView(value: string | number): void {
  if (isMaterialStockView(value)) emit('change-material-view', value);
}

function openTaskAllocations(taskId: string, taskNo: string): void {
  if (!material.value) return;
  emit('open-allocations', {
    materialVariantId: material.value.materialVariantId,
    taskId,
    label: `${material.value.code} · ${taskNo}`,
  });
}

async function close(): Promise<void> {
  if ((await batchPricing.value?.discard()) === false) return;
  emit('close');
}

async function openOrder(direction: InventoryDirection, order: OrderLocation): Promise<void> {
  if ((await batchPricing.value?.discard()) === false) return;
  emit('open-order', direction, order);
}
</script>

<style scoped>
:global(.inventory-drawer.el-drawer) {
  --el-drawer-padding-primary: clamp(12px, 3vw, 20px);
}
:global(.inventory-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.inventory-drawer-content {
  min-height: 52px;
}
.inventory-drawer-content :deep(.el-descriptions) {
  margin-bottom: 16px;
}
.issuance-state {
  color: var(--el-text-color-secondary);
}
.shortage-value {
  color: var(--el-color-danger);
}
</style>
