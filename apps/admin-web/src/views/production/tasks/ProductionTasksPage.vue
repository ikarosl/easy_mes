<template>
  <div class="tasks-page">
    <section
      class="query-panel"
      aria-label="任务筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="searchTasks"
      >
        <el-form-item label="任务号">
          <el-input
            v-model="query.taskNo"
            class="text-filter"
            v-bind="textLimit(workOrderMaxLength.keyword)"
            clearable
            placeholder="可输入部分任务号"
            @clear="searchTasks"
          />
        </el-form-item>
        <el-form-item label="产品">
          <ProductionProductFilter
            v-model:keyword="query.productKeyword"
            v-model:product-id="query.productId"
            task-candidates
            :visible="pageActive"
            :scope="scope"
            @clear="searchTasks"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="query.status"
            class="select-filter"
            clearable
            placeholder="全部"
            :value-on-clear="''"
            @clear="searchTasks"
          >
            <el-option
              v-for="item in stageOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item class="query-actions">
          <el-button
            type="primary"
            native-type="submit"
            :loading="loading"
            >查询</el-button
          >
          <el-button @click="resetQuery">重置</el-button>
          <el-button
            link
            type="primary"
            :aria-expanded="moreFilters"
            @click="moreFilters = !moreFilters"
          >
            {{ moreFilters ? '收起筛选' : '更多筛选'
            }}<span v-if="!moreFilters && extraFilterCount">（{{ extraFilterCount }}）</span>
            <el-icon class="el-icon--right"
              ><ArrowUp v-if="moreFilters" /><ArrowDown v-else
            /></el-icon>
          </el-button>
        </el-form-item>
        <div
          v-if="moreFilters"
          class="extra-filters"
        >
          <el-form-item label="工单号">
            <el-input
              v-model="query.workOrderNo"
              class="text-filter"
              v-bind="textLimit(workOrderMaxLength.keyword)"
              clearable
              placeholder="可输入部分工单号"
              @clear="searchTasks"
            />
          </el-form-item>
          <el-form-item label="产品型号">
            <el-input
              v-model="query.productModel"
              class="text-filter"
              v-bind="textLimit(workOrderMaxLength.keyword)"
              clearable
              placeholder="可输入部分型号"
              @clear="searchTasks"
            />
          </el-form-item>
          <el-form-item label="任务类型">
            <el-select
              v-model="query.taskType"
              class="select-filter"
              clearable
              placeholder="全部"
              :value-on-clear="''"
              @clear="searchTasks"
            >
              <el-option
                v-for="type in workOrderTypes"
                :key="type"
                :label="taskTypeLabels[type]"
                :value="type"
              />
            </el-select>
          </el-form-item>
        </div>
      </el-form>
    </section>

    <section
      class="table-panel"
      aria-label="生产任务列表"
      :aria-busy="loading"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="canCreate"
            type="primary"
            :icon="Plus"
            :disabled="Boolean(mutation)"
            @click="mutation = { type: 'form', mode: 'market' }"
            >新增任务草稿</el-button
          >
        </template>
        <template #tools>
          <el-tooltip
            content="刷新列表"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              aria-label="刷新列表"
              :loading="loading"
              @click="loadTasks"
            />
          </el-tooltip>
        </template>
      </TableToolbar>
      <TableStickyScrollbar
        :table="taskTable"
        aria-label="生产任务列表横向滚动"
      >
        <el-table
          ref="taskTable"
          v-loading="loading"
          :data="result?.items ?? []"
          :empty-text="failed ? '任务列表未加载' : '暂无生产任务'"
          row-key="id"
          class="tasks-table"
        >
          <el-table-column
            label="任务号"
            min-width="175"
          >
            <template #default="{ row }">
              <strong class="task-no">{{ row.taskNo }}</strong>
              <div
                v-if="row.workOrderNo"
                class="sub-text"
              >
                {{ row.workOrderNo }}
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="产品型号 / 关联产品"
            min-width="186"
          >
            <template #default="{ row }">
              <strong class="product-name">{{ row.productModel || '—' }}</strong>
              <div class="product-meta">
                <span class="sub-text">{{ taskProductLabel(row) }}</span>
                <el-tag
                  :type="typeOfTask(row.taskType).type"
                  size="small"
                  >{{ typeOfTask(row.taskType).label }}</el-tag
                >
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="订单数量"
            min-width="120"
            align="right"
          >
            <template #default="{ row }">{{
              formatQuantity(row.plannedQuantity, row.unit)
            }}</template>
          </el-table-column>
          <el-table-column
            label="已确认产出"
            min-width="110"
            align="right"
          >
            <template #default="{ row }">
              {{ formatQuantity(row.finalOutput.availableQuantity, row.unit) }}
            </template>
          </el-table-column>
          <el-table-column
            label="已入库 / 待入库"
            min-width="145"
            align="right"
          >
            <template #default="{ row }">
              {{ formatQuantity(row.finalOutput.inboundQuantity) }} /
              {{ formatQuantity(row.finalOutput.pendingInboundQuantity, row.unit) }}
            </template>
          </el-table-column>
          <el-table-column
            label="状态"
            min-width="132"
          >
            <template #default="{ row }">
              <el-tag :type="taskStatusMeta(row.status).type">{{ taskStage(row) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column
            label="用料情况"
            min-width="126"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                v-if="row.productId != null"
                :aria-label="`查看 ${row.taskNo} 用料需求`"
                @click="openMaterials(row)"
                >{{ taskMaterialLabel(row.materialStatus) }}</el-button
              ><span v-else>—</span>
            </template>
          </el-table-column>
          <el-table-column
            label="计划交期"
            width="115"
          >
            <template #default="{ row }">{{ row.planEndDate || '未设置' }}</template>
          </el-table-column>
          <el-table-column
            label="市场负责人"
            min-width="115"
            ><template #default="{ row }">{{
              row.marketOwnerName || row.marketOwnerId || '—'
            }}</template></el-table-column
          >
          <el-table-column
            label="技术负责人"
            min-width="115"
          >
            <template #default="{ row }">{{ taskOwnerName(row) }}</template>
          </el-table-column>
          <el-table-column
            label="操作"
            :width="actionColumnWidth"
            fixed="right"
          >
            <template #default="{ row }">
              <div class="task-actions">
                <el-button
                  link
                  type="primary"
                  @click="openDetail(row.id)"
                  >详情</el-button
                >
                <el-button
                  v-if="row.releasedAt"
                  link
                  type="primary"
                  @click="openOutput(row)"
                  >产出记录</el-button
                >
                <el-button
                  v-if="!row.ownerId && canEdit(row, 'assign')"
                  link
                  type="primary"
                  @click="openEditor(row, 'assign')"
                  >分派</el-button
                >
                <el-button
                  v-if="row.status === 'draft' && canEdit(row, 'technical')"
                  link
                  type="primary"
                  @click="openEditor(row, 'technical')"
                  >技术准备</el-button
                >
                <el-button
                  v-if="canRun(row, primaryTaskCommand(row))"
                  link
                  type="primary"
                  :loading="actionLoadingId === row.id"
                  :disabled="Boolean(mutation)"
                  @click="openPrimaryAction(row)"
                  >{{ mainAction(row)?.label }}</el-button
                >
                <el-dropdown
                  v-if="hasMoreActions(row)"
                  trigger="click"
                  :disabled="Boolean(mutation)"
                >
                  <el-button
                    link
                    type="primary"
                    :disabled="Boolean(mutation)"
                    >更多<el-icon><ArrowDown /></el-icon
                  ></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item
                        v-if="canEdit(row, 'market')"
                        @click="openEditor(row, 'market')"
                        >编辑市场资料</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="row.ownerId && canEdit(row, 'assign')"
                        @click="openEditor(row, 'assign')"
                        >重新分派</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="row.status !== 'draft' && canEdit(row, 'technical')"
                        @click="openEditor(row, 'technical')"
                        >更正产品</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="canViewShipments && row.releasedAt"
                        @click="openShipments(row)"
                        >发货记录</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="canViewAllocations && row.status !== 'draft'"
                        @click="openAllocations(row)"
                        >库存分配</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="canTransition && row.status === 'pending'"
                        @click="openCommand(row, 'finish')"
                        >{{ taskFinishModeLabels.early }}任务</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="canTransition && canReopen(row)"
                        @click="openCommand(row, 'reopen')"
                        >重新打开任务</el-dropdown-item
                      >
                      <el-dropdown-item
                        v-if="canRun(row, 'cancel') && canCancel(row)"
                        @click="openCommand(row, 'cancel')"
                        >取消任务</el-dropdown-item
                      >
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </TableStickyScrollbar>
      <PaginationFooter
        :total="result?.total ?? 0"
        :current-page="currentPage"
        :page-size="pageSize"
        :disabled="loading"
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </section>

    <TaskDetailDialog
      v-if="detailId"
      ref="detailDialog"
      :visible="pageActive && !taskDialogOpen"
      :task="selectedTask"
      :history="detailHistory"
      :scope="scope"
      :loading="detailLoading"
      :failed="detailFailed"
      :can-view-work-order="canViewWorkOrder"
      :can-view-tracking="canViewTracking"
      :can-view-shipments="canViewShipments"
      :can-view-purchases="canViewPurchases"
      @close="closeDetail"
      @refresh="refreshDetailAndHistory"
      @saved="onTaskSaved"
      @edit="openEditor"
      @command="openCommand"
      @outputs="openOutput"
      @shipments="openShipments"
      @materials="openMaterials"
      @open-work-order="openWorkOrder"
      @open-tracking="openTracking"
      @purchases="openPurchases"
    />
    <TaskFormDialog
      v-if="mutation?.type === 'form'"
      ref="formDialog"
      :mode="mutation.mode"
      :visible="pageActive"
      :task="mutation.task"
      :scope="scope"
      @close="closeMutation"
      @saved="onTaskSaved"
    />
    <TaskLifecycleDialog
      v-if="mutation?.type === 'command'"
      ref="commandDialog"
      :visible="pageActive"
      :task="mutation.task"
      :mode="mutation.command"
      :scope="scope"
      @close="closeMutation"
      @saved="onTaskSaved"
    />
    <TaskOutputDialog
      v-if="outputTask"
      :key="outputTask.id"
      :visible="pageActive"
      :task="outputTask"
      :scope="scope"
      @close="outputTask = undefined"
    />
    <TaskShipmentDialog
      v-if="shipmentTask && canViewShipments"
      :key="shipmentTask.id"
      :visible="pageActive"
      :task="shipmentTask"
      :scope="scope"
      @close="shipmentTask = undefined"
    />
    <TaskMaterialDemandsDialog
      v-if="materialTask"
      :key="materialTask.id"
      ref="materialsDialog"
      :visible="pageActive"
      :task="materialTask"
      :can-update="canUpdate"
      :can-view-purchases="canViewPurchases"
      :scope="scope"
      @close="materialTask = undefined"
      @purchases="openPurchases"
      @changed="refreshAfterMaterialChange"
    />
  </div>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import { useTaskAccess, type TaskFormMode } from './use-task-access';
