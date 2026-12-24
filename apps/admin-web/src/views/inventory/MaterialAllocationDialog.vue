<template>
  <RouteDialog
    :model-value="active"
    class="material-allocation-dialog"
    title="库存分配"
    width="min(1240px, calc(100% - 24px))"
    body-class="inline-compact-pagination"
    :show-close="!submission.submitting.value"
    :close-on-press-escape="!submission.submitting.value && !editingFilters"
    :before-close="() => void close()"
  >
    <template #header="{ titleId, titleClass }">
      <WindowFilterHeader
        title="库存分配"
        filter-label="物料筛选"
        :title-id="titleId"
        :title-class="titleClass"
        :filters="activeFilterLabels"
        :expanded="editingFilters"
        :disabled="locked"
        @edit="openFilterEditor"
        @remove="removeWindowFilter"
      />
    </template>
    <AllocationFilterEditor
      v-if="editingFilters"
      :filters="filters"
      :focus-key="filterFocus"
      :disabled="locked"
      @apply="applyFilters"
      @cancel="cancelFilterEdit"
    />
    <InlineHint
      v-if="materialFilterFailure"
      class="submission-notice"
      tone="danger"
      role="status"
    >
      筛选未应用。{{ materialFilterFailure.message }}
      <el-button
        link
        type="primary"
        @click="applyFilters(materialFilterFailure.filters)"
        >重试筛选</el-button
      >
      <el-button
        link
        @click="cancelFilterEdit"
        >取消</el-button
      >
    </InlineHint>
    <SubmissionNotice
      class="submission-notice"
      :message="submission.failure.value"
      :conflict="submission.conflict.value"
      :unconfirmed="submission.unconfirmed.value"
      :retryable="submission.retryable.value"
      :busy="submission.submitting.value || reviewing"
      can-refresh
      allow-discard
      @retry="retry"
      @refresh="review"
      @discard="discardAction"
    />

    <div class="allocation-layout">
      <div
        class="allocation-columns"
        :class="{ 'show-task-detail': showTaskDetail }"
      >
        <section
          class="task-picker"
          aria-labelledby="allocation-tasks"
        >
          <div class="section-header">
            <h3 id="allocation-tasks">生产任务</h3>
            <el-checkbox
              :model-value="filters.onlyPending"
              size="small"
              :disabled="locked"
              @change="searchTasks($event === true)"
              >仅看待分配</el-checkbox
            >
            <InventoryListRefresh
              label="刷新库存分配"
              :loading="
                changingFilters === 'task' ||
                tasks.loading.value ||
                demands.loading.value ||
                records.loading.value
              "
              @refresh="refresh"
            />
          </div>
          <el-form
            class="task-search"
            size="small"
            :disabled="locked"
            @submit.prevent="searchTasks()"
          >
            <el-form-item label="任务号">
              <el-input
                v-model="taskNo"
                placeholder="可输入部分任务号"
                v-bind="textLimit(inventoryMaxLength.keyword)"
                clearable
                @clear="searchTasks()"
              />
            </el-form-item>
            <el-form-item label="工单号">
              <el-input
                v-model="workOrderNo"
                placeholder="可输入部分工单号"
                v-bind="textLimit(inventoryMaxLength.keyword)"
                clearable
                @clear="searchTasks()"
              />
            </el-form-item>
            <el-button
              native-type="submit"
              type="primary"
              >查询</el-button
            >
            <el-button @click="resetTasks">重置</el-button>
          </el-form>
          <InlineHint
            v-if="taskFilterFailure"
            tone="danger"
            role="status"
          >
            查询未应用。{{ taskFilterFailure.message }}
            <el-button
              link
              type="primary"
              @click="applyTaskFilters(taskFilterFailure.filters)"
              >重试查询</el-button
            >
            <el-button
              link
              @click="cancelTaskQuery"
              >取消</el-button
            >
          </InlineHint>
          <InlineHint
            v-if="tasks.error.value"
            tone="danger"
            >{{ tasks.error.value }}</InlineHint
          >
          <div
            v-loading="tasks.loading.value || changingFilters === 'task'"
            class="task-rows"
          >
            <ul v-if="tasks.result.value?.items.length">
              <li
                v-for="task in tasks.result.value.items"
                :key="task.taskId"
              >
                <button
                  type="button"
                  class="task-choice"
                  :aria-pressed="selectedTaskId === task.taskId"
                  :disabled="locked"
                  @click="selectTask(task)"
                >
                  <strong>{{ task.taskNo }}</strong>
                  <span>{{ task.productCode }} · {{ task.productName }}</span>
                  <span class="task-meta secondary">
                    <span>{{ task.workOrderNo || '独立任务' }}</span>
                    <span>待分配 {{ task.pendingDemandCount }} 条</span>
                  </span>
                </button>
              </li>
            </ul>
            <p
              v-else-if="!tasks.loading.value && !tasks.error.value"
              class="empty-row"
            >
              {{ filters.onlyPending ? '没有符合条件的待分配任务' : '没有符合条件的任务' }}
            </p>
          </div>
          <PaginationFooter
            v-if="(tasks.result.value?.total ?? 0) > tasks.pageSize.value"
            :current-page="tasks.page.value"
            :page-size="tasks.pageSize.value"
            :disabled="tasks.loading.value || locked"
            :total="tasks.result.value?.total"
            total-suffix="项任务"
            :show-page-size="false"
            layout="prev, pager, next"
            compact
            @page-change="tasks.changePage"
          />
        </section>

        <section
          class="task-detail"
          aria-label="任务物料需求与分配"
        >
          <el-empty
            v-if="!selectedTaskId"
            description="选择生产任务后查看物料需求"
            :image-size="84"
          />
          <template v-else>
            <section
              class="demand-pane"
              aria-labelledby="allocation-demands"
            >
              <div class="section-header">
                <div class="detail-heading">
                  <h3 id="allocation-demands">物料需求</h3>
                  <span class="secondary">{{ selectedTaskLabel }}</span>
                </div>
                <el-button
                  class="change-task"
                  @click="showTaskDetail = false"
                  >更换任务</el-button
                >
              </div>
              <InlineHint
                v-if="demands.error.value"
                tone="danger"
              >
                {{ demands.error.value }}
                <el-button
                  link
                  type="primary"
                  :disabled="locked"
                  @click="demands.load()"
                  >重试需求查询</el-button
                >
              </InlineHint>
              <el-table
                v-loading="demands.loading.value || changingFilters === 'material'"
                class="demand-table"
                max-height="max(96px, 36cqh)"
                :data="demands.result.value?.items ?? []"
                row-key="demandId"
                :row-class-name="demandRowClass"
                :empty-text="demands.error.value ? '需求未加载' : '该任务暂无符合条件的物料需求'"
                @row-click="selectDemand"
              >
                <el-table-column
                  label="物料编码 / 名称"
                  min-width="170"
                >
                  <template #default="{ row }">
                    <el-button
                      link
                      type="primary"
                      :disabled="locked"
                      :aria-pressed="selectedDemand?.demandId === row.demandId"
                      :aria-label="'选择需求 #' + row.demandId + ' ' + row.materialCode"
                      @click.stop="selectDemand(row)"
                      >{{ row.materialCode }}</el-button
                    >
                    <div class="secondary">{{ row.materialName }}</div>
                  </template>
                </el-table-column>
                <el-table-column
                  label="需求编号 / 来源"
                  min-width="104"
                >
                  <template #default="{ row }: { row: MaterialAllocationDemandDto }">
                    #{{ row.demandId }}
                    <div class="secondary">{{ materialRequestKindLabels[row.requestKind] }}</div>
                  </template>
                </el-table-column>
                <el-table-column
                  label="需求量"
                  min-width="82"
                  align="right"
                >
                  <template #default="{ row }">{{
                    quantityWithUnit(row.requestedQuantity, row.unit)
                  }}</template>
                </el-table-column>
                <el-table-column
                  label="已分配"
                  min-width="82"
                  align="right"
                >
                  <template #default="{ row }">{{
                    quantityWithUnit(row.reservedQuantity, row.unit)
                  }}</template>
                </el-table-column>
                <el-table-column
                  label="待分配"
                  min-width="82"
                  align="right"
                >
                  <template #default="{ row }">{{
                    quantityWithUnit(row.availableToAllocateQuantity, row.unit)
                  }}</template>
                </el-table-column>
              </el-table>
              <PaginationFooter
                v-if="(demands.result.value?.total ?? 0) > demands.pageSize.value"
                :current-page="demands.page.value"
                :page-size="demands.pageSize.value"
                :total="demands.result.value?.total"
                total-suffix="条需求"
                :disabled="demands.loading.value || locked"
                :show-page-size="false"
                layout="prev, pager, next"
                compact
                @page-change="changeDemandPage"
              />
            </section>

            <section
              v-if="selectedDemand"
              :key="selectedDemand.demandId"
              class="selected-demand"
              aria-labelledby="allocation-records"
            >
              <div class="section-header">
                <div class="detail-heading">
                  <h3 id="allocation-records">批次分配</h3>
                  <span>{{ selectedDemand.materialCode }} · {{ selectedDemand.materialName }}</span>
                  <span class="demand-id secondary">需求 #{{ selectedDemand.demandId }}</span>
                </div>
                <InventoryListRefresh
                  label="刷新当前需求和分配记录"
                  :loading="
                    changingFilters === 'material' ||
                    demands.loading.value ||
                    records.loading.value ||
                    reviewing
                  "
                  @refresh="refreshDemand"
                />
              </div>
              <el-form
                v-if="
                  canAllocate &&
                  (selectedDemand.availableToAllocateQuantity > 0 ||
                    selectedBatch ||
                    allocationQuantity != null)
                "
                class="batch-allocation-form"
                label-position="top"
                :disabled="locked || Boolean(releasingId)"
                @submit.prevent="allocate"
              >
                <el-form-item
                  label="库存批次"
                  :error="showErrors && !selectedBatch ? '请选择库存批次。' : undefined"
                >
                  <RemoteSearchSelect
                    :model-value="selectedBatch?.id ?? null"
                    :missing-selection-label="selectedBatch ? batchLabel(selectedBatch) : undefined"
                    :options="batchOptions"
                    :loading="batchChoices.loading.value"
                    :error="batchChoices.failed.value"
                    :has-more="batchChoices.hasMore.value"
                    placeholder="搜索库存批号"
                    empty-text="暂无可分配批次"
                    paginated
                    @update:model-value="selectBatch"
                    @open="batchChoices.open"
                    @search="batchChoices.search"
                    @refresh="refreshBatches"
                    @load-more="batchChoices.loadMore"
                  />
                </el-form-item>
                <el-form-item
                  label="分配数量"
                  :error="showErrors ? allocationQuantityError || undefined : undefined"
                >
                  <div class="batch-quantity">
                    <el-input-number
                      v-model="allocationQuantity"
                      :min="1"
                      :max="inventoryMaxQuantity"
                      :step="1"
                      :precision="0"
                    />
                    <span>{{ selectedDemand.unit }}</span>
                  </div>
                </el-form-item>
                <el-button
                  native-type="submit"
                  type="primary"
                  :loading="submission.submitting.value && !releasingId"
                  :disabled="locked || Boolean(releasingId) || selectionUnavailable"
                  >分配</el-button
                >
              </el-form>
              <InlineHint
                v-if="records.error.value"
                tone="danger"
                >{{ records.error.value }}</InlineHint
              >
              <div
                v-loading="records.loading.value"
                class="records-scroll"
                tabindex="0"
              >
                <table
                  class="allocation-records"
                  aria-label="分配记录"
                >
                  <thead>
                    <tr>
                      <th scope="col">分配编号</th>
                      <th scope="col">库存批次</th>
                      <th
                        scope="col"
                        class="numeric"
                      >
                        分配数量
                      </th>
                      <th
                        scope="col"
                        class="numeric"
                      >
                        有效已领
                      </th>
                      <th scope="col">状态</th>
                      <th scope="col">领料单号</th>
                      <th
                        v-if="canRelease"
                        scope="col"
                      >
                        操作
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="!records.result.value?.items.length">
                      <td
                        :colspan="canRelease ? 7 : 6"
                        class="empty-row"
                      >
                        {{ records.error.value ? '分配记录未加载' : '暂无分配记录' }}
                      </td>
                    </tr>
                    <template
                      v-for="row in records.result.value?.items ?? []"
                      :key="row.id"
                    >
                      <tr :class="{ 'releasing-row': releasingId === row.id }">
                        <td>#{{ row.id }}</td>
                        <td>{{ row.batchCode }}</td>
                        <td class="numeric">
                          {{ quantityWithUnit(row.allocatedQuantity, row.unit) }}
                        </td>
                        <td class="numeric">
                          {{ quantityWithUnit(row.issuedQuantity, row.unit) }}
                        </td>
                        <td>
                          <el-tag
                            size="small"
                            :type="allocationStatusTone[row.status]"
                            >{{ materialAllocationStatusLabels[row.status] }}</el-tag
                          >
                          <div
                            v-if="row.releasedAt"
                            class="secondary release-date"
                          >
                            {{ formatInventoryTime(row.releasedAt) }}
                          </div>
                        </td>
                        <td>
                          <el-button
                            v-if="row.issueOrder && canViewIssues"
                            link
                            type="primary"
                            :disabled="locked"
                            @click="$emit('open-order', row.issueOrder.id)"
                            >{{ row.issueOrder.orderNo }}</el-button
                          >
                          <span v-else-if="row.issueOrder">{{ row.issueOrder.orderNo }}</span>
                          <span
                            v-else
                            class="secondary"
                            >—</span
                          >
                        </td>
                        <td v-if="canRelease">
                          <el-button
                            v-if="row.status === 'allocated' || row.status === 'pending'"
                            link
                            type="danger"
                            :aria-label="'释放分配 #' + row.id"
                            :aria-expanded="releasingId === row.id"
                            :disabled="
                              row.status !== 'allocated' ||
                              locked ||
                              selectionUnavailable ||
                              records.loading.value ||
                              Boolean(records.error.value) ||
                              releasingId === row.id
                            "
                            @click="startRelease(row)"
                            >释放</el-button
                          >
                          <span
                            v-else
                            class="secondary"
                            >—</span
                          >
                        </td>
                      </tr>
                      <tr
                        v-if="canRelease && releasingId === row.id"
                        class="release-confirmation"
                      >
                        <td colspan="7">
                          <el-form
                            :disabled="locked"
                            label-position="top"
                            @submit.prevent="release(row)"
                          >
                            <p>
                              确认整笔解除分配 #{{ row.id }} 的占料
                              {{ quantityWithUnit(row.allocatedQuantity, row.unit) }}？
                            </p>
                            <el-form-item label="释放原因（选填）">
                              <el-input
                                v-model="releaseReason"
                                v-bind="textLimit(inventoryMaxLength.reason)"
                                clearable
                              />
                            </el-form-item>
                            <el-button
                              type="danger"
                              native-type="submit"
                              :loading="submission.submitting.value"
                              :disabled="
                                row.status !== 'allocated' ||
                                selectionUnavailable ||
                                records.loading.value ||
                                Boolean(records.error.value)
                              "
                              >确认释放</el-button
                            >
                            <el-button @click="clearAction">取消</el-button>
                          </el-form>
                        </td>
                      </tr>
                    </template>
                  </tbody>
                </table>
              </div>
              <PaginationFooter
                v-if="(records.result.value?.total ?? 0) > records.pageSize.value"
                :current-page="records.page.value"
                :page-size="records.pageSize.value"
                :total="records.result.value?.total"
                total-suffix="条分配"
                :disabled="records.loading.value || locked"
                :show-page-size="false"
                layout="prev, pager, next"
                compact
                @page-change="changeRecordPage"
              />
            </section>
          </template>
        </section>
      </div>
    </div>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  inventoryMaxLength,
  inventoryMaxQuantity,
  materialAllocationPermissions,
  materialAllocationStatusLabels,
  productionIssuePermissions,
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
  MaterialAllocationTaskDto,
} from '../../api/generated/api.schemas';
import { listInventoryBatchOptions } from '../../api/generated/inventory';
import {
  allocateInventoryMaterial,
  listInventoryMaterialAllocationDemands,
  listInventoryMaterialAllocations,
  listInventoryMaterialAllocationTasks,
  releaseInventoryMaterialAllocation,
} from '../../api/generated/material-allocations';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import WindowFilterHeader from '../../components/WindowFilterHeader.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import InventoryListRefresh from './InventoryListRefresh.vue';
import AllocationFilterEditor from './AllocationFilterEditor.vue';
import {
  emptyAllocationFilters,
  type AllocationFilters,
  type AllocationMaterialFilters,
} from './allocation-filters';
import { readAllocationSelectionPage } from './allocation-selection-page';
import { textLimit } from '../../text-limit';
import { inventoryRouteNames, type MaterialAllocationScope } from './inventory-navigation';
import { formatInventoryQuantity, formatInventoryTime } from './inventory-presentation';
import { inventoryReadError, useInventoryList } from './use-inventory-list';

