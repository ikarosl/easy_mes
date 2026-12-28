<template>
  <main class="purchase-page">
    <section
      class="query-panel"
      aria-label="采购单筛选"
    >
      <el-form
        inline
        class="query-form"
        @submit.prevent="search"
      >
        <el-form-item :label="filter.taskId ? '生产任务号' : '关键词'">
          <el-input
            v-model="keyword"
            class="keyword-filter"
            placeholder="采购单号、供应商或生产任务号"
            v-bind="textLimit(procurementMaxLength.keyword)"
            clearable
            @clear="search"
          />
        </el-form-item>
        <el-form-item
          v-if="filter.demandId"
          label="需求 ID"
          :error="demandIdError"
        >
          <el-input
            v-model="demandId"
            class="demand-filter"
            inputmode="numeric"
            clearable
            @clear="search"
          />
        </el-form-item>
        <el-form-item label="采购来源">
          <el-select
            v-model="source"
            clearable
            placeholder="全部"
            class="source-filter"
          >
            <el-option
              v-for="(label, value) in purchaseSourceLabels"
              :key="value"
              :value="value"
              :label="label"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="status"
            clearable
            placeholder="全部"
            class="status-filter"
          >
            <el-option
              v-for="value in purchaseOrderStatuses"
              :key="value"
              :value="value"
              :label="purchaseOrderStatusLabels[value]"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button
            type="primary"
            native-type="submit"
            :loading="loading"
            >查询</el-button
          >
          <el-button @click="resetSearch">重置</el-button>
        </el-form-item>
      </el-form>
    </section>

    <section
      class="table-panel"
      aria-label="采购单列表"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="reviewing"
            type="primary"
            @click="demandEditor?.reviewing ? demandEditor.resume() : editor?.resume()"
            >继续编辑</el-button
          >
          <el-button
            v-else-if="canCreate"
            type="primary"
            :icon="Plus"
            @click="openCreate"
          >
            独立备料采购
          </el-button>
          <el-button
            v-if="canCreate && !reviewing && auth.hasPermission(inventoryPermissions.view)"
            type="primary"
            :icon="Plus"
            @click="demandEditor?.open()"
            >按需求采购</el-button
          >
        </template>
        <template #tools>
          <el-tooltip content="刷新采购列表">
            <el-button
              :icon="Refresh"
              text
              circle
              :loading="loading"
              aria-label="刷新采购列表"
              @click="refreshList"
            />
          </el-tooltip>
        </template>
      </TableToolbar>
      <el-alert
        v-if="listError"
        :title="listError"
        type="error"
        :closable="false"
      />
      <TableStickyScrollbar
        v-slot="{ viewportWidth }"
        :table="orderTable"
        share-expanded-scroll
        aria-label="采购单列表横向滚动"
      >
        <el-table
          ref="orderTable"
          v-loading="loading"
          :data="orders"
          :row-class-name="orderRowClass"
          :expand-row-keys="expanded"
          row-key="id"
          class="purchase-table"
          :empty-text="listError ? '采购列表未加载' : '暂无采购单'"
          @expand-change="expandChanged"
        >
          <el-table-column
            type="expand"
            width="40"
          >
            <template #default="{ row }">
              <section
                class="expanded-lines table-expanded-viewport"
                :aria-label="`采购单 ${row.purchaseNo} 的明细`"
              >
                <div
                  v-if="details.get(row.id)?.loading && !details.get(row.id)?.order"
                  class="inline-state"
                >
                  正在读取采购明细…
                </div>
                <div
                  v-if="details.get(row.id)?.error"
                  class="inline-state"
                >
                  {{ details.get(row.id)?.error }}
                  <el-button
                    link
                    type="primary"
                    @click="loadExpanded(row.id)"
                    >重试</el-button
                  >
                </div>
                <template v-if="details.get(row.id)?.order">
                  <el-button
                    text
                    :icon="Refresh"
                    :loading="details.get(row.id)?.loading"
                    @click="loadExpanded(row.id)"
                    >刷新明细</el-button
                  >
                  <PurchaseOrderLines
                    pin-actions
                    :order="details.get(row.id)!.order!"
                    :focus-demand-id="filter.demandId"
                    :can-close="canClose && !reviewing"
                    :can-price="canPrice && !reviewing"
                    :anchor-prefix="`list-${row.id}`"
                    @history="(line) => openHistory(row, line)"
                    @inbound="openInbound"
                    @batches="(line) => openLineBatches(row, line)"
                    @action="(type, line) => openListAction(row.id, { type, lineId: line.id })"
                  />
                </template>
              </section>
            </template>
          </el-table-column>
          <el-table-column
            label="采购单号"
            min-width="146"
          >
            <template #default="{ row }"
              ><strong>{{ row.purchaseNo }}</strong></template
            >
          </el-table-column>
          <el-table-column
            label="采购来源"
            width="120"
          >
            <template #default="{ row }">{{ sourceLabel(row) }}</template>
          </el-table-column>
          <el-table-column
            label="生产任务号"
            min-width="151"
          >
            <template #default="{ row }">
              <RouterLink
                v-if="row.taskId && canViewTask"
                :to="{ name: 'production-tasks', query: { taskId: row.taskId } }"
                class="text-action"
                >{{ row.taskNo }}</RouterLink
              >
              <span v-else>{{ row.taskNo ?? '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column
            prop="supplierName"
            label="供应商"
            min-width="135"
          />
          <el-table-column
            label="状态"
            width="94"
          >
            <template #default="{ row }"
              ><el-tag :type="statusType(row)">{{ statusLabel(row) }}</el-tag></template
            >
          </el-table-column>
          <el-table-column
            label="创建时间"
            min-width="164"
          >
            <template #default="{ row }">{{ formatBeijingDateTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column
            label="主单操作"
            :min-width="viewportWidth < 650 ? 150 : viewportWidth < 960 ? 208 : 260"
            fixed="right"
          >
            <template #default="{ row }">
              <div class="order-actions">
                <el-button
                  type="primary"
                  link
                  @click="openDetail(row.id)"
                  >查看</el-button
                >
                <el-button
                  type="primary"
                  link
                  :aria-label="`查看 ${row.purchaseNo} 的变更记录`"
                  @click="openHistory(row)"
                  >变更记录</el-button
                >
                <el-button
                  v-if="canUpdate && row.status === 'draft'"
                  type="primary"
                  link
                  :disabled="reviewing"
                  @click="openListAction(row.id, { type: 'edit' })"
                >
                  编辑
                </el-button>
                <el-button
                  v-if="canPlace && row.status === 'draft'"
                  type="primary"
                  link
                  :disabled="reviewing"
                  @click="openListAction(row.id, { type: 'place' })"
                >
                  正式下单
                </el-button>
                <el-button
                  v-if="canCancel && (row.status === 'draft' || row.status === 'ordered')"
                  type="danger"
                  link
                  :disabled="reviewing"
                  @click="openListAction(row.id, { type: 'cancel' })"
                >
                  取消整单
                </el-button>
                <el-button
                  v-if="canClose && row.status === 'ordered'"
                  type="primary"
                  link
                  :disabled="reviewing"
                  @click="openListAction(row.id, { type: 'close' })"
                >
                  结束整单
                </el-button>
                <el-button
                  v-if="canPrice && (row.status === 'ordered' || row.status === 'completed')"
                  type="primary"
                  link
                  :disabled="reviewing"
                  @click="openListAction(row.id, { type: 'correct-amounts' })"
                >
                  更正金额
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </TableStickyScrollbar>
      <PaginationFooter
        :total="total"
        :current-page="page"
        :page-size="pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @page-change="changePage"
        @update:page-size="changePageSize"
      />
    </section>

    <RouteDialog
      v-if="active"
      :model-value="Boolean(detailId) && !mutationVisible && !batchTarget && !inboundTarget"
      :title="detail ? `采购详情 · ${detail.purchaseNo}` : '采购详情'"
      width="min(1450px, calc(100% - 32px))"
      :transition="{ name: 'dialog-fade', css: false }"
      :before-close="closeDetail"
      @opened="scrollToLine"
    >
      <div
        v-if="detailLoading"
        class="inline-state"
      >
        正在读取采购单…
      </div>
      <el-alert
        v-if="detailError"
        :title="detailError"
        :closable="false"
        type="warning"
      >
        <el-button
          type="primary"
          link
          @click="reloadDetail"
          >刷新采购详情</el-button
        >
      </el-alert>
      <template v-if="detail">
        <el-descriptions
          :column="3"
          border
          class="order-description"
        >
          <el-descriptions-item label="供应商">{{ detail.supplierName }}</el-descriptions-item>
          <el-descriptions-item label="状态"
            ><el-tag :type="statusType(detail)">{{
              statusLabel(detail)
            }}</el-tag></el-descriptions-item
          >
          <el-descriptions-item label="采购来源">{{ sourceLabel(detail) }}</el-descriptions-item>
          <el-descriptions-item label="生产任务号">
            <RouterLink
              v-if="detail.taskId && canViewTask"
              :to="{ name: 'production-tasks', query: { taskId: detail.taskId } }"
              class="text-action"
              >{{ detail.taskNo }}</RouterLink
            >
            <span v-else>{{ detail.taskNo ?? '—' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="创建时间">{{
            formatBeijingDateTime(detail.createdAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="下单时间">{{
            detail.orderedAt ? formatBeijingDateTime(detail.orderedAt) : '—'
          }}</el-descriptions-item>
          <el-descriptions-item
            label="备注"
            :span="3"
            >{{ detail.remark ?? '—' }}</el-descriptions-item
          >
        </el-descriptions>
        <PurchaseOrderLines
          in-dialog
          :order="detail"
          :focus-line-id="focusedLineId"
          :focus-demand-id="filter.demandId"
          :can-close="canClose && !reviewing"
          :can-price="canPrice && !reviewing"
          anchor-prefix="detail"
          @history="(line) => openHistory(detail!, line)"
          @inbound="openInbound"
          @batches="(line) => openLineBatches(detail!, line)"
          @action="(type, line) => openDetailAction({ type, lineId: line.id })"
        />
      </template>
      <template #footer>
        <div class="detail-actions">
          <el-button
            v-if="detail"
            text
            :icon="Refresh"
            :loading="detailLoading"
            @click="reloadDetail"
            >刷新</el-button
          >
          <el-button @click="closeDetail()">关闭</el-button>
          <el-button
            v-if="detail"
            @click="openHistory(detail)"
            >变更记录</el-button
          >
          <template v-if="detail && !reviewing">
            <el-button
              v-if="canUpdate && detail.status === 'draft'"
              @click="openDetailAction({ type: 'edit' })"
              >编辑</el-button
            >
            <el-button
              v-if="canPlace && detail.status === 'draft'"
              type="primary"
              @click="openDetailAction({ type: 'place' })"
              >正式下单</el-button
            >
            <el-button
              v-if="canCancel && detail.canCancel"
              type="danger"
              plain
              @click="openDetailAction({ type: 'cancel' })"
              >取消整单</el-button
            >
            <el-button
              v-if="canClose && detail.status === 'ordered'"
              @click="openDetailAction({ type: 'close' })"
              >结束整单</el-button
            >
            <el-button
              v-if="canPrice && (detail.status === 'ordered' || detail.status === 'completed')"
              type="primary"
              @click="openDetailAction({ type: 'correct-amounts' })"
              >更正金额</el-button
            >
          </template>
        </div>
      </template>
    </RouteDialog>

    <PurchaseDemandDialog
      ref="demandEditor"
      :active="active"
      :scope="scope"
      @saved="savedDemandDrafts"
      @review="resetSearch"
    />
    <PurchaseOrderEditorDialog
      ref="editor"
      :active="active"
      :scope="scope"
      @saved="savedDraft"
      @review="closeDetail()"
    />
    <PurchaseOrderActionDialog
      ref="actions"
      :active="active"
      :scope="scope"
      @saved="changed"
    />
    <ChangeHistoryDrawer
      :model-value="Boolean(historyTarget) && scope.isCurrent()"
      :title="historyTitle"
      :state="history.state.value"
      @update:model-value="
        (visible) => {
          if (!visible) historyTarget = undefined;
        }
      "
      @load-earlier="history.loadEarlier"
      @retry="history.retry"
    />
    <PurchaseLineInboundDrawer
      v-if="inboundTarget"
      :key="inboundTarget.id"
      :line="inboundTarget"
      :active="active"
      @close="inboundTarget = undefined"
      @loaded="updatePurchaseDetail"
      @batches="showPricing"
    />
    <PurchaseLineBatchDrawer
      v-if="batchTarget"
      :key="batchTarget.id"
      :context="batchTarget"
      :active="active"
      @close="batchTarget = undefined"
    />
  </main>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import { changedPurchaseOrders } from '../inventory/purchase-inbound-changes';
import {
  inventoryPermissions,
  batchPricingPermissions,
  purchaseInboundRecordPermissions,
} from '@mes/contracts/inventory';
import {
  procurementMaxLength,
  purchaseOrderPermissions,
  purchaseOrderStatuses,
  purchaseOrderStatusLabels,
} from '@mes/contracts/procurement';
import { textLimit } from '../../text-limit';
import { taskPermissions } from '@mes/contracts/production';
import { formatBeijingDateTime } from '@mes/utils';
import { ElMessage, type TableInstance } from 'element-plus';
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  shallowReactive,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import type {
  ListPurchaseOrdersParams,
  PurchaseDetailDto,
  PurchaseLineDto,
  PurchaseSummaryDto,
} from '../../api/generated/api.schemas';
import {
  getPurchaseOrder,
  listPurchaseOrderHistory,
  listPurchaseOrders,
} from '../../api/generated/purchase-orders';
import { getRequestError } from '../../api/http';
import PaginationFooter from '../../components/PaginationFooter.vue';
import ChangeHistoryDrawer from '../../components/ChangeHistoryDrawer.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import TableStickyScrollbar from '../../components/TableStickyScrollbar.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useChangeHistory } from '../../composables/use-change-history';
import { rejectPagePermission } from '../../router';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import PurchaseLineBatchDrawer from './PurchaseLineBatchDrawer.vue';
import PurchaseLineInboundDrawer from './PurchaseLineInboundDrawer.vue';
import PurchaseOrderActionDialog from './PurchaseOrderActionDialog.vue';
import PurchaseDemandDialog from './PurchaseDemandDialog.vue';
import PurchaseOrderEditorDialog from './PurchaseOrderEditorDialog.vue';
import PurchaseOrderLines from './PurchaseOrderLines.vue';
import { locatedId, purchaseIdError, type PurchaseAction } from './purchase-order-form';
import { presentPurchaseHistory } from './purchase-order-history';

defineOptions({ name: 'PurchaseOrdersPage' });

type OpenIntent = { type: PurchaseAction | 'edit'; lineId?: string };
interface ExpandedDetail {
  order?: PurchaseDetailDto;
  loading?: boolean;
  error?: string;
}
const routeName = 'procurement-orders';
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const active = ref(true);
let disposed = false;
const scope = {
  isActive: () => active.value,
  isCurrent: () =>
    !disposed &&
    auth.sessionGeneration === generation &&
    auth.hasPermission(purchaseOrderPermissions.view),
};
const canCreate = computed(() => auth.hasPermission(purchaseOrderPermissions.create));
const canUpdate = computed(() => auth.hasPermission(purchaseOrderPermissions.update));
const canPlace = computed(() => auth.hasPermission(purchaseOrderPermissions.place));
const canClose = computed(() => auth.hasPermission(purchaseOrderPermissions.close));
const canCancel = computed(() => auth.hasPermission(purchaseOrderPermissions.cancel));
const canPrice = computed(() => auth.hasPermission(purchaseOrderPermissions.price));
const canViewTask = computed(() => auth.hasPermission(taskPermissions.view));

interface PurchaseHistoryTarget {
  orderId: string;
  purchaseNo: string;
  materialId?: string;
  materialCode?: string;
}
const historyTarget = shallowRef<PurchaseHistoryTarget>();
const inboundTarget = shallowRef<PurchaseLineDto>();
const batchTarget = shallowRef<
  Pick<PurchaseLineDto, 'id' | 'materialCode' | 'unit' | 'status'> & { purchaseNo: string }
>();
const historyTitle = computed(() => {
  const target = historyTarget.value;
  return target
    ? [target.purchaseNo, target.materialCode, '变更记录'].filter(Boolean).join(' · ')
    : '变更记录';
});
const history = useChangeHistory(
  historyTarget,
  scope,
  async (target, page, signal) =>
    (
      await listPurchaseOrderHistory(
        target.orderId,
        { ...page, materialId: target.materialId },
        { signal, skipErrorHandling: true },
      )
    ).data,
  presentPurchaseHistory,
);
function openHistory(order: PurchaseSummaryDto, line?: PurchaseLineDto): void {
  actionReads.invalidate();
  historyTarget.value = {
    orderId: order.id,
    purchaseNo: order.purchaseNo,
    materialId: line?.materialId,
    materialCode: line?.materialCode,
  };
}

function openInbound(line: PurchaseLineDto): void {
  if (
    !scope.isCurrent() ||
    !active.value ||
    !purchaseInboundRecordPermissions.some(auth.hasPermission)
  )
    return;
  actionReads.invalidate();
  inboundTarget.value = line;
}

function updatePurchaseDetail(order: PurchaseDetailDto): void {
  if (expanded.value.includes(order.id)) {
    stopExpanded(order.id);
    details.set(order.id, { order });
  }
  if (detailId.value === order.id) detail.value = order;
}

function showPricing(order: PurchaseDetailDto, line: PurchaseLineDto): void {
  inboundTarget.value = undefined;
  openLineBatches(order, line);
}

function openLineBatches(
  order: Pick<PurchaseSummaryDto, 'purchaseNo'>,
  line: PurchaseLineDto,
): void {
  if (!scope.isCurrent() || !active.value || !auth.hasPermission(batchPricingPermissions.view))
    return;
  actionReads.invalidate();
  batchTarget.value = {
    id: line.id,
    purchaseNo: order.purchaseNo,
    materialCode: line.materialCode,
    unit: line.unit,
    status: line.status,
  };
}
const actionPermissions = {
  edit: canUpdate,
  place: canPlace,
  cancel: canCancel,
  close: canClose,
  'close-line': canClose,
  'reopen-line': canClose,
  'correct-amounts': canPrice,
  'update-pricing': canPrice,
};

const purchaseSourceLabels = { independent: '独立备料采购', demand: '按需求采购' };
function sourceLabel(row: PurchaseSummaryDto): string {
  return row.taskId ? purchaseSourceLabels.demand : purchaseSourceLabels.independent;
}

const keyword = ref('');
const source = ref<ListPurchaseOrdersParams['source']>();
const status = ref<ListPurchaseOrdersParams['status']>();
const filter = shallowRef<ListPurchaseOrdersParams>({});
const taskNo = ref('');
const demandId = ref('');
const demandIdError = computed(() => purchaseIdError(demandId.value));
const isTaskLookup = computed(() =>
  Boolean(filter.value.taskId && keyword.value.trim() === taskNo.value),
);
const orders = shallowRef<PurchaseSummaryDto[]>([]);
const newDraftIds = shallowRef(new Set<string>());
let draftHighlightTimer: number | undefined;
const total = ref(0);
const page = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const listError = ref('');
const listReads = useLatestReadRequest(() => {
  loading.value = false;
});
let refreshOnReturn = true;

const expanded = ref<string[]>([]);
const details = shallowReactive(new Map<string, ExpandedDetail>());
const expandedRequests = new Map<string, AbortController>();
const detailId = ref<string>();
const detail = shallowRef<PurchaseDetailDto>();
const detailError = ref('');
const detailLoading = ref(false);
const focusedLineId = ref<string>();
const detailReads = useLatestReadRequest(() => {
  detailLoading.value = false;
});
const actionReads = useLatestReadRequest(() => undefined);
let detailRefreshOnReturn = false;
let scrollToFocusedLine = false;
let locationApplied = '';
let lastListPath = '';
const orderTable = ref<TableInstance>();
const editor = useTemplateRef<InstanceType<typeof PurchaseOrderEditorDialog>>('editor');
const actions = useTemplateRef<InstanceType<typeof PurchaseOrderActionDialog>>('actions');
const demandEditor = useTemplateRef<InstanceType<typeof PurchaseDemandDialog>>('demandEditor');
const reviewing = computed(() => Boolean(editor.value?.reviewing || demandEditor.value?.reviewing));
const mutationVisible = computed(() =>
  Boolean(demandEditor.value?.visible || editor.value?.visible || actions.value?.visible),
);

function closeStatus(): 'clean' | 'dirty' | 'saving' {
  const states = [
    demandEditor.value?.closeStatus(),
    editor.value?.closeStatus(),
    actions.value?.closeStatus(),
  ];
  return states.includes('saving') ? 'saving' : states.includes('dirty') ? 'dirty' : 'clean';
}
const unregister = useTabsStore().registerCloseGuard(routeName, closeStatus);
function beforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}
watch(closeStatus, (next) => {
  if (next === 'clean') window.removeEventListener('beforeunload', beforeUnload);
  else window.addEventListener('beforeunload', beforeUnload);
});

function statusLabel(row: PurchaseSummaryDto) {
  return purchaseOrderStatusLabels[row.status];
}
function statusType(row: PurchaseSummaryDto) {
  return (
    { draft: 'info', ordered: 'primary', completed: 'success', cancelled: 'danger' } as const
  )[row.status];
}

function readError(cause: unknown): string {
  const failure = getRequestError(cause);
  return failure.requestId
    ? `${failure.message}（请求编号 ${failure.requestId}）`
    : failure.message;
}

async function refreshList(): Promise<void> {
  if (!scope.isCurrent()) return;
  actionReads.invalidate();
  refreshOnReturn = true;
  if (!active.value) return;
  const read = listReads.begin(scope.isCurrent);
  loading.value = true;
  listError.value = '';
  const query = { ...filter.value, page: page.value, pageSize: pageSize.value };
  try {
    const { data } = await listPurchaseOrders(query, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (!read.isCurrent()) return;
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0) {
      throw new Error('采购列表响应格式有误');
    }
    const lastPage = Math.max(1, Math.ceil(data.total / pageSize.value));
    if (page.value > lastPage) {
      page.value = lastPage;
      void refreshList();
      return;
    }
    orders.value = data.items;
    total.value = data.total;
    refreshOnReturn = false;
    if (newDraftIds.value.size && draftHighlightTimer === undefined) {
      draftHighlightTimer = window.setTimeout(() => {
        newDraftIds.value = new Set();
        draftHighlightTimer = undefined;
      }, 5000);
    }
    const visible = new Set(data.items.map((item) => item.id));
    for (const id of details.keys()) {
      if (!visible.has(id)) {
        stopExpanded(id);
        details.delete(id);
      }
    }
    expanded.value = expanded.value.filter((id) => visible.has(id));
  } catch (cause) {
    if (!read.isCurrent()) return;
    refreshOnReturn = false;
    if (getRequestError(cause).status === 403) rejectPagePermission(routeName);
    else {
      orders.value = [];
      total.value = 0;
      listError.value = readError(cause);
    }
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

function setFilters(next: ListPurchaseOrdersParams, nextTaskNo = ''): void {
  filter.value = next;
  taskNo.value = nextTaskNo;
  keyword.value = nextTaskNo || next.keyword || '';
  source.value = next.source;
  status.value = next.status;
  demandId.value = next.demandId ?? '';
  page.value = 1;
  void refreshList();
}
function replaceListLocation(): void {
  if (route.name !== routeName) return;
  const { keyword, source, status, taskId, demandId } = filter.value;
  void router.replace({
    hash: route.hash,
    query: {
      ...route.query,
      keyword,
      source,
      status,
      taskId,
      taskNo: taskNo.value || undefined,
      demandId,
      locate: undefined,
    },
  });
}
function search(): void {
  const id = demandId.value.trim();
  if (demandIdError.value) return;
  const taskId = isTaskLookup.value ? filter.value.taskId : undefined;
  setFilters(
    {
      keyword: taskId ? undefined : keyword.value.trim() || undefined,
      source: source.value || undefined,
      status: status.value || undefined,
      taskId,
      demandId: id || undefined,
    },
    taskId ? taskNo.value : '',
  );
  replaceListLocation();
}
function resetSearch(): void {
  setFilters({});
  replaceListLocation();
}
function changePage(next: number): void {
  if (page.value === next) return;
  page.value = next;
  void refreshList();
}
function changePageSize(next: number): void {
  pageSize.value = next;
  page.value = 1;
  void refreshList();
}

function expandChanged(row: PurchaseSummaryDto, visible: PurchaseSummaryDto[]): void {
  expanded.value = visible.map((entry) => entry.id);
  if (expanded.value.includes(row.id)) {
    if (!details.get(row.id)?.order) void loadExpanded(row.id);
  } else {
    stopExpanded(row.id);
  }
}

function stopExpanded(id: string): void {
  expandedRequests.get(id)?.abort();
  expandedRequests.delete(id);
  if (details.get(id)?.loading) details.delete(id);
}

async function loadExpanded(id: string): Promise<void> {
  if (detailId.value === id) {
    if (!detailLoading.value) await reloadDetail();
    return;
  }
  const order = details.get(id)?.order;
  stopExpanded(id);
  if (!scope.isCurrent() || !active.value) return;
  const signal = new AbortController();
  expandedRequests.set(id, signal);
  details.set(id, { order, loading: true });
  const isCurrent = () => scope.isCurrent() && active.value && expandedRequests.get(id) === signal;
  try {
    const { data } = await getPurchaseOrder(id, { signal: signal.signal, skipErrorHandling: true });
    if (isCurrent()) details.set(id, { order: data });
  } catch (cause) {
    if (isCurrent()) details.set(id, { order, error: readError(cause) });
  } finally {
    if (expandedRequests.get(id) === signal) expandedRequests.delete(id);
  }
}

function openCreate(): void {
  if (!canCreate.value || !scope.isCurrent() || !active.value || mutationVisible.value) return;
  actionReads.invalidate();
  editor.value?.open();
}

function openDetail(id: string, lineId?: string): void {
  if (!scope.isCurrent() || mutationVisible.value || batchTarget.value || inboundTarget.value)
    return;
  actionReads.invalidate();
  if (detailId.value !== id) detail.value = undefined;
  detailId.value = id;
  focusedLineId.value = lineId;
  scrollToFocusedLine = Boolean(lineId);
  void reloadDetail();
}

async function reloadDetail(): Promise<void> {
  const id = detailId.value;
  if (!id || !scope.isCurrent()) return;
  const lineId = focusedLineId.value;
  detailRefreshOnReturn = true;
  if (!active.value) return;
  const read = detailReads.begin(() => scope.isCurrent() && detailId.value === id);
  stopExpanded(id);
  detailError.value = '';
  detailLoading.value = true;
  try {
    const { data } = await getPurchaseOrder(id, { signal: read.signal, skipErrorHandling: true });
    if (!read.isCurrent()) return;
    updatePurchaseDetail(data);
    detailRefreshOnReturn = false;
    if (lineId && !data.lines.some((entry) => entry.id === lineId)) {
      detailError.value = '这张采购单中已找不到指定采购行。';
    }
    await nextTick();
    if (read.isCurrent()) scrollToLine();
  } catch (cause) {
    if (!read.isCurrent()) return;
    detailError.value = readError(cause);
    if (expanded.value.includes(id)) {
      details.set(id, { order: details.get(id)?.order, error: detailError.value });
    }
    detailRefreshOnReturn = false;
  } finally {
    if (read.isCurrent()) detailLoading.value = false;
  }
}

function canOpenAction(type: OpenIntent['type']): boolean {
  return (
    active.value &&
    scope.isCurrent() &&
    !mutationVisible.value &&
    !reviewing.value &&
    actionPermissions[type].value
  );
}

async function openListAction(id: string, intent: OpenIntent): Promise<void> {
  if (detailId.value || !canOpenAction(intent.type)) return;
  const read = actionReads.begin(
    () =>
      !detailId.value &&
      canOpenAction(intent.type) &&
      (!intent.lineId || expanded.value.includes(id)),
  );
  try {
    const { data } = await getPurchaseOrder(id, { signal: read.signal, skipErrorHandling: true });
    if (!read.isCurrent()) return;
    const error = invoke(data, intent);
    if (error) ElMessage.warning(error);
  } catch (cause) {
    if (read.isCurrent()) ElMessage.error(readError(cause));
  }
}

function openDetailAction(intent: OpenIntent): void {
  if (!detail.value || !canOpenAction(intent.type)) return;
  const error = invoke(detail.value, intent);
  if (error) detailError.value = error;
}

function invoke(order: PurchaseDetailDto, { type, lineId }: OpenIntent): string | undefined {
  const line = lineId ? order.lines.find((entry) => entry.id === lineId) : undefined;
  if (type === 'edit') {
    if (order.status === 'draft' && editor.value) {
      editor.value.open(order);
      return;
    }
  } else if (actions.value?.open(type, order, line)) return;
  return type === 'cancel' && !order.canCancel
    ? '当前采购单无法取消。请核对单据状态、到货记录和已确认入库记录。'
    : '采购单状态已变化，请核对后选择可办理的操作。';
}

function closeDetail(done?: () => void): void {
  const id = detailId.value;
  detailReads.invalidate();
  detailId.value = undefined;
  if (id && expanded.value.includes(id) && !details.has(id)) void loadExpanded(id);
  detail.value = undefined;
  detailError.value = '';
  detailRefreshOnReturn = false;
  focusedLineId.value = undefined;
  scrollToFocusedLine = false;
  if (route.name === routeName && route.query.purchaseOrderId) {
    void router.replace({
      name: routeName,
      query: { ...route.query, purchaseOrderId: undefined, purchaseOrderLineId: undefined },
    });
  }
  if (typeof done === 'function') done();
}

function scrollToLine(): void {
  const id = focusedLineId.value;
  if (!id || !scrollToFocusedLine || !active.value || mutationVisible.value) return;
  const anchor = document.getElementById(`detail-purchase-line-${id}`);
  if (!anchor) return;
  scrollToFocusedLine = false;
  anchor.scrollIntoView({ block: 'nearest' });
}

function applyListLocation(): void {
  if (route.fullPath === lastListPath) return;
  lastListPath = route.fullPath;
  const query = route.query;
  const taskId = locatedId(query.taskId);
  const nextTaskNo = taskId
    ? (typeof query.taskNo === 'string' && query.taskNo.trim()) || `任务 ID ${taskId}`
    : '';
  const canViewDemand = auth.hasPermission(inventoryPermissions.view);
  const next: ListPurchaseOrdersParams = {
    taskId,
    demandId: canViewDemand ? locatedId(query.demandId) : undefined,
    keyword:
      !taskId && typeof query.keyword === 'string' ? query.keyword.trim() || undefined : undefined,
    status: purchaseOrderStatuses.find((item) => item === query.status),
    source: query.source === 'independent' || query.source === 'demand' ? query.source : undefined,
  };
  const explicit = query.locate === '1';
  // 库存页只定位采购明细，保留采购列表原来的筛选和页码。
  if (query.purchaseOrderId && !explicit && !Object.values(next).some(Boolean)) {
    if (Object.values(filter.value).some(Boolean)) replaceListLocation();
    return;
  }
  const changed =
    taskNo.value !== nextTaskNo ||
    next.taskId !== filter.value.taskId ||
    next.demandId !== filter.value.demandId ||
    next.keyword !== filter.value.keyword ||
    next.status !== filter.value.status ||
    next.source !== filter.value.source;
  if (changed || explicit) {
    historyTarget.value = undefined;
    if (detailId.value && !query.purchaseOrderId) closeDetail();
    setFilters(next, nextTaskNo);
  }
  if (query.demandId && !canViewDemand)
    ElMessage.warning('没有查看库存的权限，已清除需求 ID 筛选。');
  if (explicit || (query.demandId && !canViewDemand)) replaceListLocation();
}
function applyLocation(): void {
  if (
    route.name !== routeName ||
    !active.value ||
    !scope.isCurrent() ||
    mutationVisible.value ||
    batchTarget.value ||
    inboundTarget.value
  )
    return;
  applyListLocation();
  const { purchaseOrderId, purchaseOrderLineId } = route.query;
  const id = locatedId(purchaseOrderId);
  const lineId = locatedId(purchaseOrderLineId);
  const key = `${id ?? ''}/${lineId ?? ''}`;
  if (key === locationApplied) return;
  locationApplied = key;
  if (id) openDetail(id, lineId);
}
watch(
  [() => route.name, () => route.query, mutationVisible, batchTarget, inboundTarget],
  applyLocation,
);

function changed(id: string, type: PurchaseAction): void {
  if (scope.isActive())
    ElMessage.success(type === 'place' ? '已正式下单。' : '已保存采购办理结果。');
  refreshChanged(id);
}
function orderRowClass({ row }: { row: PurchaseSummaryDto }): string {
  return newDraftIds.value.has(row.id) ? 'new-draft-row' : '';
}
function savedDemandDrafts(ids: string[]): void {
  window.clearTimeout(draftHighlightTimer);
  draftHighlightTimer = undefined;
  newDraftIds.value = new Set(ids);
  page.value = 1;
  void refreshList();
  if (scope.isActive()) ElMessage.success(`已生成 ${ids.length} 张采购草稿。`);
}
function savedDraft(id: string, created: boolean): void {
  if (scope.isActive()) ElMessage.success('采购草稿已保存。');
  refreshChanged(id);
  if (created) openDetail(id);
}
function refreshChanged(id: string): void {
  refreshOrder(id);
  void refreshList();
}

function refreshOrder(id: string): void {
  // 打开的详情负责刷新同一张单的展开行。失活期间只标记，返回后再读。
  if (detailId.value === id) {
    details.delete(id);
    detail.value = undefined;
    void reloadDetail();
  } else if (active.value && expanded.value.includes(id)) {
    void loadExpanded(id);
  } else {
    details.delete(id);
  }
}

watch(changedPurchaseOrders, (ids) => {
  for (const id of ids) refreshOrder(id);
  if (active.value) void refreshList();
  else refreshOnReturn = true;
});
onMounted(() => {
  applyLocation();
  if (!loading.value) void refreshList();
});
onActivated(() => {
  active.value = true;
  applyLocation();
  if (refreshOnReturn && !loading.value) void refreshList();
  if (detailRefreshOnReturn && !detailLoading.value) reloadDetail();
  for (const id of expanded.value)
    if (id !== detailId.value && !details.get(id)?.order) void loadExpanded(id);
});
onDeactivated(() => {
  scrollToFocusedLine = Boolean(focusedLineId.value);
  active.value = false;
  for (const id of expandedRequests.keys()) stopExpanded(id);
});
onScopeDispose(() => {
  disposed = true;
  window.clearTimeout(draftHighlightTimer);
  for (const id of expandedRequests.keys()) stopExpanded(id);
  unregister();
  window.removeEventListener('beforeunload', beforeUnload);
});
</script>

<style scoped>
.purchase-page {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.query-panel,
.table-panel {
  min-width: 0;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}
.query-panel {
  padding: 16px 20px;
}
.query-form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.query-form :deep(.el-form-item) {
  margin: 0;
}
.keyword-filter {
  width: 250px;
}
.source-filter {
  width: 150px;
}
.status-filter,
.demand-filter {
  width: 115px;
}
.purchase-table :deep(.el-table__header th) {
  background: var(--el-fill-color-light);
}
.purchase-table :deep(.el-table__row) {
  transition: background-color 0.4s ease-out;
}
.purchase-table :deep(.new-draft-row) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
  --el-table-row-hover-bg-color: var(--el-color-primary-light-8);
}
.expanded-lines {
  padding: 8px 16px 16px;
  background: var(--el-fill-color-lighter);
}
.inline-state {
  padding: 12px;
  color: var(--el-text-color-secondary);
}
.order-description {
  margin-block: 12px;
}
.order-actions,
.detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.detail-actions {
  justify-content: flex-end;
}
.order-actions :deep(.el-button + .el-button),
.detail-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