import { ArrowDown, ArrowUp, Plus, Refresh } from '@element-plus/icons-vue';
import { materialAllocationPermissions, shipmentPermissions } from '@mes/contracts/inventory';
import { purchaseOrderPermissions } from '@mes/contracts/procurement';
import {
  taskFinishModeLabels,
  taskPermissions,
  taskTypeLabels,
  trackingPermissions,
  workOrderMaxLength,
  workOrderPermissions,
  workOrderTypes,
} from '@mes/contracts/production';
import { ElMessage, type TableInstance } from 'element-plus';
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import TableStickyScrollbar from '../../../components/TableStickyScrollbar.vue';
import TableToolbar from '../../../components/TableToolbar.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { useTabsStore } from '../../../stores/tabs';
import { materialAllocationLocation } from '../../inventory/inventory-navigation';
import { useProductionHistory } from '../history/use-production-history';
import { lastOutputChange } from '../output/output-changes';
import ProductionProductFilter from '../work-orders/ProductionProductFilter.vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskDetailDialog from './TaskDetailDialog.vue';
import TaskFormDialog from './TaskFormDialog.vue';
import TaskLifecycleDialog from './TaskLifecycleDialog.vue';
import TaskMaterialDemandsDialog from './TaskMaterialDemandsDialog.vue';
import TaskOutputDialog from './TaskOutputDialog.vue';
import TaskShipmentDialog from './TaskShipmentDialog.vue';
import { publishTaskChange } from './task-changes';
import {
  canChangeTaskWorkOrder,
  taskStage,
  primaryTaskCommand,
  taskCommands,
  taskMaterialLabel,
  taskOwnerName,
  taskProductLabel,
  taskStatusMeta,
  taskStatusOptions,
  typeOfTask,
  type TaskCommand,
} from './task-presentation';
import {
  readProductionTask,
  showTaskReadError,
  type ProductionTask,
  type ProductionTaskItem,
} from './task-requests';
import { useProductionTasksList } from './use-production-tasks-list';