const props = defineProps<{
  scope: MaterialAllocationScope;
  revision: number;
  visible: boolean;
}>();
const emit = defineEmits<{ close: []; changed: []; 'open-order': [id: string] }>();
const allocationStatusTone = {
  allocated: 'primary',
  pending: 'warning',
  issued: 'success',
  released: 'info',
} as const;

const auth = useAuthStore();
const generation = auth.sessionGeneration;
const pageActive = ref(true);
const active = computed(() => pageActive.value && props.visible);
const canAllocate = computed(() => auth.hasPermission(materialAllocationPermissions.allocate));
const canRelease = computed(() => auth.hasPermission(materialAllocationPermissions.release));
const canViewIssues = computed(() => auth.hasPermission(productionIssuePermissions.view));
let disposed = false;
onActivated(() => (pageActive.value = true));
onDeactivated(() => (pageActive.value = false));

const filters = shallowRef<AllocationFilters>({
  ...emptyAllocationFilters(),
  materialId: props.scope.materialId,
  itemKeyword: props.scope.materialCode ?? '',
  batchId: props.scope.batchId,
  batchCode: props.scope.batchCode ?? '',
  taskNo: props.scope.taskNo ?? '',
});
const taskNo = ref(filters.value.taskNo);
const workOrderNo = ref(filters.value.workOrderNo);
const editingFilters = ref(false);
const filterFocus = ref<string>();
type TaskFilters = Pick<AllocationFilters, 'taskNo' | 'workOrderNo' | 'onlyPending'>;
const changingFilters = ref<'task' | 'material'>();
const taskFilterFailure = shallowRef<{ filters: TaskFilters; message: string }>();
const materialFilterFailure = shallowRef<{ filters: AllocationMaterialFilters; message: string }>();
const filterReads = useLatestReadRequest(() => (changingFilters.value = undefined));
const taskReadsActive = computed(() => active.value && changingFilters.value !== 'task');
const materialReadsActive = computed(() => active.value && changingFilters.value !== 'material');
watch(active, (showing) => {
  if (!showing) filterReads.invalidate();
});
const activeFilterLabels = computed(() => {
  const { materialId, itemKeyword, batchCode, demandId } = filters.value;
  return [
    { key: 'itemKeyword', label: materialId ? '物料编码' : '物料', value: itemKeyword },
    { key: 'batchCode', label: '库存批号', value: batchCode },
    { key: 'demandId', label: '需求编号', value: demandId && '#' + demandId },
  ].filter((field) => field.value);
});
const selectedTaskId = ref(props.scope.taskId);
const selectedTask = shallowRef<MaterialAllocationTaskDto>();
const showTaskDetail = ref(Boolean(selectedTaskId.value));
const selectedDemand = shallowRef<MaterialAllocationDemandDto>();
const selectedBatch = shallowRef<InventoryBatchDto>();
const allocationQuantity = ref<number | null>();
const showErrors = ref(false);
const releasingId = ref<string>();
const releaseReason = ref('');
const reviewing = ref(false);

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
    Boolean(changingFilters.value),
);
const dirty = computed(() =>
  Boolean(selectedBatch.value || allocationQuantity.value != null || releaseReason.value.trim()),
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

type AllocationPageQuery = { page: number; pageSize: number };
type AllocationReadOptions = { signal: AbortSignal; skipErrorHandling?: boolean };

function windowQuery(scope: AllocationMaterialFilters) {
  return {
    materialId: scope.materialId,
    itemKeyword: scope.materialId ? undefined : scope.itemKeyword || undefined,
    batchId: scope.batchId,
    batchCode: scope.batchId ? undefined : scope.batchCode || undefined,
  };
}

function readTasks(
  page: AllocationPageQuery,
  scope: TaskFilters,
  options: AllocationReadOptions,
  retainedId?: string,
) {
  const query = {
    ...page,
    taskNo: scope.taskNo || undefined,
    workOrderNo: scope.workOrderNo || undefined,
    onlyPending: scope.onlyPending || undefined,
  };
  return readAllocationSelectionPage<MaterialAllocationTaskDto>(
    page.page,
    async (page) => (await listInventoryMaterialAllocationTasks({ ...query, page }, options)).data,
    retainedId,
    (row) => row.taskId,
  );
}

function readDemands(
  taskId: string,
  page: AllocationPageQuery,
  scope: AllocationMaterialFilters,
  options: AllocationReadOptions,
  retainedId?: string,
) {
  const query = { ...page, ...windowQuery(scope), taskId, demandId: scope.demandId || undefined };
  return readAllocationSelectionPage<MaterialAllocationDemandDto>(
    page.page,
    async (page) =>
      (await listInventoryMaterialAllocationDemands({ ...query, page }, options)).data,
    retainedId,
    (row) => row.demandId,
  );
}

function readRecords(
  demand: MaterialAllocationDemandDto,
  page: AllocationPageQuery,
  scope: AllocationMaterialFilters,
  options: AllocationReadOptions,
  retainedId?: string,
) {
  const { taskId, demandId } = demand;
  const query = { ...page, ...windowQuery(scope), taskId, demandId };
  return readAllocationSelectionPage<MaterialAllocationDto>(
    page.page,
    async (page) => (await listInventoryMaterialAllocations({ ...query, page }, options)).data,
    retainedId,
    (row) => row.id,
  );
}

const tasks = useInventoryList({
  enabled: () => taskReadsActive.value,
  revision: () => props.revision,
  fetchPage(page, signal) {
    return readTasks(page, filters.value, { signal });
  },
});
const selectedTaskLabel = computed(() => {
  const task =
    tasks.result.value?.items.find((item) => item.taskId === selectedTaskId.value) ??
    selectedTask.value;
  if (task) return [task.taskNo, task.workOrderNo || '独立任务'].join(' · ');
  if (selectedDemand.value)
    return [selectedDemand.value.taskNo, selectedDemand.value.workOrderNo || '独立任务'].join(
      ' · ',
    );
  if (selectedTaskId.value === props.scope.taskId) return props.scope.taskNo;
});

const demands = useInventoryList({
  enabled: () => materialReadsActive.value && Boolean(selectedTaskId.value),
  revision: () => props.revision,
  fetchPage(page, signal) {
    return readDemands(selectedTaskId.value!, page, filters.value, { signal });
  },
});
const records = useInventoryList({
  enabled: () => materialReadsActive.value && Boolean(selectedDemand.value),
  revision: () => props.revision,
  fetchPage(page, signal) {
    return readRecords(selectedDemand.value!, page, filters.value, { signal });
  },
});
watch(
  materialReadsActive,
  (enabled) => {
    if (!enabled) return;
    if (
      selectedTaskId.value &&
      !demands.result.value &&
      !demands.loading.value &&
      !demands.error.value
    )
      void demands.load();
    if (
      selectedDemand.value &&
      !records.result.value &&
      !records.loading.value &&
      !records.error.value
    )
      void records.load();
  },
  { flush: 'post' },
);
const selectionUnavailable = computed(
  () =>
    Boolean(materialFilterFailure.value || demands.error.value) ||
    demands.loading.value ||
    !demands.result.value?.items.some((row) => row.demandId === selectedDemand.value?.demandId),
);
const batchChoices = usePagedSearchOptions({
  active: () =>
    active.value &&
    canAllocate.value &&
    (selectedDemand.value?.availableToAllocateQuantity ?? 0) > 0,
  async fetchPage({ keyword, ...page }, signal) {
    const { data } = await listInventoryBatchOptions(
      {
        ...page,
        kind: 'material',
        materialId: selectedDemand.value!.materialId,
        batchId: filters.value.batchId,
        scopedBatchCode: filters.value.batchId ? undefined : filters.value.batchCode || undefined,
        batchCode: keyword,
        positiveAvailableToAllocateOnly: true,
      },
      { signal },
    );
    return data;
  },
});
const batchOptions = computed(() =>
  batchChoices.items.value
    .filter((batch) => batch.materialId === selectedDemand.value?.materialId)
    .map((batch) => ({ value: batch.id, label: batchLabel(batch) })),
);

const allocationQuantityError = computed(() => {
  const quantity = allocationQuantity.value;
  if (quantity == null || !Number.isInteger(quantity) || quantity <= 0)
    return '请填写大于零的整数。';
  const batch = selectedBatch.value;
  if (batch && quantity > Number(batch.availableToAllocateQuantity))
    return '数量超过本批可分配量。';
  if (quantity > (selectedDemand.value?.availableToAllocateQuantity ?? 0))
    return '数量超过本需求待分配量。';
  return '';
});

watch(demands.result, (value) => {
  if (!value || changingFilters.value === 'material') return;
  const latest = value.items.find((row) => row.demandId === selectedDemand.value?.demandId);
  if (latest || !dirty.value) setDemand(latest ?? value.items[0]);
});

function quantityWithUnit(quantity: number | string, unit: string): string {
  return formatInventoryQuantity(quantity) + ' ' + unit;
}

function batchLabel(batch: InventoryBatchDto): string {
  return (
    batch.batchCode + ' · 可分配 ' + quantityWithUnit(batch.availableToAllocateQuantity, batch.unit)
  );
}

function demandRowClass({ row }: { row: MaterialAllocationDemandDto }): string {
  return row.demandId === selectedDemand.value?.demandId ? 'selected-demand-row' : '';
}

function openFilterEditor(key?: string): void {
  filterFocus.value = key;
  editingFilters.value = true;
}

function cancelFilterEdit(): void {
  editingFilters.value = false;
  materialFilterFailure.value = undefined;
}

function cancelTaskQuery(): void {
  taskFilterFailure.value = undefined;
  taskNo.value = filters.value.taskNo;
  workOrderNo.value = filters.value.workOrderNo;
}

function removeWindowFilter(key: string): void {
  if (key !== 'itemKeyword' && key !== 'batchCode' && key !== 'demandId') return;
  const { materialId, itemKeyword, batchId, batchCode, demandId } = filters.value;
  void applyFilters({
    materialId: key === 'itemKeyword' ? undefined : materialId,
    itemKeyword,
    batchId: key === 'batchCode' ? undefined : batchId,
    batchCode,
    demandId,
    [key]: '',
  });
}

function searchTasks(onlyPending = filters.value.onlyPending): void {
  void applyTaskFilters({
    taskNo: taskNo.value.trim(),
    workOrderNo: workOrderNo.value.trim(),
    onlyPending,
  });
}

function resetTasks(): void {
  taskNo.value = '';
  workOrderNo.value = '';
  searchTasks(false);
}

function applyPage<T>(
  list: ReturnType<typeof useInventoryList<T>>,
  page: (AllocationPageQuery & { items: T[]; total: number }) | undefined,
): void {
  if (!page) return;
  list.page.value = page.page;
  list.result.value = page;
  list.error.value = '';
}

async function applyTaskFilters(next: TaskFilters): Promise<void> {
  if (locked.value || !active.value || !filterReads.isActive()) return;
  taskFilterFailure.value = undefined;

  const read = filterReads.begin(() => active.value && auth.sessionGeneration === generation);
  const taskId = selectedTaskId.value;
  changingFilters.value = 'task';
  try {
    const page = await readTasks(
      { page: 1, pageSize: tasks.pageSize.value },
      next,
      { signal: read.signal, skipErrorHandling: true },
      taskId,
    );
    if (!read.isCurrent()) return;
    const taskExcluded = taskId && !page.items.some((row) => row.taskId === taskId);
    if (taskExcluded && dirty.value && !(await submission.confirmDiscard(dirty.value))) {
      if (read.isCurrent()) cancelTaskQuery();
      return;
    }
    if (!read.isCurrent()) return;

    filters.value = { ...filters.value, ...next };
    taskNo.value = next.taskNo;
    workOrderNo.value = next.workOrderNo;
    applyPage(tasks, page);
    if (taskExcluded) {
      selectedTaskId.value = undefined;
      selectedTask.value = undefined;
      showTaskDetail.value = false;
      demands.result.value = undefined;
      demands.error.value = '';
      setDemand(undefined);
    }
  } catch (cause) {
    if (read.isCurrent()) {
      const message = inventoryReadError(cause, '查询失败，请重试。');
      if (message) taskFilterFailure.value = { filters: next, message };
    }
  } finally {
    if (read.isCurrent()) filterReads.invalidate();
  }
}

async function applyFilters(next: AllocationMaterialFilters): Promise<void> {
  if (locked.value || !active.value || !filterReads.isActive()) return;
  const previous = filters.value;
  const batchChanged = previous.batchCode !== next.batchCode || previous.batchId !== next.batchId;
  const stockScopeChanged =
    previous.itemKeyword !== next.itemKeyword ||
    previous.materialId !== next.materialId ||
    batchChanged;
  if (!stockScopeChanged && previous.demandId === next.demandId) {
    cancelFilterEdit();
    return;
  }

  const read = filterReads.begin(() => active.value && auth.sessionGeneration === generation);
  const options = { signal: read.signal, skipErrorHandling: true };
  materialFilterFailure.value = undefined;
  changingFilters.value = 'material';
  const taskId = selectedTaskId.value;
  const demand = selectedDemand.value;
  const releaseId = releasingId.value;
  try {
    // 查询成功并确认可以保留或放弃草稿后，再更新当前条件和列表。
    const demandPage = taskId
      ? await readDemands(
          taskId,
          { page: 1, pageSize: demands.pageSize.value },
          next,
          options,
          demand?.demandId,
        )
      : undefined;
    if (!read.isCurrent()) return;

    const retainedDemand = demandPage?.items.find((row) => row.demandId === demand?.demandId);
    const checkedBatch =
      retainedDemand && batchChanged && (next.batchId || next.batchCode)
        ? selectedBatch.value
        : undefined;
    const [recordPage, batchPage] = await Promise.all([
      retainedDemand && stockScopeChanged
        ? readRecords(
            retainedDemand,
            { page: 1, pageSize: records.pageSize.value },
            next,
            options,
            releaseId,
          )
        : undefined,
      checkedBatch
        ? listInventoryBatchOptions(
            {
              page: 1,
              pageSize: 1,
              kind: 'material',
              materialId: checkedBatch.materialId ?? undefined,
              batchId: next.batchId ?? checkedBatch.id,
              scopedBatchCode: next.batchId ? undefined : next.batchCode,
            },
            options,
          ).then((result) => result.data)
        : undefined,
    ]);
    if (!read.isCurrent()) return;

    const retainedBatch = batchPage?.items.find((row) => row.id === checkedBatch?.id);
    const releaseExcluded =
      releaseId && recordPage && !recordPage.items.some((row) => row.id === releaseId);
    const actionExcluded = Boolean(
      (demand && !retainedDemand) || (checkedBatch && !retainedBatch) || releaseExcluded,
    );
    if (actionExcluded && dirty.value && !(await submission.confirmDiscard(dirty.value))) return;
    if (!read.isCurrent()) return;

    changingFilters.value = undefined;
    filters.value = { ...filters.value, ...next };
    cancelFilterEdit();
    applyPage(demands, demandPage);
    if (batchChanged) batchChoices.items.value = [];
    if (retainedDemand && actionExcluded) clearAction();
    if (retainedBatch) selectedBatch.value = retainedBatch;
    setDemand(retainedDemand ?? demandPage?.items[0]);
    if (recordPage) {
      applyPage(records, recordPage);
      if (batchChanged) void batchChoices.open();
    }
  } catch (cause) {
    if (read.isCurrent()) {
      const message = inventoryReadError(cause, '查询失败，请重试。');
      if (message) materialFilterFailure.value = { filters: next, message };
    }
  } finally {
    if (read.isCurrent()) filterReads.invalidate();
  }
}

async function selectTask(task: MaterialAllocationTaskDto): Promise<void> {
  if (locked.value) return;
  if (task.taskId !== selectedTaskId.value) {
    if (!(await submission.confirmDiscard(dirty.value))) return;
    setDemand(undefined);
    demands.result.value = undefined;
    selectedTaskId.value = task.taskId;
    demands.changePage(1);
  }
  selectedTask.value = task;
  showTaskDetail.value = true;
}

function setDemand(demand: MaterialAllocationDemandDto | undefined): void {
  const previousId = selectedDemand.value?.demandId;
  selectedDemand.value = demand;
  if (demand?.demandId === previousId) return;
  clearAction();
  records.result.value = undefined;
  if (!demand) return;
  records.changePage(1);
  void batchChoices.open();
}

async function selectDemand(demand: MaterialAllocationDemandDto): Promise<void> {
  if (locked.value || demands.loading.value || selectedDemand.value?.demandId === demand.demandId)
    return;
  if (!(await submission.confirmDiscard(dirty.value))) return;
  setDemand(demand);
}

async function changeDemandPage(page: number): Promise<void> {
  if (!(await submission.confirmDiscard(dirty.value))) return;
  setDemand(undefined);
  demands.changePage(page);
}

async function changeRecordPage(page: number): Promise<void> {
  if (releasingId.value && !(await submission.confirmDiscard(Boolean(releaseReason.value.trim()))))
    return;
  releasingId.value = undefined;
  releaseReason.value = '';
  records.changePage(page);
}

function selectBatch(batchId: string | null): void {
  selectedBatch.value = batchChoices.items.value.find((row) => row.id === batchId);
}

async function refreshBatches(): Promise<void> {
  await batchChoices.refresh();
  const batch = selectedBatch.value;
  if (!batch) return;
  const latest = batchChoices.items.value.find((row) => row.id === batch.id);
  if (latest) selectedBatch.value = latest;
}

function refreshDemand(): void {
  if (changingFilters.value === 'material') return;
  void demands.load();
  void records.load();
  void refreshBatches();
}

function refresh(): void {
  void tasks.load();
  refreshDemand();
}

async function startRelease(row: MaterialAllocationDto): Promise<void> {
  if (locked.value || selectionUnavailable.value || !canRelease.value || row.status !== 'allocated')
    return;
  if (!(await submission.confirmDiscard(dirty.value))) return;
  clearAction();
  releasingId.value = row.id;
}

async function allocate(): Promise<void> {
  const demand = selectedDemand.value;
  const batch = selectedBatch.value;
  const quantity = allocationQuantity.value;
  showErrors.value = true;
  if (
    !canAllocate.value ||
    locked.value ||
    releasingId.value ||
    selectionUnavailable.value ||
    !demand ||
    !batch ||
    quantity == null ||
    allocationQuantityError.value
  )
    return;
  const { taskId, demandId, version } = demand;
  finish(
    await submission.submit((request) =>
      allocateInventoryMaterial(
        { taskId, demandId, version, lines: [{ batchId: batch.id, quantity }] },
        request,
      ),
    ),
  );
}

async function release(row: MaterialAllocationDto): Promise<void> {
  if (
    !canRelease.value ||
    locked.value ||
    selectionUnavailable.value ||
    releasingId.value !== row.id ||
    row.status !== 'allocated' ||
    records.loading.value ||
    records.error.value
  )
    return;
  const { id, taskId, demandId, version } = row;
  const reason = releaseReason.value.trim() || undefined;
  finish(
    await submission.submit((request) =>
      releaseInventoryMaterialAllocation(id, { taskId, demandId, version, reason }, request),
    ),
  );
}

async function review(): Promise<void> {
  const previousDemandPage = demands.result.value;
  const previousRecordPage = records.result.value;
  reviewing.value = true;
  await Promise.all([demands.load(), records.load(), refreshBatches()]);
  reviewing.value = false;
  if (
    active.value &&
    demands.result.value !== previousDemandPage &&
    records.result.value !== previousRecordPage &&
    !selectionUnavailable.value &&
    !records.error.value
  )
    submission.reset();
}

async function retry(): Promise<void> {
  finish(await submission.retry());
}

function finish(result: AllocateMaterialResultDto | InventoryCommandResultDto | undefined): void {
  if (!result) return;
  if (active.value) ElMessage.success(releasingId.value ? '已释放分配。' : '已分配库存。');
  if (!releasingId.value) records.page.value = 1;
  clearAction();
  emit('changed');
}

function clearAction(): void {
  submission.reset();
  selectedBatch.value = undefined;
  allocationQuantity.value = undefined;
  showErrors.value = false;
  releasingId.value = undefined;
  releaseReason.value = '';
}

async function discardAction(): Promise<void> {
  if (await submission.confirmDiscard(dirty.value)) clearAction();
}

async function close(): Promise<void> {
  if (await confirmClose()) emit('close');
}

function confirmClose(): Promise<boolean> {
  return submission.confirmDiscard(dirty.value);
}

defineExpose({ confirmClose });
</script>

<style scoped>
:global(.route-dialog-overlay > .el-overlay-dialog > .el-dialog.material-allocation-dialog) {
  --el-dialog-padding-primary: 12px;
  height: calc(100% - 16px);
  max-height: none;
}
:global(.el-dialog.material-allocation-dialog > .el-dialog__body) {
  display: flex;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
}
.submission-notice {
  flex-shrink: 0;
  margin-bottom: 12px;
}
.allocation-layout {
  container-type: size;
  flex: 1;
  min-height: 0;
}
.allocation-columns {
  display: grid;
  grid-template-columns: 224px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  height: 100%;
}
.task-picker,
.task-detail {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.task-picker {
  padding-right: 10px;
  border-right: 1px solid var(--el-border-color-lighter);
}
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  margin-bottom: 4px;
}
.section-header h3 {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: 15px;
}
.detail-heading,
.task-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
}
.detail-heading h3,
.task-meta > :last-child {
  white-space: nowrap;
}
.task-search {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 6px;
}
.task-search .el-form-item {
  grid-column: 1 / -1;
  margin-bottom: 0;
}
.task-search .el-button {
  margin-left: 0;
}
.task-rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.task-rows ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.task-choice {
  display: grid;
  gap: 2px;
  width: 100%;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-regular);
  font: inherit;
  line-height: 1.35;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.task-choice:enabled:hover,
