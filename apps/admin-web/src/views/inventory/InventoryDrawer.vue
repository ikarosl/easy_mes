<template>
  <el-drawer
    :model-value="Boolean(location) && (active || keepOpenOnTabSwitch)"
    :title="title"
    size="min(860px, 100%)"
    append-to="body"
    :append-to-body="false"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :close-on-press-escape="active"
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
          class="batch-overview"
          :column="2"
          border
        >
          <el-descriptions-item label="库存批号">{{ batch.batchCode }}</el-descriptions-item>
          <el-descriptions-item
            label="批次状态"
            class-name="batch-status"
          >
            <span class="batch-status-content">
              <el-tag :type="batchStatusMeta(batch.batchStatus).type">{{
                batchStatusMeta(batch.batchStatus).label
              }}</el-tag>
              <BatchStatusActions
                ref="batchStatus"
                :key="batch.id"
                :batch="batch"
                :enabled="visible"
                :reload="load"
                @saved="batchSaved(true)"
              />
            </span>
          </el-descriptions-item>
          <el-descriptions-item :label="inventoryItemKindLabels[kind]"
            >{{ batch.code }} · {{ batch.name }}</el-descriptions-item
          >
          <el-descriptions-item label="基本单位">{{ batch.unit }}</el-descriptions-item>
          <el-descriptions-item
            v-if="batch.materialId"
            label="供应商"
            :span="2"
          >
            <BatchSupplierField
              :key="batch.id"
              ref="batchSupplier"
              :batch="batch"
              :enabled="visible"
              :reload="load"
              @saved="batchSaved(false)"
            />
          </el-descriptions-item>
          <el-descriptions-item
            label="批次资料"
            :span="2"
          >
            <BatchDetailsEditor
              :key="batch.id"
              ref="batchDetails"
              :batch="batch"
              :enabled="visible"
              :reload="load"
              @saved="batchSaved(false)"
            />
          </el-descriptions-item>
          <el-descriptions-item label="库存"
            >{{ formatInventoryQuantity(batch.bookQuantity) }}
            {{ batch.unit }}</el-descriptions-item
          >
          <el-descriptions-item
            v-if="kind === 'material'"
            label="可分配"
          >
            {{ formatInventoryQuantity(batch.availableToAllocateQuantity) }} {{ batch.unit }}
          </el-descriptions-item>
          <el-descriptions-item
            v-if="showAllocations && batch.materialId"
            label="库存分配"
          >
            <el-button
              link
              type="primary"
              @click="
                $emit('open-allocations', {
                  materialCode: batch.code,
                  batchCode: batch.batchCode,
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
          @saved="load"
        />
        <el-tabs
          :key="`batch-tabs-${batch.id}`"
          :model-value="contentLocation.batchView"
          @tab-change="changeBatchView"
        >
          <el-tab-pane
            name="transactions"
            label="库存流水"
            lazy
          >
            <InventoryTransactions
              :key="contentLocation.transactionId"
              :batch-id="batch.id"
              :unit="batch.unit"
              :transaction-id="contentLocation.transactionId"
              :enabled="visible && contentLocation.batchView === 'transactions'"
              :revision="revision"
              @open-order="openOrder"
              @clear-trace="$emit('clear-trace')"
            />
          </el-tab-pane>
          <el-tab-pane
            name="history"
            label="变更记录"
            lazy
          >
            <InventoryBatchHistory
              :batch-id="batch.id"
              :enabled="visible && contentLocation.batchView === 'history'"
              :revision="revision"
            />
          </el-tab-pane>
        </el-tabs>
      </template>
      <div
        v-if="material && material.materialId === contentLocation?.materialId"
        v-show="!contentLocation.batchId"
        class="material-detail inline-compact-pagination"
      >
        <dl
          class="material-overview"
          aria-label="物料资料与库存"
        >
          <div>
            <dt>物料编码</dt>
            <dd>{{ material.code }}</dd>
          </div>
          <div>
            <dt>物料名称</dt>
            <dd>{{ material.name }}</dd>
          </div>
          <div>
            <dt>可用库存</dt>
            <dd>
              <el-button
                link
                type="primary"
                @click="$emit('change-material-view', 'available')"
              >
                {{ formatInventoryQuantity(material.availableQuantity) }} {{ material.unit }}
              </el-button>
              <span
                v-if="!material.issuable"
                class="issuance-state"
              >
                当前不可领用（可领用账面量 {{ formatInventoryQuantity(material.issuableQuantity) }}
                {{ material.unit }}）
              </span>
            </dd>
          </div>
          <div>
            <dt>冻结库存</dt>
            <dd>
              <el-button
                link
                type="primary"
                @click="$emit('change-material-view', 'frozen')"
              >
                {{ formatInventoryQuantity(material.frozenQuantity) }} {{ material.unit }}
              </el-button>
            </dd>
          </div>
          <div>
            <dt>已分配</dt>
            <dd>{{ formatInventoryQuantity(material.reservedQuantity) }} {{ material.unit }}</dd>
          </div>
          <div>
            <dt>可分配</dt>
            <dd>
              {{ formatInventoryQuantity(material.availableToAllocateQuantity) }}
              {{ material.unit }}
            </dd>
          </div>
          <div>
            <dt>未完成需求</dt>
            <dd>
              <el-button
                link
                type="primary"
                @click="$emit('change-material-view', 'demand')"
              >
                {{ formatInventoryQuantity(material.outstandingQuantity) }} {{ material.unit }}
              </el-button>
            </dd>
          </div>
          <div>
            <dt>库存缺口</dt>
            <dd>
              <el-button
                link
                :type="material.shortageQuantity === '0' ? 'primary' : 'danger'"
                @click="$emit('change-material-view', 'demand')"
              >
                {{ formatInventoryQuantity(material.shortageQuantity) }} {{ material.unit }}
              </el-button>
            </dd>
          </div>
          <div v-if="showAllocations">
            <dt>库存分配</dt>
            <dd>
              <el-button
                link
                type="primary"
                @click="
                  $emit('open-allocations', {
                    materialCode: material.code,
                  })
                "
                >查看物料分配</el-button
              >
            </dd>
          </div>
        </dl>
        <el-tabs
          :model-value="contentLocation.materialView"
          @tab-change="changeMaterialView"
        >
          <el-tab-pane
            v-for="tab in materialBatchTabs"
            :key="tab.name"
            :label="tab.label"
            :name="tab.name"
            lazy
          >
            <p
              v-if="tab.name === 'frozen'"
              class="frozen-note"
            >
              冻结批次的库存未计入可用库存，不能用于出库或分配。
            </p>
            <InventoryBatchesPanel
              :key="material.materialId"
              :material-view="tab.name"
              kind="material"
              :material-id="material.materialId"
              :enabled="
                visible && !contentLocation.batchId && contentLocation.materialView === tab.name
              "
              :revision="revision"
              @open-batch="(id, view) => $emit('open-batch', id, view)"
              @refresh="load"
            />
          </el-tab-pane>
          <el-tab-pane
            label="需求来源"
            name="demand"
            lazy
          >
            <InventoryMaterialDemandPanel
              :key="material.materialId"
              :material-id="material.materialId"
              :unit="material.unit"
              :enabled="
                visible && !contentLocation.batchId && contentLocation.materialView === 'demand'
              "
              :revision="revision"
              :show-allocations="showAllocations"
              @open-allocations="openTaskAllocations"
              @refresh="load"
            />
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>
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
import BatchDetailsEditor from './BatchDetailsEditor.vue';
import BatchStatusActions from './BatchStatusActions.vue';
import BatchSupplierField from './BatchSupplierField.vue';
import InventoryBatchesPanel from './InventoryBatchesPanel.vue';
import InventoryBatchHistory from './InventoryBatchHistory.vue';
import InventoryMaterialDemandPanel from './InventoryMaterialDemandPanel.vue';
import InventoryTransactions from './InventoryTransactions.vue';
import {
  isMaterialStockView,
  type BatchView,
  type MaterialAllocationScope,
  type MaterialStockView,
  type OrderLocation,
  type StockLocation,
} from './inventory-navigation';
import { batchStatusMeta, formatInventoryQuantity } from './inventory-presentation';
import { inventoryReadError } from './use-inventory-list';

const materialBatchTabs = [
  { name: 'available', label: '可用批次' },
  { name: 'frozen', label: '冻结批次' },
] as const;

const props = defineProps<{
  kind: InventoryItemKind;
  location?: StockLocation;
  revision: number;
  showAllocations?: boolean;
  keepOpenOnTabSwitch?: boolean;
}>();
const emit = defineEmits<{
  'open-batch': [id: string, view: BatchView];
  'change-batch-view': [view: BatchView];
  'open-order': [direction: InventoryDirection, location: OrderLocation];
  'open-allocations': [scope: MaterialAllocationScope];
  'change-material-view': [view: MaterialStockView];
  'clear-trace': [];
  'batch-saved': [balanceChanged: boolean];
  close: [];
}>();
const auth = useAuthStore();
const canViewPricing = computed(() => auth.hasPermission(batchPricingPermissions.view));
const batchPricing = useTemplateRef('batchPricing');
const batchStatus = useTemplateRef('batchStatus');
const batchDetails = useTemplateRef('batchDetails');
const batchSupplier = useTemplateRef('batchSupplier');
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
  return location?.materialId ? `material:${location.materialId}` : '';
}

function hasCurrentTarget(): boolean {
  const location = props.location;
  if (!location) return false;
  return location.batchId
    ? batch.value?.id === location.batchId && loadedBatchRevision === props.revision
    : material.value?.materialId === location.materialId &&
        loadedMaterialRevision === props.revision;
}

async function load(): Promise<InventoryBatchDto | undefined> {
  const location = props.location;
  if (!location || !visible.value || !reads.isActive()) return;
  const { batchId, materialId } = location;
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
        { kind: props.kind, batchId, materialId, page: 1, pageSize: 1 },
        { signal: read.signal },
      );
      if (!read.isCurrent()) return;
      batch.value = data.items[0];
      loadedBatchRevision = revision;
      if (!batch.value) error.value = '找不到该库存批次。';
      return batch.value;
    } else if (materialId) {
      const { data } = await listInventoryBalances(
        { materialId, page: 1, pageSize: 1 },
        { signal: read.signal },
      );
      if (!read.isCurrent()) return;
      material.value = data.items[0];
      loadedMaterialRevision = revision;
      if (!material.value) error.value = '找不到该物料。';
    }
  } catch (cause) {
    if (read.isCurrent()) error.value = inventoryReadError(cause, '库存明细未加载，请重试。');
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

function changeBatchView(value: string | number): void {
  if (value === props.location?.batchView) return;
  if (value === 'history' || value === 'transactions') emit('change-batch-view', value);
}

function changeMaterialView(value: string | number): void {
  if (isMaterialStockView(value)) emit('change-material-view', value);
}

function openTaskAllocations(taskId: string, taskNo: string): void {
  if (!material.value) return;
  emit('open-allocations', {
    materialCode: material.value.code,
    taskId,
    taskNo,
  });
}

function batchSaved(balanceChanged: boolean): void {
  batchPricing.value?.refreshIfIdle();
  emit('batch-saved', balanceChanged);
}

async function discardEdits(): Promise<boolean> {
  if ((await batchStatus.value?.discard()) === false) return false;
  if ((await batchDetails.value?.discard()) === false) return false;
  if ((await batchSupplier.value?.discard()) === false) return false;
  return (await batchPricing.value?.discard()) !== false;
}

async function close(): Promise<void> {
  if (!(await discardEdits())) return;
  emit('close');
}

async function openOrder(direction: InventoryDirection, order: OrderLocation): Promise<void> {
  if (!(await discardEdits())) return;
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
.batch-overview :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.batch-overview :deep(.el-descriptions__label) {
  width: 94px;
}
.batch-overview :deep(.batch-status) {
  width: 23%;
}
.batch-overview :deep(.batch-status .el-descriptions__content) {
  white-space: nowrap;
}
.batch-status-content {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.batch-overview :deep(.el-descriptions__content) {
  overflow-wrap: anywhere;
}
@media (max-width: 480px) {
  .batch-overview :deep(.el-descriptions__label) {
    width: 22%;
  }
}
.frozen-note {
  margin: 0 0 12px;
  color: var(--el-text-color-regular);
  font-size: var(--el-font-size-base);
}
.issuance-state {
  color: var(--el-text-color-secondary);
}
.material-detail {
  container-type: inline-size;
}
.material-overview {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 0 0 12px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
}
.material-overview > div {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 8px;
  padding: 6px 10px;
  line-height: 22px;
  overflow-wrap: anywhere;
}
.material-overview dt {
  color: var(--el-text-color-secondary);
}
.material-overview dd {
  min-width: 0;
  margin: 0;
}
.material-overview :deep(.el-button) {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: start;
}
@container (max-width: 620px) {
  .material-overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