defineOptions({ name: 'ProductionTasksPage' });
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const route = useRoute();
const router = useRouter();
const pageActive = ref(true);
let disposed = false;
const scope: WorkOrderPageScope = {
  isCurrent: () =>
    !disposed && auth.sessionGeneration === generation && auth.hasPermission(taskPermissions.view),
  isActive: () => pageActive.value,
};
const { canEdit, canRun } = useTaskAccess();
const stageOptions = [
  { value: 'unassigned', label: '待分派' },
  { value: 'assigned', label: '待技术准备' },
  ...taskStatusOptions.filter((item) => item.value !== 'draft'),
];
const canCreate = computed(() => auth.hasPermission(taskPermissions.create));
const canUpdate = computed(() => auth.hasPermission(taskPermissions.update));
const canTransition = computed(() => auth.hasPermission(taskPermissions.transition));
const canViewWorkOrder = computed(() => auth.hasPermission(workOrderPermissions.view));
const canViewTracking = computed(() => auth.hasPermission(trackingPermissions.view));
const canViewPurchases = computed(() => auth.hasPermission(purchaseOrderPermissions.view));
const canViewShipments = computed(
  () => auth.hasPermission(taskPermissions.view) && auth.hasPermission(shipmentPermissions.view),
);
const canViewAllocations = computed(
  () =>
    auth.hasPermission(taskPermissions.view) &&
    auth.hasPermission(materialAllocationPermissions.view),
);
const actionColumnWidth = computed(() => {
  if (
    canCreate.value ||
    auth.hasPermission(taskPermissions.assign) ||
    auth.hasPermission(taskPermissions.prepare) ||
    canTransition.value
  )
    return 282;
  return canViewAllocations.value || canViewShipments.value ? 192 : 156;
});