.task-choice[aria-pressed='true'] {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}
.task-choice[aria-pressed='true'] strong {
  color: var(--el-color-primary);
}
.secondary,
.empty-row {
  color: var(--el-text-color-secondary);
}
.secondary {
  font-size: var(--el-font-size-extra-small);
  line-height: 1.35;
}
.empty-row {
  text-align: center;
}
.demand-pane {
  max-height: 50%;
  overflow-y: auto;
}
.demand-table :deep(.el-table__cell) {
  padding-block: 4px;
}
.demand-table :deep(.cell) {
  line-height: 20px;
}
.demand-table :deep(.el-table__row) {
  cursor: pointer;
}
.demand-table :deep(.selected-demand-row > td.el-table__cell) {
  background-color: var(--el-color-primary-light-9);
}
.selected-demand {
  flex: 1;
  min-height: 0;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--el-border-color-lighter);
  overflow-y: auto;
}
.demand-id {
  white-space: nowrap;
}
.batch-allocation-form {
  display: grid;
  grid-template-columns: minmax(0, 300px) auto auto;
  justify-content: start;
  align-items: start;
  gap: 10px;
}
.batch-allocation-form > .el-button {
  margin-top: 26px;
}
.batch-allocation-form :deep(.el-form-item__label) {
  margin-bottom: 4px;
}
.batch-allocation-form :deep(.el-form-item:not(.is-error)) {
  margin-bottom: 8px;
}
.batch-quantity {
  display: flex;
  align-items: center;
  gap: 6px;
}
.records-scroll {
  overflow-x: auto;
  min-height: 50px;
}
.allocation-records {
  width: 100%;
  border-collapse: collapse;
}
.allocation-records th,
.allocation-records td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
}
.allocation-records th {
  color: var(--el-text-color-secondary);
  font-weight: 600;
}
.allocation-records .numeric {
  text-align: right;
}
.allocation-records .empty-row {
  text-align: center;
}
.release-date {
  margin-top: 2px;
  font-size: 12px;
}
.releasing-row,
.release-confirmation {
  background: var(--el-fill-color-lighter);
}
.release-confirmation td {
  white-space: normal;
}
.release-confirmation form {
  position: sticky;
  inset-inline-start: 8px;
  width: min(100%, 480px, calc(100cqi - 16px));
}
.release-confirmation p {
  margin: 0 0 8px;
}
.release-confirmation .el-input {
  max-width: 340px;
}
.change-task {
  display: none;
}
@container (max-width: 760px) {
  .allocation-columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .task-picker {
    padding-right: 0;
    border-right: 0;
  }
  .task-detail,
  .show-task-detail .task-picker {
    display: none;
  }
  .show-task-detail .task-detail {
    display: flex;
  }
  .change-task {
    display: block;
  }
}
@container (max-width: 490px) {
  .batch-allocation-form {
    grid-template-columns: auto 1fr;
  }
  .batch-allocation-form > :first-child {
    grid-column: 1 / -1;
  }
}
</style>
