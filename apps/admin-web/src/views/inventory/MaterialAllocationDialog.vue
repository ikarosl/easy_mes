<template>
  <RouteDialog
    :model-value="active"
    :title="title"
    width="min(1050px, calc(100% - 24px))"
    body-class="material-allocation-dialog-body"
    :show-close="!submission.submitting.value"
    :close-on-press-escape="!submission.submitting.value"
    :before-close="() => void close()"
  >
    <SubmissionNotice
      :message="submission.failure.value"
      :conflict="submission.conflict.value"
      :unconfirmed="submission.unconfirmed.value"
      :retryable="submission.retryable.value"
      :busy="submission.submitting.value || reviewing"
      :can-refresh="Boolean(action)"
      allow-discard
      @retry="retry"
      @refresh="review"
      @discard="close"
    />
    <InlineHint
      v-if="actionError"
      tone="danger"
      >{{ actionError }}</InlineHint
    >
    <template v-if="action?.kind === 'allocate'">
      <el-descriptions
        :column="2"
        border
      >
        <el-descriptions-item label="生产任务">{{ action.demand.taskNo }}</el-descriptions-item>
        <el-descriptions-item label="工单">{{
          action.demand.workOrderNo || '独立任务'
        }}</el-descriptions-item>
        <el-descriptions-item label="精确物料版本">
          {{ action.demand.variantCode }} · {{ action.demand.materialName }}
        </el-descriptions-item>
        <el-descriptions-item label="本需求可分配">
          {{ formatInventoryQuantity(action.demand.availableToAllocateQuantity) }}
          {{ action.demand.unit }}
        </el-descriptions-item>
      </el-descriptions>
      <el-form
        label-position="top"
        :disabled="locked"
        @submit.prevent
      >
        <el-form-item
          label="添加库存批次"
          :error="showErrors && !allocationLines.length ? '请选择库存批次。' : undefined"
        >
          <RemoteSearchSelect
            :model-value="null"
            :options="batchOptions"
            :loading="batchChoices.loading.value"
            :error="batchChoices.failed.value"
            :has-more="batchChoices.hasMore.value"
            :disabled="allocationLines.length >= inventoryMaxLines"
            placeholder="搜索同一物料版本的可分配批次"
            empty-text="暂无可分配批次"
            paginated
            @update:model-value="addBatch"
            @open="batchChoices.open"
            @search="batchChoices.search"
            @refresh="refreshBatches"
            @load-more="batchChoices.loadMore"
          />
        </el-form-item>
      </el-form>
      <el-table
        :data="allocationLines"
        row-key="batch.id"
        empty-text="请选择本次分配的库存批次"
      >
        <el-table-column
          label="库存批次"
          prop="batch.batchCode"
          min-width="165"
        />
        <el-table-column
          label="可分配"
          min-width="135"
          align="right"
        >
          <template #default="{ row }">{{
            quantityWithUnit(row.batch.availableToAllocateQuantity, action?.demand.unit)
          }}</template>
        </el-table-column>
        <el-table-column
          label="本次分配"
          min-width="168"
        >
          <template #default="{ row }">
            <el-input-number
              v-model="row.quantity"
              :min="1"
              :step="1"
              :max="inventoryMaxQuantity"
              :disabled="locked"
              :aria-label="`分配数量 ${row.batch.batchCode}`"
            />
            <div
              v-if="showErrors && allocationQuantityError(row)"
              class="field-error"
              role="alert"
            >
              {{ allocationQuantityError(row) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="92"
        >
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="locked"
              @click="removeBatch(row.batch.id)"
              >移除</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <InlineHint
        v-if="showErrors && exceedsDemand"
        tone="danger"
        >本次分配合计超过本需求的可分配量。</InlineHint
      >
    </template>
    <template v-else-if="action?.kind === 'release'">
      <InlineHint tone="warning">
        确认释放后，其他任务可分配这部分库存。请填写本次释放数量和原因。
      </InlineHint>
      <el-descriptions
        :column="2"
        border
      >
        <el-descriptions-item label="生产任务">{{ action.allocation.taskNo }}</el-descriptions-item>
        <el-descriptions-item label="库存批次">{{
          action.allocation.batchCode
        }}</el-descriptions-item>
        <el-descriptions-item label="可释放数量">
          {{
            quantityWithUnit(action.allocation.availableToReleaseQuantity, action.allocation.unit)
          }}
        </el-descriptions-item>
        <el-descriptions-item label="待确认领料">
          {{ quantityWithUnit(action.allocation.pendingQuantity, action.allocation.unit) }}
        </el-descriptions-item>
      </el-descriptions>
      <el-form
        label-position="top"
        :disabled="locked"
        @submit.prevent
      >
        <el-form-item
          label="释放数量"
          required
          :error="showErrors ? releaseQuantityError || undefined : undefined"
        >
          <el-input-number
            v-model="releaseQuantity"
            :min="1"
            :step="1"
            :max="inventoryMaxQuantity"
          />
        </el-form-item>
        <el-form-item
          label="释放原因"
          required
          :error="showErrors && !releaseReason.trim() ? '请填写释放原因。' : undefined"
        >
          <el-input
            v-model="releaseReason"
            type="textarea"
            :rows="2"
            :maxlength="inventoryTextLimit"
            show-word-limit
          />
        </el-form-item>
      </el-form>
    </template>
    <template v-else>
      <el-tabs v-model="section">
        <el-tab-pane
          label="任务物料需求"
          name="demands"
        />
        <el-tab-pane
          label="分配记录"
          name="records"
        />
      </el-tabs>
      <InventoryListPanel
        v-if="section === 'demands'"
        v-model:keyword="demandKeyword"
        label="任务物料需求"
        keyword-label="关键字"
        placeholder="搜索任务号、工单号或完整物料编码"
        :loading="demands.loading.value"
        :error="demands.error.value"
        :page="demands.page.value"
        :page-size="demands.pageSize.value"
        :total="demands.result.value?.total"
        compact
        refresh-in-query
        @refresh="demands.load"
        @search="searchDemands"
        @reset="
          demandKeyword = '';
          searchDemands();
        "
        @page-change="demands.changePage"
        @page-size-change="demands.changePageSize"
      >
        <el-table
          v-loading="demands.loading.value"
          class="allocation-demands-table"
          :data="demands.result.value?.items ?? []"
          row-key="demandId"
          :empty-text="demands.error.value ? '任务物料需求未加载' : '暂无未完成物料需求'"
        >
          <el-table-column
            label="任务"
            min-width="144"
          >
            <template #default="{ row }">
              {{ row.taskNo }}
              <div class="secondary-cell">{{ row.workOrderNo || '独立任务' }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="精确物料版本"
            min-width="164"
          >
            <template #default="{ row }">
              {{ row.materialName }}
              <div class="secondary-cell">{{ row.variantCode }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="需求编号 / 类型"
            min-width="120"
          >
            <template #default="{ row }: { row: MaterialAllocationDemandDto }">
              #{{ row.demandId }}
              <div class="secondary-cell">{{ materialRequestKindLabels[row.requestKind] }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="未完成需求"
            min-width="100"
            align="right"
          >
            <template #default="{ row }">{{
              quantityWithUnit(row.outstandingQuantity, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="预留量"
            min-width="90"
            align="right"
          >
            <template #default="{ row }">{{
              quantityWithUnit(row.reservedQuantity, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="需求可分配"
            min-width="108"
            align="right"
          >
            <template #default="{ row }">{{
              quantityWithUnit(row.availableToAllocateQuantity, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="128"
          >
            <template #default="{ row }">
              <el-button
                v-if="canAllocate && row.availableToAllocateQuantity > 0"
                link
                type="primary"
                @click="startAllocation(row)"
                >分配库存</el-button
              >
              <el-button
                link
                type="primary"
                @click="openDemandRecords(row)"
                >记录</el-button
              >
            </template>
          </el-table-column>
        </el-table>
      </InventoryListPanel>
      <InventoryListPanel
        v-else
        v-model:keyword="recordKeyword"
        label="分配记录"
        keyword-label="关键字"
        placeholder="搜索任务号、工单号、批号或完整物料编码"
        :loading="records.loading.value"
        :error="records.error.value"
        :page="records.page.value"
        :page-size="records.pageSize.value"
        :total="records.result.value?.total"
        compact
        refresh-in-query
        @refresh="records.load"
        @search="searchRecords"
        @reset="
          recordKeyword = '';
          searchRecords();
        "
        @page-change="records.changePage"
        @page-size-change="records.changePageSize"
      >
        <template
          v-if="recordsDemand"
          #actions
        >
          <el-tag
            closable
            @close="clearDemandRecords"
            >{{ recordsDemand.taskNo }} · {{ recordsDemand.variantCode }}</el-tag
          >
        </template>
        <el-table
          v-loading="records.loading.value"
          :data="records.result.value?.items ?? []"
          row-key="id"
          :empty-text="records.error.value ? '分配记录未加载' : '暂无分配记录'"
        >
          <el-table-column
            label="任务与物料"
            min-width="160"
          >
            <template #default="{ row }">
              {{ row.taskNo }}
              <div class="secondary-cell">{{ row.workOrderNo || '独立任务' }}</div>
              <div class="secondary-cell">{{ row.variantCode }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="库存批次"
            prop="batchCode"
            min-width="125"
          />
          <el-table-column
            label="分配与实领"
            min-width="127"
          >
            <template #default="{ row }">
              <div>分配 {{ quantityWithUnit(row.allocatedQuantity, row.unit) }}</div>
              <div>实领 {{ quantityWithUnit(row.issuedQuantity, row.unit) }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="预留与释放"
            min-width="137"
          >
            <template #default="{ row }">
              <div>预留 {{ quantityWithUnit(row.reservedQuantity, row.unit) }}</div>
              <div>已释放 {{ quantityWithUnit(row.releasedQuantity, row.unit) }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="待确认领料"
            min-width="106"
            align="right"
          >
            <template #default="{ row }">{{
              quantityWithUnit(row.pendingQuantity, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="可释放量"
            min-width="91"
            align="right"
          >
            <template #default="{ row }">{{
              quantityWithUnit(row.availableToReleaseQuantity, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="分配时间"
            min-width="166"
          >
            <template #default="{ row }">{{ formatInventoryTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column
            v-if="canRelease"
            label="操作"
            width="80"
          >
            <template #default="{ row }">
              <el-button
                v-if="row.availableToReleaseQuantity > 0"
                link
                type="primary"
                @click="startRelease(row)"
                >释放</el-button
              >
            </template>
          </el-table-column>
        </el-table>
      </InventoryListPanel>
    </template>
    <template
      v-if="action"
      #footer
    >
      <el-button
        :disabled="submission.submitting.value"
        @click="backToList"
      >
        返回列表
      </el-button>
      <el-button
        type="primary"
        :disabled="locked"
        :loading="submission.submitting.value"
        @click="save"
      >
        {{ action.kind === 'allocate' ? '确认分配' : '确认释放' }}
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  inventoryMaxLines,
  inventoryMaxQuantity,
  materialAllocationPermissions,
} from '@mes/contracts/inventory';
import { materialRequestKindLabels } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, onActivated, onDeactivated, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type {
  AllocateMaterialResultDto,
  InventoryBatchDto,
  InventoryCommandResultDto,
  MaterialAllocationDemandDto,
  MaterialAllocationDto,
} from '../../api/generated/api.schemas';
import { listInventoryBatchOptions } from '../../api/generated/inventory';
import {
  allocateInventoryMaterial,
  listInventoryMaterialAllocationDemands,
  listInventoryMaterialAllocations,
  releaseInventoryMaterialAllocation,
} from '../../api/generated/material-allocations';
import InlineHint from '../../components/InlineHint.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import InventoryListPanel from './InventoryListPanel.vue';
import { inventoryTextLimit } from './inventory-draft';
import { inventoryRouteNames, type MaterialAllocationScope } from './inventory-navigation';
import { formatInventoryQuantity, formatInventoryTime } from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';

type AllocationAction =
  | { kind: 'allocate'; demand: MaterialAllocationDemandDto }
  | { kind: 'release'; allocation: MaterialAllocationDto };

interface AllocationLine {
  batch: InventoryBatchDto;
  quantity?: number | null;
}

const props = defineProps<{ scope: MaterialAllocationScope; revision: number }>();
const emit = defineEmits<{ close: []; changed: [] }>();
const auth = useAuthStore();
const canAllocate = computed(() => auth.hasPermission(materialAllocationPermissions.allocate));
const canRelease = computed(() => auth.hasPermission(materialAllocationPermissions.release));
const generation = auth.sessionGeneration;
const active = ref(true);
let disposed = false;
const section = ref<'demands' | 'records'>(props.scope.batchId ? 'records' : 'demands');
const action = shallowRef<AllocationAction>();
const title = computed(() => {
  const label =
    action.value?.kind === 'allocate'
      ? '分配库存'
      : action.value?.kind === 'release'
        ? '释放库存分配'
        : '库存分配';
  return props.scope.label ? `${label} · ${props.scope.label}` : label;
});
const allocationLines = ref<AllocationLine[]>([]);
const releaseQuantity = ref<number | null>();
const releaseReason = ref('');
const showErrors = ref(false);
const reviewing = ref(false);
const actionError = ref('');
const reviewReads = useLatestReadRequest(() => (reviewing.value = false));
const submission = useIdempotentSubmission<AllocateMaterialResultDto | InventoryCommandResultDto>(
  {
    isCurrent: () =>
      !disposed &&
      auth.sessionGeneration === generation &&
      auth.hasPermission(materialAllocationPermissions.view),
    isActive: () => active.value,
  },
  (result) => ('ids' in result ? result.ids.length > 0 : Boolean(result.id)),
  'transport',
);
const locked = computed(
  () =>
    submission.submitting.value ||
    submission.unconfirmed.value ||
    submission.conflict.value ||
    reviewing.value ||
    Boolean(actionError.value),
);
const dirty = computed(
  () =>
    allocationLines.value.length > 0 ||
    releaseQuantity.value !== undefined ||
    Boolean(releaseReason.value.trim()),
);
const closeStatus = computed(() =>
  submission.submitting.value
    ? 'saving'
    : dirty.value || submission.unconfirmed.value
      ? 'dirty'
      : 'clean',
);
const unregisterCloseGuard = useTabsStore().registerCloseGuard(
  inventoryRouteNames.material,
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
  disposed = true;
  unregisterCloseGuard();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
onActivated(() => (active.value = true));
onDeactivated(() => (active.value = false));

const demandKeyword = ref('');
const recordKeyword = ref('');
let searchedDemand: string | undefined;
let searchedRecord: string | undefined;
const recordsDemand = shallowRef<MaterialAllocationDemandDto>();
const demands = useInventoryList({
  enabled: () => active.value && section.value === 'demands',
  revision: () => props.revision,
  async fetchPage(page, signal) {
    const { data } = await listInventoryMaterialAllocationDemands(
      {
        ...page,
        taskId: props.scope.taskId,
        materialVariantId: props.scope.materialVariantId,
        keyword: searchedDemand,
      },
      { signal },
    );
    return data;
  },
});
const records = useInventoryList({
  enabled: () => active.value && section.value === 'records',
  revision: () => props.revision,
  async fetchPage(page, signal) {
    const { data } = await listInventoryMaterialAllocations(
      {
        ...page,
        taskId: props.scope.taskId,
        batchId: props.scope.batchId,
        materialVariantId: props.scope.materialVariantId,
        demandId: recordsDemand.value?.demandId,
        keyword: searchedRecord,
      },
      { signal },
    );
    return data;
  },
});
const batchChoices = usePagedSearchOptions({
  active: () => active.value && action.value?.kind === 'allocate' && canAllocate.value,
  async fetchPage(query, signal) {
    const current = action.value;
    if (current?.kind !== 'allocate') return { items: [], total: 0 };
    const { data } = await listInventoryBatchOptions(
      {
        ...query,
        kind: 'material',
        materialVariantId: current.demand.materialVariantId,
        batchId: props.scope.batchId,
        positiveAvailableOnly: true,
      },
      { signal },
    );
    return data;
  },
});
const matchingBatches = computed(() => {
  const variantId =
    action.value?.kind === 'allocate' ? action.value.demand.materialVariantId : undefined;
  return batchChoices.items.value.filter(
    (batch) =>
      batch.materialVariantId === variantId &&
      (!props.scope.batchId || batch.id === props.scope.batchId),
  );
});
const batchOptions = computed(() => {
  const selected = new Set(allocationLines.value.map(({ batch }) => batch.id));
  return matchingBatches.value.map((batch) => ({
    value: batch.id,
    label: `${batch.batchCode} · 可分配 ${quantityWithUnit(batch.availableToAllocateQuantity, batch.unit)}`,
    disabled: selected.has(batch.id) || batchLimit(batch) <= 0,
  }));
});
const exceedsDemand = computed(
  () =>
    action.value?.kind === 'allocate' &&
    allocationLines.value.reduce((total, line) => total + (line.quantity ?? 0), 0) >
      action.value.demand.availableToAllocateQuantity,
);
const releaseLimit = computed(() =>
  action.value?.kind === 'release'
    ? Math.min(action.value.allocation.availableToReleaseQuantity, inventoryMaxQuantity)
    : 0,
);
const releaseQuantityError = computed(() =>
  quantityError(releaseQuantity.value, releaseLimit.value, '释放'),
);

function quantityWithUnit(quantity: number | string, unit?: string): string {
  const value = formatInventoryQuantity(quantity);
  return unit ? `${value} ${unit}` : value;
}

function batchLimit(batch: InventoryBatchDto): number {
  return Math.min(Number(batch.availableToAllocateQuantity), inventoryMaxQuantity);
}

function quantityError(quantity: number | null | undefined, limit: number, label: string): string {
  if (quantity == null || !Number.isInteger(quantity) || quantity <= 0)
    return '请填写大于零的整数。';
  return quantity > limit ? `数量超过可${label}上限。` : '';
}

function allocationQuantityError(line: AllocationLine): string {
  return quantityError(line.quantity, batchLimit(line.batch), '分配');
}

function searchDemands(): void {
  searchedDemand = demandKeyword.value.trim() || undefined;
  demands.changePage(1);
}

function searchRecords(): void {
  searchedRecord = recordKeyword.value.trim() || undefined;
  records.changePage(1);
}

function openDemandRecords(demand: MaterialAllocationDemandDto): void {
  recordsDemand.value = demand;
  records.result.value = undefined;
  section.value = 'records';
  records.page.value = 1;
  recordKeyword.value = '';
  searchedRecord = undefined;
  void records.load();
}

function clearDemandRecords(): void {
  recordsDemand.value = undefined;
  records.result.value = undefined;
  records.changePage(1);
}

function startAllocation(demand: MaterialAllocationDemandDto): void {
  action.value = { kind: 'allocate', demand };
  void batchChoices.open();
}

function startRelease(allocation: MaterialAllocationDto): void {
  action.value = { kind: 'release', allocation };
}

function addBatch(id: string | null): void {
  const batch = matchingBatches.value.find((item) => item.id === id);
  if (
    !batch ||
    locked.value ||
    batchLimit(batch) <= 0 ||
    allocationLines.value.length >= inventoryMaxLines ||
    allocationLines.value.some((line) => line.batch.id === id)
  )
    return;
  allocationLines.value.push({ batch });
}

function removeBatch(id: string): void {
  allocationLines.value = allocationLines.value.filter(({ batch }) => batch.id !== id);
}

async function refreshBatches(): Promise<void> {
  await batchChoices.refresh();
  const latest = new Map(batchChoices.items.value.map((row) => [row.id, row]));
  for (const line of allocationLines.value) {
    const batch = latest.get(line.batch.id);
    if (batch) line.batch = batch;
  }
}

async function review(): Promise<void> {
  const current = action.value;
  if (!current) return;
  const read = reviewReads.begin(() => active.value && auth.sessionGeneration === generation);
  reviewing.value = true;
  actionError.value = '';
  try {
    if (current.kind === 'allocate') {
      const { data } = await listInventoryMaterialAllocationDemands(
        { demandId: current.demand.demandId, page: 1, pageSize: 1 },
        { signal: read.signal },
      );
      if (action.value !== current || !read.isCurrent()) return;
      const demand = data.items[0];
      if (!demand) {
        actionError.value = '该需求已退出未完成需求，请返回列表核对。';
        return;
      }
      action.value = { kind: 'allocate', demand };
      await refreshBatches();
    } else {
      await records.load();
      if (action.value !== current || !read.isCurrent()) return;
      if (records.error.value) return;
      const allocation = records.result.value?.items.find(
        (row) => row.id === current.allocation.id,
      );
      if (!allocation) {
        actionError.value = '当前页找不到该分配记录，请返回列表重新查询。';
        return;
      }
      action.value = { kind: 'release', allocation };
    }
    if (read.isCurrent()) submission.reset();
  } catch {
    // 请求入口已提示最终错误，保留原输入供核对。
  } finally {
    if (read.isCurrent()) reviewing.value = false;
  }
}

async function save(): Promise<void> {
  const current = action.value;
  if (!current || locked.value) return;
  showErrors.value = true;
  if (current.kind === 'allocate') {
    const { taskId, demandId, version } = current.demand;
    if (
      !canAllocate.value ||
      !allocationLines.value.length ||
      exceedsDemand.value ||
      allocationLines.value.some(allocationQuantityError)
    )
      return;
    const lines = allocationLines.value.map(({ batch, quantity }) => ({
      batchId: batch.id,
      quantity: quantity!,
    }));
    finish(
      await submission.submit((request) =>
        allocateInventoryMaterial({ taskId, demandId, version, lines }, request),
      ),
    );
  } else {
    const { id, taskId, demandId, version } = current.allocation;
    const quantity = releaseQuantity.value;
    const reason = releaseReason.value.trim();
    if (!canRelease.value || quantity == null || releaseQuantityError.value || !reason) return;
    finish(
      await submission.submit((request) =>
        releaseInventoryMaterialAllocation(
          id,
          { taskId, demandId, version, quantity, reason },
          request,
        ),
      ),
    );
  }
}

async function retry(): Promise<void> {
  finish(await submission.retry());
}

function finish(result: AllocateMaterialResultDto | InventoryCommandResultDto | undefined): void {
  if (!result) return;
  if (active.value)
    ElMessage.success(action.value?.kind === 'allocate' ? '已分配库存。' : '已释放分配。');
  clearAction();
  emit('changed');
}

function clearAction(): void {
  reviewReads.invalidate();
  submission.reset();
  action.value = undefined;
  allocationLines.value = [];
  releaseQuantity.value = undefined;
  releaseReason.value = '';
  showErrors.value = false;
  actionError.value = '';
}

async function backToList(): Promise<void> {
  if (await submission.confirmDiscard(dirty.value)) clearAction();
}

async function close(): Promise<void> {
  if (await submission.confirmDiscard(dirty.value)) emit('close');
}
</script>

<style scoped>
:global(.material-allocation-dialog-body .pagination-footer.pagination-footer--compact) {
  flex-direction: row;
  align-items: center;
  min-height: 40px;
  padding: 4px 12px;
}

.el-descriptions,
.inline-hint,
.el-alert {
  margin-bottom: 14px;
}
.secondary-cell {
  color: var(--el-text-color-secondary);
}
.allocation-demands-table :deep(.cell) {
  padding-inline: 8px;
}
.allocation-demands-table :deep(.el-button + .el-button) {
  margin-left: 6px;
}
.field-error {
  color: var(--el-color-danger);
  font-size: var(--el-font-size-small);
}
</style>