const {
  query,
  result,
  currentPage,
  pageSize,
  loading,
  failed,
  loadTasks,
  changePage,
  changePageSize,
  searchTasks,
  resetQuery,
} = useProductionTasksList(scope);
const moreFilters = ref(false);
const extraFilterCount = computed(
  () =>
    [query.workOrderNo.trim(), query.productModel.trim(), query.taskType].filter(Boolean).length,
);
const detailId = ref<string>();
const detailHistory = useProductionHistory('task', detailId, scope);
const detailLoading = ref(false);
const detailFailed = ref(false);
const selectedTask = shallowRef<ProductionTask>();
const taskTable = ref<TableInstance>();
const outputTask = shallowRef<ProductionTaskItem>();
const shipmentTask = shallowRef<ProductionTaskItem>();
const materialTask = shallowRef<ProductionTaskItem>();
const detailReads = useLatestReadRequest(() => (detailLoading.value = false));
const actionLoadingId = ref<string>();
const actionReads = useLatestReadRequest(() => (actionLoadingId.value = undefined));
let needsListRefresh = false;
let needsDetailRefresh = false;

type Mutation =
  | { type: 'form'; mode: TaskFormMode; task?: ProductionTask }
  | { type: 'command'; task: ProductionTask; command: TaskCommand };
const mutation = shallowRef<Mutation>();
const taskDialogOpen = computed(
  () =>
    !!(
      mutation.value ||
      outputTask.value ||
      materialTask.value ||
      (shipmentTask.value && canViewShipments.value)
    ),
);
type MutationDialog = { submitting: boolean; dirty: boolean };
const detailDialog = useTemplateRef<MutationDialog>('detailDialog');
const pendingSteps = computed(() => detailDialog.value?.dirty || detailDialog.value?.submitting);
const formDialog = useTemplateRef<MutationDialog>('formDialog');
const commandDialog = useTemplateRef<MutationDialog>('commandDialog');
const materialsDialog = useTemplateRef<MutationDialog>('materialsDialog');
const activeMutation = computed(
  () => formDialog.value ?? commandDialog.value ?? materialsDialog.value ?? detailDialog.value,
);
const unregisterCloseGuard = useTabsStore().registerCloseGuard('production-tasks', () => {
  if (activeMutation.value?.submitting) return 'saving';
  return activeMutation.value?.dirty ? 'dirty' : 'clean';
});

