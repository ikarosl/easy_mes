<template>
  <div class="orders-page">
    <section
      class="query-panel"
      aria-label="工单筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="searchOrders"
      >
        <el-form-item label="关键字">
          <el-input
            v-model="query.keyword"
            :maxlength="workOrderMaxLength.keyword"
            clearable
            placeholder="工单号/产品编码/名称"
          />
        </el-form-item>
        <el-form-item label="成品">
          <WorkOrderProductPicker
            v-model="query.productId"
            include-inactive
            :visible="pageActive"
            :scope="scope"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="query.status"
            clearable
            placeholder="全部"
            :value-on-clear="''"
          >
            <el-option
              v-for="item in orderStatusOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="关联任务">
          <el-select
            v-model="query.runningTasks"
            clearable
            placeholder="全部"
            :value-on-clear="''"
          >
            <el-option
              value="yes"
              label="有执行中的任务"
            />
            <el-option
              value="no"
              label="无执行中的任务"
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
        </el-form-item>
      </el-form>
    </section>

    <section
      class="table-panel"
      aria-label="工单列表"
      :aria-busy="loading"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="reviewingList"
            type="primary"
            @click="reviewingList = false"
            >继续编辑</el-button
          >
          <el-button
            v-else-if="canCreate"
            type="primary"
            :icon="Plus"
            :disabled="Boolean(draft)"
            @click="openCreate"
          >
            新增工单
          </el-button>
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
              @click="loadOrders"
            />
          </el-tooltip>
        </template>
      </TableToolbar>

      <el-table
        v-loading="loading"
        :data="result?.items ?? []"
        :row-class-name="orderRowClass"
        :empty-text="listFailed ? '工单列表未加载' : '暂无工单'"
        class="orders-table"
        row-key="id"
      >
        <el-table-column
          label="工单号"
          min-width="160"
        >
          <template #default="{ row }"
            ><strong class="order-no">{{ row.workOrderNo }}</strong></template
          >
        </el-table-column>
        <el-table-column
          label="产品"
          min-width="200"
        >
          <template #default="{ row }">
            <div class="product-name">{{ row.productName }}</div>
            <div
              v-if="row.productCode"
              class="sub-text"
            >
              {{ row.productCode }}
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="工单类型"
          width="120"
        >
          <template #default="{ row }">
            <el-tag
              :type="orderTypeMeta(row.orderType).type"
              size="small"
              >{{ orderTypeMeta(row.orderType).label }}</el-tag
            >
          </template>
        </el-table-column>
        <el-table-column
          label="计划数量"
          min-width="124"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.plannedQuantity, row.unit)
          }}</template>
        </el-table-column>
        <el-table-column
          label="累计已分配"
          min-width="132"
          align="right"
        >
          <template #header>
            <el-tooltip content="累计未取消任务的计划量，包含已结束任务。与实际产出分别统计。">
              <span>累计已分配</span>
            </el-tooltip>
          </template>
          <template #default="{ row }">
            <div>{{ formatQuantity(row.assignedQuantity, row.unit) }}</div>
            <span
              v-if="orderAllocationOverage(row)"
              class="allocation-overage"
              >{{ orderAllocationOverage(row) }}</span
            >
          </template>
        </el-table-column>
        <el-table-column
          label="实际最终产出"
          min-width="210"
        >
          <template #default="{ row }">
            <div
              v-if="row.finalOutput.confirmedOutputCount"
              class="order-output-summary"
            >
              <strong>{{ formatQuantity(row.finalOutput.availableQuantity, row.unit) }}</strong>
              <span>{{ row.finalOutput.confirmedOutputCount }} 次终检确认</span>
              <span>{{
                plannedOutputGapText(row.finalOutput.plannedShortfallQuantity, row.unit)
              }}</span>
            </div>
            <span
              v-else
              class="sub-text"
              >暂无终检确认记录</span
            >
          </template>
        </el-table-column>
        <el-table-column
          label="负责人"
          min-width="126"
        >
          <template #default="{ row }">{{ formatOwner(row) }}</template>
        </el-table-column>
        <el-table-column
          label="客户名称"
          min-width="140"
        >
          <template #default="{ row }">{{ row.customerName || '—' }}</template>
        </el-table-column>
        <el-table-column
          label="计划开始"
          width="110"
          prop="planStartDate"
        />
        <el-table-column
          label="计划完成"
          width="140"
        >
          <template #default="{ row }">
            <div>{{ row.planEndDate }}</div>
            <span :class="['deadline-badge', `deadline-${orderDeadline(row).tone}`]">{{
              orderDeadline(row).label
            }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="110"
        >
          <template #default="{ row }">
            <el-tag
              :type="orderStatusMeta(row.status).type"
              :class="`order-status-${row.status}`"
              effect="light"
            >
              {{ orderStatusMeta(row.status).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="关联任务"
          min-width="160"
        >
          <template #default="{ row }">
            <div
              v-if="orderTaskProgress(row.taskProgress).length"
              class="order-task-summary"
            >
              <span
                v-for="entry in orderTaskProgress(row.taskProgress)"
                :key="entry.label"
                >{{ entry.label }} {{ entry.count }}</span
              >
            </div>
            <span
              v-else
              class="sub-text"
              >暂无关联任务</span
            >
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          :width="actionColumnWidth"
          fixed="right"
        >
          <template #default="{ row }">
            <div class="order-row-actions">
              <el-button
                link
                type="primary"
                @click="openDetail(row)"
                >查看</el-button
              >
              <el-button
                v-if="canUpdate"
                link
                type="primary"
                :loading="loadingEditId === row.id"
                :disabled="row.status !== 'draft' || Boolean(draft)"
                @click="openEdit(row)"
              >
                编辑
              </el-button>
              <el-button
                v-if="canTransition"
                link
                type="primary"
                :disabled="row.status !== 'draft' || Boolean(draft)"
                @click="openTransition(row, 'release')"
              >
                下达
              </el-button>
              <el-dropdown
                v-if="canTransition"
                trigger="click"
                :disabled="!hasMoreActions(row) || Boolean(draft)"
              >
                <el-button
                  link
                  type="primary"
                  :disabled="!hasMoreActions(row) || Boolean(draft)"
                  >更多</el-button
                >
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-if="row.status === 'released'"
                      @click="openTransition(row, 'complete')"
                      >确认工单完工</el-dropdown-item
                    >
                    <el-dropdown-item
                      v-if="row.status === 'released'"
                      @click="openTransition(row, 'early-close')"
                      >提前关闭工单</el-dropdown-item
                    >
                    <el-dropdown-item
                      v-if="row.status === 'draft'"
                      @click="openTransition(row, 'cancel')"
                      >取消工单</el-dropdown-item
                    >
                    <el-dropdown-item
                      v-if="row.status === 'completed'"
                      @click="openTransition(row, 'archive')"
                      >归档完工工单</el-dropdown-item
                    >
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <PaginationFooter
        :total="result?.total ?? 0"
        :current-page="currentPage"
        :page-size="pageSize"
        :disabled="loading"
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </section>

    <WorkOrderFormDialog
      v-if="draft"
      v-model:fields="draft.fields"
      :visible="pageActive && !reviewingList"
      :order="draft.order"
      :submitting="submitting"
      :field-errors="fieldErrors"
      :failure="saveFailure"
      :latest-order="latestOrder"
      :latest-loading="latestLoading"
      :scope="scope"
      @close="closeDraft"
      @save="saveDraft()"
      @retry="saveDraft(true)"
      @review-list="reviewList"
      @refresh-latest="refreshLatestOrder"
      @use-latest="useLatestOrder"
      @field-change="clearFieldError"
    />
    <WorkOrderDetailDialog
      v-if="detailId"
      :visible="pageActive && !taskFormOrder && !taskAssignment"
      :order="activeOrder"
      :history="detailHistory"
      :loading="detailLoading"
      :detail-failed="detailFailed"
      :output-failed="outputFailed"
      :output-total="outputTotal"
      :can-create-task="canCreateTask"
      :can-update-task="canUpdateTask"
      :can-view-task="canViewTask"
      @close="closeDetail"
      @refresh="refreshDetailAndHistory"
      @create-task="createTaskFromOrder"
      @choose-task="attachExistingTask"
      @move-task="moveTaskFromOrder"
      @unlink-task="unlinkTaskFromOrder"
      @open-task="openTask"
    />
    <TaskFormDialog
      v-if="taskFormOrder"
      ref="taskFormDialog"
      :visible="pageActive"
      :scope="scope"
      :work-order="taskFormOrder"
      @close="taskFormOrder = undefined"
      @saved="onTaskSaved"
    />
    <TaskWorkOrderDialog
      v-if="taskAssignment"
      ref="taskAssignmentDialog"
      :visible="pageActive"
      :scope="scope"
      :work-order="taskAssignment.order"
      :task="taskAssignment.task"
      :unlink="taskAssignment.unlink"
      @close="taskAssignment = undefined"
      @saved="onTaskSaved"
    />
    <WorkOrderTransitionDialog
      v-if="transition"
      v-model:reason="transition.reason"
      :visible="pageActive"
      :transition="transition"
      :can-edit="canUpdate"
      @close="closeTransition"
      @confirm="confirmTransition"
      @edit="editFromTransition"
      @refresh="refreshTransition"
    />
  </div>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import {
  taskPermissions,
  workOrderMaxLength,
  workOrderPermissions,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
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
import type { WorkOrderDetailDto, WorkOrderItemDto } from '../../../api/generated/api.schemas';
import { listWorkOrderOutputs } from '../../../api/generated/work-orders';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import TableToolbar from '../../../components/TableToolbar.vue';
import { useAuthStore } from '../../../stores/auth';
import { useTabsStore } from '../../../stores/tabs';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { useProductionHistory } from '../history/use-production-history';
import TaskFormDialog from '../tasks/TaskFormDialog.vue';
import TaskWorkOrderDialog from '../tasks/TaskWorkOrderDialog.vue';
import { lastTaskChange, publishTaskChange } from '../tasks/task-changes';
import {
  workOrderTaskSubject,
  type ProductionTask,
  type TaskAssignmentSubject,
} from '../tasks/task-requests';
import WorkOrderDetailDialog from './WorkOrderDetailDialog.vue';
import WorkOrderFormDialog from './WorkOrderFormDialog.vue';
import WorkOrderProductPicker from './WorkOrderProductPicker.vue';
import WorkOrderTransitionDialog from './WorkOrderTransitionDialog.vue';
import { useWorkOrderEditor } from './use-work-order-editor';
import {
  useWorkOrderTransitions,
  type WorkOrderTransitionMode,
} from './use-work-order-transitions';
import { useWorkOrdersList } from './use-work-orders-list';
import {
  formatOwner,
  formatQuantity,
  orderAllocationOverage,
  orderDeadline,
  orderStatusMeta,
  orderStatusOptions,
  orderTaskProgress,
  orderTypeMeta,
  plannedOutputGapText,
  workOrderAllowsTaskChanges,
} from './work-order-presentation';
import {
  readWorkOrder,
  showWorkOrderReadError,
  type WorkOrderPageScope,
} from './work-order-requests';

defineOptions({ name: 'ProductionOrdersPage' });

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const sessionGeneration = auth.sessionGeneration;
const pageActive = ref(true);
let disposed = false;
const scope: WorkOrderPageScope = {
  isCurrent: () =>
    !disposed &&
    auth.sessionGeneration === sessionGeneration &&
    auth.hasPermission(workOrderPermissions.view),
  isActive: () => pageActive.value,
};
const canCreate = computed(() => auth.hasPermission(workOrderPermissions.create));
const canUpdate = computed(() => auth.hasPermission(workOrderPermissions.update));
const canTransition = computed(() => auth.hasPermission(workOrderPermissions.transition));
const canCreateTask = computed(() => auth.hasPermission(taskPermissions.create));
const canUpdateTask = computed(() => auth.hasPermission(taskPermissions.update));
const canViewTask = computed(() => auth.hasPermission(taskPermissions.view));
const actionColumnWidth = computed(
  () => 86 + (canUpdate.value ? 44 : 0) + (canTransition.value ? 94 : 0),
);

const {
  query,
  currentPage,
  pageSize,
  result,
  loading,
  listFailed,
  loadOrders,
  changePage,
  changePageSize,
  searchOrders,
  resetQuery,
} = useWorkOrdersList(scope);

const detailId = ref<string>();
const detailHistory = useProductionHistory('work-order', detailId, scope);
const activeOrder = shallowRef<WorkOrderDetailDto>();
const detailLoading = ref(false);
const detailFailed = ref(false);
const outputFailed = ref(false);
const outputTotal = ref<number>();
const loadingEditId = ref<string>();
const taskFormOrder = shallowRef<WorkOrderDetailDto>();
const taskAssignment = shallowRef<{
  order: WorkOrderDetailDto;
  task?: TaskAssignmentSubject;
  unlink?: boolean;
}>();
type TaskDialog = { submitting: boolean; dirty: boolean };
const taskFormDialog = useTemplateRef<TaskDialog>('taskFormDialog');
const taskAssignmentDialog = useTemplateRef<TaskDialog>('taskAssignmentDialog');
const taskDialog = computed(() => taskFormDialog.value ?? taskAssignmentDialog.value);
let detailRequest: AbortController | undefined;
let editRequest: AbortController | undefined;
let confirmingDiscard = false;
let refreshAffectedOrderList = false;
let refreshAffectedOrderDetail = false;

const {
  draft,
  submitting,
  fieldErrors,
  saveFailure,
  latestOrder,
  latestLoading,
  reviewingList,
  hasUnsavedDraft,
  openDraft,
  discardDraft,
  clearFieldError,
  saveDraft,
  refreshLatestOrder,
  useLatestOrder,
} = useWorkOrderEditor(scope, applySavedOrder);
const {
  transition,
  openTransition: selectTransition,
  refreshTransition,
  discardTransition,
  confirmTransition,
} = useWorkOrderTransitions(scope, applySavedOrder);

const pendingWrite = computed(
  () => submitting.value || Boolean(transition.value?.submitting || taskDialog.value?.submitting),
);
const pendingChange = computed(
  () =>
    hasUnsavedDraft.value ||
    Boolean(taskDialog.value?.dirty) ||
    Boolean(transition.value?.reason.trim() || transition.value?.needsRefresh),
);
const unregisterCloseGuard = useTabsStore().registerCloseGuard('production-orders', () => {
  if (pendingWrite.value) return 'saving';
  return pendingChange.value ? 'dirty' : 'clean';
});

function orderRowClass({ row }: { row: WorkOrderItemDto }): string {
  return orderDeadline(row).tone === 'overdue' ? 'deadline-overdue-row' : '';
}

function hasMoreActions(row: WorkOrderItemDto): boolean {
  return ['draft', 'released', 'completed'].includes(row.status);
}

function applySavedOrder(order: WorkOrderDetailDto): void {
  if (detailId.value === order.id) {
    activeOrder.value = order;
    detailHistory.refresh();
  }
  void loadOrders();
}

function stopEditRead(): void {
  const request = editRequest;
  editRequest = undefined;
  loadingEditId.value = undefined;
  request?.abort();
}

function openCreate(): void {
  stopEditRead();
  openDraft();
}

function openTransition(row: WorkOrderItemDto, mode: WorkOrderTransitionMode): void {
  stopEditRead();
  selectTransition(row, mode);
}

function openDetail(row: WorkOrderItemDto): void {
  showOrderDetail(row.id);
}

function showOrderDetail(id: string): void {
  stopEditRead();
  if (detailId.value !== id) {
    activeOrder.value = undefined;
    outputTotal.value = undefined;
  }
  detailId.value = id;
  void refreshDetail();
}

function refreshDetailAndHistory(): void {
  void refreshDetail();
  detailHistory.refresh();
}

async function refreshDetail(): Promise<void> {
  const id = detailId.value;
  if (!id || !scope.isCurrent()) return;
  detailRequest?.abort();
  const request = new AbortController();
  detailRequest = request;
  detailLoading.value = true;
  detailFailed.value = false;
  outputFailed.value = false;
  const [detail, outputs] = await Promise.allSettled([
    readWorkOrder(id, request.signal),
    listWorkOrderOutputs(
      id,
      { page: 1, pageSize: 10 },
      { signal: request.signal, skipErrorHandling: true },
    ),
  ]);
  if (detailRequest !== request || detailId.value !== id || !scope.isCurrent()) return;
  detailLoading.value = false;
  if (detail.status === 'rejected') {
    detailFailed.value = true;
    showWorkOrderReadError(detail.reason, '工单详情未加载，请刷新详情重试。', pageActive.value);
    return;
  }
  activeOrder.value = detail.value;
  if (
    outputs.status === 'fulfilled' &&
    Array.isArray(outputs.value.data?.items) &&
    Number.isInteger(outputs.value.data.total)
  ) {
    outputTotal.value = outputs.value.data.total;
  } else {
    outputFailed.value = true;
    if (outputs.status === 'rejected') {
      showWorkOrderReadError(outputs.reason, '产出记录未加载，请刷新详情重试。', pageActive.value);
    }
  }
}

function closeDetail(): void {
  detailRequest?.abort();
  detailRequest = undefined;
  detailId.value = undefined;
  if (route.name === 'production-orders' && route.query.workOrderId) {
    void router.replace({
      name: 'production-orders',
      query: { ...route.query, workOrderId: undefined },
    });
  }
}

function createTaskFromOrder(order: WorkOrderDetailDto): void {
  if (canCreateTask.value && workOrderAllowsTaskChanges(order)) taskFormOrder.value = order;
}

function attachExistingTask(order: WorkOrderDetailDto): void {
  if (canUpdateTask.value && workOrderAllowsTaskChanges(order)) taskAssignment.value = { order };
}

function setTaskAssignment(
  order: WorkOrderDetailDto,
  row: WorkOrderDetailDto['batches'][number],
  unlink: boolean,
): void {
  if (!canUpdateTask.value || !workOrderAllowsTaskChanges(order) || row.status === 'cancelled')
    return;
  const task = workOrderTaskSubject(order, row);
  if (task) taskAssignment.value = { order, task, unlink };
}

function moveTaskFromOrder(
  order: WorkOrderDetailDto,
  row: WorkOrderDetailDto['batches'][number],
): void {
  setTaskAssignment(order, row, false);
}

function unlinkTaskFromOrder(
  order: WorkOrderDetailDto,
  row: WorkOrderDetailDto['batches'][number],
): void {
  setTaskAssignment(order, row, true);
}

function openTask(id: string): void {
  if (canViewTask.value) void router.push({ name: 'production-tasks', query: { taskId: id } });
}

function onTaskSaved(task: ProductionTask, previousWorkOrderId?: string | null): void {
  taskFormOrder.value = undefined;
  taskAssignment.value = undefined;
  refreshOrdersAfterTaskChange(task, previousWorkOrderId);
  publishTaskChange({ task, previousWorkOrderId, origin: 'work-orders' });
}

function refreshOrdersAfterTaskChange(
  task: ProductionTask,
  previousWorkOrderId?: string | null,
): void {
  if (!task.workOrderId && !previousWorkOrderId) return;
  const affectsDetail = Boolean(
    detailId.value &&
    (detailId.value === task.workOrderId || detailId.value === previousWorkOrderId),
  );
  if (affectsDetail) detailHistory.refresh();
  if (!pageActive.value) {
    refreshAffectedOrderList = true;
    refreshAffectedOrderDetail ||= affectsDetail;
    return;
  }
  void loadOrders();
  if (affectsDetail) void refreshDetail();
}

async function openEdit(row: WorkOrderItemDto): Promise<void> {
  if (!canUpdate.value || draft.value || transition.value || !scope.isCurrent()) return;
  editRequest?.abort();
  const request = new AbortController();
  editRequest = request;
  loadingEditId.value = row.id;
  const isLatest = () => editRequest === request && scope.isCurrent();
  try {
    const order = await readWorkOrder(row.id, request.signal);
    if (!isLatest() || !pageActive.value || detailId.value || transition.value) return;
    if (order.status !== 'draft') {
      ElMessage.warning(
        `工单 ${order.workOrderNo} 现为${orderStatusMeta(order.status).label}。请查看最新状态。`,
      );
      void loadOrders();
      return;
    }
    openDraft(order);
  } catch (cause) {
    if (isLatest()) showWorkOrderReadError(cause, '工单未加载，请重新打开编辑。', pageActive.value);
  } finally {
    if (isLatest()) loadingEditId.value = undefined;
  }
}

function editFromTransition(): void {
  const order = transition.value?.order;
  if (!order || transition.value?.submitting) return;
  discardTransition();
  void openEdit(order);
}

async function confirmDiscard(message: string): Promise<boolean> {
  if (confirmingDiscard) return false;
  confirmingDiscard = true;
  try {
    await RouteMessageBox.confirm(message, '放弃当前编辑', {
      type: 'warning',
      confirmButtonText: '放弃',
      cancelButtonText: '继续保留',
    });
    return scope.isCurrent() && pageActive.value;
  } catch {
    return false;
  } finally {
    confirmingDiscard = false;
  }
}

async function closeDraft(): Promise<void> {
  if (submitting.value) return;
  const message =
    saveFailure.value?.kind === 'unconfirmed' ||
    saveFailure.value?.kind === 'blocked' ||
    saveFailure.value?.kind === 'expired'
      ? '提交结果待确认。放弃草稿后，请先核对工单列表，再决定是否重新办理。'
      : '工单资料尚未保存，确定放弃修改吗？';
  if (!hasUnsavedDraft.value || (await confirmDiscard(message))) discardDraft();
}

async function closeTransition(): Promise<void> {
  const action = transition.value;
  if (!action || action.submitting) return;
  if (action.reason.trim() && !(await confirmDiscard('原因尚未保存，确定放弃办理吗？'))) return;
  if (transition.value === action) {
    discardTransition();
    if (action.needsRefresh) void loadOrders();
  }
}

function reviewList(): void {
  reviewingList.value = true;
  void loadOrders();
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

function locateWorkOrder(): void {
  const id = route.query.workOrderId;
  if (
    !pageActive.value ||
    route.name !== 'production-orders' ||
    typeof id !== 'string' ||
    detailId.value === id ||
    draft.value ||
    transition.value ||
    taskFormOrder.value ||
    taskAssignment.value
  )
    return;
  if (/^[1-9][0-9]{0,19}$/u.test(id)) showOrderDetail(id);
}

watch(
  [
    () => route.name,
    () => route.query.workOrderId,
    pageActive,
    draft,
    transition,
    taskFormOrder,
    taskAssignment,
  ],
  locateWorkOrder,
  { immediate: true },
);
watch(lastTaskChange, (change) => {
  if (change?.origin === 'tasks' && scope.isCurrent())
    refreshOrdersAfterTaskChange(change.task, change.previousWorkOrderId);
});

watch(
  () => pendingWrite.value || pendingChange.value,
  (pending) => {
    if (pending) window.addEventListener('beforeunload', warnBeforeUnload);
    else window.removeEventListener('beforeunload', warnBeforeUnload);
  },
);

onMounted(loadOrders);
onActivated(() => {
  pageActive.value = true;
  if (refreshAffectedOrderList) {
    refreshAffectedOrderList = false;
    void loadOrders();
  }
  if (refreshAffectedOrderDetail) {
    refreshAffectedOrderDetail = false;
    void refreshDetail();
  }
});
onDeactivated(() => {
  pageActive.value = false;
});
onScopeDispose(() => {
  disposed = true;
  detailRequest?.abort();
  editRequest?.abort();
  unregisterCloseGuard();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<style scoped>
.orders-page {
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
.query-form {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 22px;
}
.query-form :deep(.el-form-item) {
  margin: 0;
}
.query-form :deep(.el-input),
.query-form :deep(.el-select) {
  width: 180px;
}
.query-form .query-actions {
  margin-left: auto;
}
.table-panel {
  overflow: hidden;
}
.table-toolbar {
  align-items: center;
  min-height: 56px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.orders-table :deep(.el-table__header th) {
  height: 48px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}
.orders-table :deep(.el-table__row) {
  height: 48px;
}
.orders-table :deep(.el-table__row.deadline-overdue-row) {
  --el-table-tr-bg-color: #fff7ed;
  --el-table-row-hover-bg-color: #ffefdb;
}
.orders-table :deep(.order-status-released) {
  background: #f5f3ff;
  color: #7254b5;
  border-color: #e8e0f8;
}
.orders-table :deep(.order-status-closed) {
  background: #f0fdfa;
  color: #0f766e;
  border-color: #c3eee9;
}
.order-no,
.product-name {
  color: var(--el-text-color-primary);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.sub-text {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.order-output-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  font-size: 12px;
}
.order-output-summary strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
}
.order-task-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
}
.allocation-overage {
  color: var(--el-color-warning-dark-2);
  font-size: 12px;
}
.deadline-badge {
  display: inline-block;
  margin-top: 4px;
  padding: 0 8px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 20px;
}
.deadline-normal {
  border-color: var(--el-color-primary-light-7);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary-dark-2);
}
.deadline-warning,
.deadline-overdue {
  border-color: var(--el-color-warning-light-7);
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning-dark-2);
}
.order-row-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  white-space: nowrap;
}
.order-row-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