function mainAction(task: ProductionTaskItem) {
  const command = primaryTaskCommand(task);
  return command ? taskCommands[command] : undefined;
}
function canReopen(task: ProductionTaskItem): boolean {
  return task.status === 'completed' && canChangeTaskWorkOrder(task);
}
function canCancel(task: ProductionTaskItem): boolean {
  return task.status === 'draft' || task.status === 'pending';
}
function hasMoreActions(task: ProductionTaskItem): boolean {
  return (
    (canViewShipments.value && !!task.releasedAt) ||
    (canViewAllocations.value && task.status !== 'draft') ||
    canEdit(task, 'market') ||
    (!!task.ownerId && canEdit(task, 'assign')) ||
    (task.status !== 'draft' && canEdit(task, 'technical')) ||
    (canRun(task, 'cancel') && canCancel(task)) ||
    (canTransition.value && canReopen(task))
  );
}

function openDetail(id: string): void {
  if (pendingSteps.value || taskDialogOpen.value) return;
  actionReads.invalidate();
  if (detailId.value !== id) selectedTask.value = undefined;
  detailId.value = id;
  void refreshDetail();
}

function refreshDetailAndHistory(): void {
  needsDetailRefresh = false;
  void refreshDetail();
  detailHistory.refresh();
}

async function refreshDetail(): Promise<void> {
  const id = detailId.value;
  if (!id || !scope.isCurrent() || !pageActive.value) return;
  const read = detailReads.begin(() => scope.isCurrent() && detailId.value === id);
  detailLoading.value = true;
  detailFailed.value = false;
  try {
    const task = await readProductionTask(id, read.signal);
    if (read.isCurrent()) selectedTask.value = task;
  } catch (cause) {
    if (!read.isCurrent()) return;
    detailFailed.value = true;
    showTaskReadError(cause, '任务详情未加载，请刷新详情重试。', scope.isActive(), true);
  } finally {
    if (read.isCurrent()) detailLoading.value = false;
  }
}

function closeDetail(): void {
  needsDetailRefresh = false;
  detailReads.invalidate();
  actionReads.invalidate();
  detailId.value = undefined;
  selectedTask.value = undefined;
  if (route.name === 'production-tasks' && route.query.taskId) {
    void router.replace({ name: 'production-tasks', query: { ...route.query, taskId: undefined } });
  }
}

function openWorkOrder(id: string): void {
  if (canViewWorkOrder.value)
    void router.push({ name: 'production-orders', query: { workOrderId: id } });
}

function openTracking(taskId: string): void {
  if (canViewTracking.value) void router.push({ name: 'production-tracking', query: { taskId } });
}

async function openPurchases(task: ProductionTaskItem): Promise<void> {
  if (!canViewPurchases.value) return;
  const failure = await router.push({
    name: 'procurement-orders',
    query: { taskId: task.id, taskNo: task.taskNo, locate: '1' },
  });
  if (!failure) materialTask.value = undefined;
}

function openAllocations(task: ProductionTaskItem): void {
  if (canViewAllocations.value) void router.push(materialAllocationLocation(task.id, task.taskNo));
}

function openOutput(task: ProductionTaskItem): void {
  if (taskDialogOpen.value) return;
  actionReads.invalidate();
  outputTask.value = task;
}

function openShipments(task: ProductionTaskItem): void {
  if (taskDialogOpen.value || !scope.isCurrent() || !canViewShipments.value || !task.releasedAt)
    return;
  actionReads.invalidate();
  shipmentTask.value = task;
}

function openMaterials(task: ProductionTaskItem): void {
  if (taskDialogOpen.value || !scope.isCurrent()) return;
  actionReads.invalidate();
  materialTask.value = task;
}

function refreshAfterMaterialChange(): void {
  refreshAfterChange(materialTask.value?.id);
}

function refreshAfterChange(taskId?: string): void {
  refreshListAfterChange();
  if (!detailId.value || (taskId && detailId.value !== taskId)) return;
  if (pageActive.value && !pendingSteps.value) refreshDetailAndHistory();
  else needsDetailRefresh = true;
}

watch(pendingSteps, (pending) => {
  if (!pending && needsDetailRefresh && pageActive.value) refreshDetailAndHistory();
});

watch(lastOutputChange, (change) => {
  if (change && scope.isCurrent()) refreshAfterChange(change.taskId);
});

async function prepareMutation(
  row: ProductionTaskItem,
  create: (task: ProductionTask) => Mutation | undefined,
): Promise<void> {
  if (taskDialogOpen.value || !scope.isCurrent() || !pageActive.value) return;
  const read = actionReads.begin(
    () => scope.isCurrent() && pageActive.value && !taskDialogOpen.value,
  );
  actionLoadingId.value = row.id;
  try {
    const task = await readProductionTask(row.id, read.signal);
    if (!read.isCurrent()) return;
    if (detailId.value === task.id) selectedTask.value = task;
    const next = create(task);
    if (!next) {
      ElMessage.warning('任务或所属工单的状态已变化，请核对详情。');
      void loadTasks();
      return;
    }
    mutation.value = next;
  } catch (cause) {
    if (read.isCurrent())
      showTaskReadError(cause, '任务未加载，请重新打开办理。', scope.isActive(), true);
  } finally {
    if (!read.signal.aborted) actionLoadingId.value = undefined;
  }
}

function openEditor(row: ProductionTaskItem, mode: TaskFormMode): void {
  if (!canEdit(row, mode)) return;
  void prepareMutation(row, (task) =>
    canEdit(task, mode) ? { type: 'form', task, mode } : undefined,
  );
}
function openCommand(row: ProductionTaskItem, command: TaskCommand): void {
  if (canRun(row, command))
    void prepareMutation(row, (task) =>
      canRun(task, command) ? { type: 'command', task, command } : undefined,
    );
}
function openPrimaryAction(row: ProductionTaskItem): void {
  const command = primaryTaskCommand(row);
  if (command) openCommand(row, command);
}
function closeMutation(): void {
  mutation.value = undefined;
}
function onTaskSaved(task: ProductionTask, previousWorkOrderId?: string | null): void {
  if (detailId.value === task.id) {
    needsDetailRefresh = false;
    detailReads.invalidate();
    selectedTask.value = task;
    detailFailed.value = false;
    detailHistory.refresh();
  }
  mutation.value = undefined;
  refreshListAfterChange();
  publishTaskChange(task.id, task.workOrderId, previousWorkOrderId);
}

function refreshListAfterChange(): void {
  if (pageActive.value) void loadTasks();
  else needsListRefresh = true;
}

function locateTask(): void {
  const id = route.query.taskId;
  if (
    !pageActive.value ||
    route.name !== 'production-tasks' ||
    typeof id !== 'string' ||
    detailId.value === id ||
    taskDialogOpen.value
  )
    return;
  if (!/^[1-9][0-9]{0,19}$/u.test(id)) return;
  if (pendingSteps.value && selectedTask.value) {
    ElMessage.warning(
      `正在调整任务 ${selectedTask.value.taskNo} 的工序，未打开其他任务。请先处理本次调整，再重新打开目标任务。`,
    );
    void router.replace({
      name: 'production-tasks',
      query: { ...route.query, taskId: detailId.value },
    });
    return;
  }
  openDetail(id);
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

watch(
  () => Boolean(activeMutation.value?.dirty || activeMutation.value?.submitting),
  (pending) => {
    if (pending) window.addEventListener('beforeunload', warnBeforeUnload);
    else window.removeEventListener('beforeunload', warnBeforeUnload);
  },
);

watch([() => route.name, () => route.query.taskId, pageActive, taskDialogOpen], locateTask, {
  immediate: true,
});
onMounted(loadTasks);
onActivated(() => {
  pageActive.value = true;
  if (needsListRefresh || (!result.value && !failed.value && !loading.value)) {
    needsListRefresh = false;
    void loadTasks();
  }
  if (needsDetailRefresh && !pendingSteps.value) {
    refreshDetailAndHistory();
  } else if (detailId.value && !selectedTask.value && !detailFailed.value && !detailLoading.value) {
    void refreshDetail();
  }
});
onDeactivated(() => (pageActive.value = false));
onScopeDispose(() => {
  disposed = true;
  unregisterCloseGuard();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<style scoped>
.tasks-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.query-panel,
.table-panel {
  min-width: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.query-panel {
  padding: 16px 20px;
}
.query-form,
.extra-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
}
.extra-filters {
  width: 100%;
}
.query-form :deep(.el-form-item) {
  margin: 0;
}
.text-filter {
  width: 165px;
}
.select-filter {
  width: 125px;
}
.query-form .query-actions {
  margin-left: auto;
}
.table-panel {
  overflow: clip;
}
.table-toolbar {
  align-items: center;
  min-height: 56px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.tasks-table :deep(.el-table__header th) {
  height: 48px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}
.tasks-table :deep(.el-table__row) {
  height: 48px;
}
.task-no,
.product-name {
  color: var(--el-text-color-primary);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.sub-text {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.product-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
}
.task-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
}
.task-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
