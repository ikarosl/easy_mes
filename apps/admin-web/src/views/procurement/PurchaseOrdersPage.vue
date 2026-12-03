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
        <el-form-item label="采购单">
          <el-input
            v-model="keyword"
            placeholder="输入采购单号或供应商"
            maxlength="100"
            clearable
          />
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
            v-if="editor?.reviewing"
            type="primary"
            @click="editor.resume"
            >继续编辑</el-button
          >
          <el-button
            v-else-if="canCreate"
            type="primary"
            :icon="Plus"
            @click="editor?.open()"
          >
            独立备料采购
          </el-button>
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
      <el-table
        v-loading="loading"
        :data="orders"
        :expand-row-keys="expanded"
        row-key="id"
        class="purchase-table"
        :empty-text="listError ? '采购列表未加载' : '暂无采购单'"
        @expand-change="expandChanged"
      >
        <el-table-column
          type="expand"
          width="48"
        >
          <template #default="{ row }">
            <section
              class="expanded-lines"
              :aria-label="`采购单 ${row.purchaseNo} 的明细`"
            >
              <div
                v-if="details.get(row.id)?.loading"
                class="inline-state"
              >
                正在读取采购明细…
              </div>
              <div
                v-else-if="details.get(row.id)?.error"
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
              <template v-else-if="details.get(row.id)?.order">
                <el-button
                  text
                  :icon="Refresh"
                  @click="loadExpanded(row.id)"
                  >刷新明细</el-button
                >
                <PurchaseOrderLines
                  :order="details.get(row.id)!.order!"
                  :can-close="canClose && !editor?.reviewing"
                  :can-price="canPrice && !editor?.reviewing"
                  :can-create="canCreate && !editor?.reviewing"
                  :anchor-prefix="`list-${row.id}`"
                  @action="(type, line) => openLineAction(row.id, type, line.id)"
                  @origin="goToOrigin"
                  @renew="(line) => openRenewal(row.id, line.id)"
                />
              </template>
            </section>
          </template>
        </el-table-column>
        <el-table-column
          label="采购单号"
          min-width="170"
        >
          <template #default="{ row }"
            ><strong>{{ row.purchaseNo }}</strong></template
          >
        </el-table-column>
        <el-table-column
          prop="supplierName"
          label="供应商"
          min-width="180"
        />
        <el-table-column
          label="状态"
          width="110"
        >
          <template #default="{ row }"
            ><el-tag :type="statusType(row)">{{ statusLabel(row) }}</el-tag></template
          >
        </el-table-column>
        <el-table-column
          prop="lineCount"
          label="物料行"
          width="80"
        />
        <el-table-column
          label="创建时间"
          min-width="170"
        >
          <template #default="{ row }">{{ formatBeijingDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column
          label="主单操作"
          min-width="295"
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
                v-if="canUpdate && row.status === 'draft'"
                type="primary"
                link
                :disabled="editor?.reviewing"
                @click="openDetail(row.id, { type: 'edit' })"
              >
                编辑
              </el-button>
              <el-button
                v-if="canPlace && row.status === 'draft'"
                type="primary"
                link
                :disabled="editor?.reviewing"
                @click="openDetail(row.id, { type: 'place' })"
              >
                正式下单
              </el-button>
              <el-button
                v-if="canCancel && (row.status === 'draft' || row.status === 'ordered')"
                type="danger"
                link
                :disabled="editor?.reviewing"
                @click="openDetail(row.id, { type: 'cancel' })"
              >
                取消整单
              </el-button>
              <el-button
                v-if="canClose && row.status === 'ordered'"
                type="primary"
                link
                :disabled="editor?.reviewing"
                @click="openDetail(row.id, { type: 'close' })"
              >
                结束整单
              </el-button>
              <el-button
                v-if="canPrice && (row.status === 'ordered' || row.status === 'completed')"
                type="primary"
                link
                :disabled="editor?.reviewing"
                @click="openDetail(row.id, { type: 'correct-amounts' })"
              >
                更正金额
              </el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>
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
      :model-value="Boolean(detailId)"
      :title="detail ? `采购详情 · ${detail.purchaseNo}` : '采购详情'"
      width="min(1450px, calc(100% - 32px))"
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
          <el-descriptions-item label="采购来源">独立备料采购</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{
            formatBeijingDateTime(detail.createdAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="下单时间">{{
            detail.orderedAt ? formatBeijingDateTime(detail.orderedAt) : '—'
          }}</el-descriptions-item>
          <el-descriptions-item label="备注">{{ detail.remark ?? '—' }}</el-descriptions-item>
        </el-descriptions>
        <PurchaseOrderLines
          :order="detail"
          :focus-line-id="focusedLineId"
          :can-close="canClose && !editor?.reviewing"
          :can-price="canPrice && !editor?.reviewing"
          :can-create="canCreate && !editor?.reviewing"
          anchor-prefix="detail"
          @action="(type, line) => invoke(detail!, { type, lineId: line.id })"
          @origin="goToOrigin"
          @renew="(line) => invoke(detail!, { type: 'renew', lineId: line.id })"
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
          <template v-if="detail && !editor?.reviewing">
            <el-button
              v-if="canUpdate && detail.status === 'draft'"
              @click="invoke(detail, { type: 'edit' })"
              >编辑</el-button
            >
            <el-button
              v-if="canPlace && detail.status === 'draft'"
              type="primary"
              @click="invoke(detail, { type: 'place' })"
              >正式下单</el-button
            >
            <el-button
              v-if="canCancel && detail.canCancel"
              type="danger"
              plain
              @click="invoke(detail, { type: 'cancel' })"
              >取消整单</el-button
            >
            <el-button
              v-if="canClose && detail.status === 'ordered'"
              @click="invoke(detail, { type: 'close' })"
              >结束整单</el-button
            >
            <el-button
              v-if="canPrice && (detail.status === 'ordered' || detail.status === 'completed')"
              type="primary"
              @click="invoke(detail, { type: 'correct-amounts' })"
              >更正金额</el-button
            >
          </template>
        </div>
      </template>
    </RouteDialog>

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
  </main>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import {
  purchaseOrderPermissions,
  purchaseOrderStatuses,
  purchaseOrderStatusLabels,
} from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import { ElMessage } from 'element-plus';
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
import { useRoute, useRouter } from 'vue-router';
import type {
  ListPurchaseOrdersParams,
  PurchaseDetailDto,
  PurchaseSummaryDto,
} from '../../api/generated/api.schemas';
import { getPurchaseOrder, listPurchaseOrders } from '../../api/generated/purchase-orders';
import { getRequestError } from '../../api/http';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { rejectPagePermission } from '../../router';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import PurchaseOrderActionDialog from './PurchaseOrderActionDialog.vue';
import PurchaseOrderEditorDialog from './PurchaseOrderEditorDialog.vue';
import PurchaseOrderLines from './PurchaseOrderLines.vue';
import type { PurchaseAction } from './purchase-order-form';

defineOptions({ name: 'PurchaseOrdersPage' });

type OpenIntent = { type: PurchaseAction | 'edit' | 'renew'; lineId?: string };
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

const keyword = ref('');
const status = ref<ListPurchaseOrdersParams['status']>();
const filter = shallowRef<ListPurchaseOrdersParams>({});
const orders = shallowRef<PurchaseSummaryDto[]>([]);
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
let detailRefreshOnReturn = false;
let locationApplied = '';
const editor = useTemplateRef<InstanceType<typeof PurchaseOrderEditorDialog>>('editor');
const actions = useTemplateRef<InstanceType<typeof PurchaseOrderActionDialog>>('actions');

function closeStatus(): 'clean' | 'dirty' | 'saving' {
  const states = [editor.value?.closeStatus(), actions.value?.closeStatus()];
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
    else listError.value = readError(cause);
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

function search(): void {
  filter.value = { keyword: keyword.value.trim() || undefined, status: status.value || undefined };
  page.value = 1;
  void refreshList();
}
function resetSearch(): void {
  keyword.value = '';
  status.value = undefined;
  search();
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
  const cached = details.get(id);
  if (cached?.loading) details.set(id, { ...cached, loading: false });
}

async function loadExpanded(id: string): Promise<void> {
  stopExpanded(id);
  if (!scope.isCurrent() || !active.value) return;
  const signal = new AbortController();
  expandedRequests.set(id, signal);
  details.set(id, { loading: true });
  const isCurrent = () => scope.isCurrent() && active.value && expandedRequests.get(id) === signal;
  try {
    const { data } = await getPurchaseOrder(id, { signal: signal.signal, skipErrorHandling: true });
    if (isCurrent()) details.set(id, { order: data });
  } catch (cause) {
    if (isCurrent()) details.set(id, { error: readError(cause) });
  } finally {
    if (expandedRequests.get(id) === signal) expandedRequests.delete(id);
  }
}

function openLineAction(id: string, type: PurchaseAction, lineId: string): void {
  void openDetail(id, { type, lineId });
}
function openRenewal(id: string, lineId: string): void {
  void openDetail(id, { type: 'renew', lineId });
}
function reloadDetail(): void {
  if (detailId.value) void openDetail(detailId.value, undefined, focusedLineId.value);
}

async function openDetail(id: string, intent?: OpenIntent, lineId?: string): Promise<void> {
  if (!scope.isCurrent()) return;
  if (detailId.value !== id) detail.value = undefined;
  detailId.value = id;
  focusedLineId.value = lineId;
  detailRefreshOnReturn = true;
  if (!active.value) return;
  const read = detailReads.begin(() => scope.isCurrent() && detailId.value === id);
  detailError.value = '';
  detailLoading.value = true;
  try {
    const { data } = await getPurchaseOrder(id, { signal: read.signal, skipErrorHandling: true });
    if (!read.isCurrent()) return;
    detail.value = data;
    detailRefreshOnReturn = false;
    if (lineId && !data.lines.some((entry) => entry.id === lineId)) {
      detailError.value = '这张采购单中已找不到指定采购行。';
    }
    await nextTick();
    if (!read.isCurrent()) return;
    scrollToLine();
    if (intent) invoke(data, intent);
  } catch (cause) {
    if (!read.isCurrent()) return;
    detailError.value = readError(cause);
    detailRefreshOnReturn = false;
  } finally {
    if (read.isCurrent()) detailLoading.value = false;
  }
}

function invoke(order: PurchaseDetailDto, { type, lineId }: OpenIntent): void {
  if (editor.value?.reviewing) return;
  const line = lineId ? order.lines.find((entry) => entry.id === lineId) : undefined;
  if (type === 'edit' && order.status === 'draft') {
    editor.value?.open(order);
  } else if (type === 'renew' && line?.status === 'closed') {
    editor.value?.open(order, line);
  } else if (type === 'edit' || type === 'renew' || !actions.value?.open(type, order, line)) {
    detailError.value =
      type === 'cancel' && !order.canCancel
        ? '当前采购单无法取消。请核对单据状态和到货记录。'
        : '采购单状态已变化，请核对后选择可办理的操作。';
  }
}

function closeDetail(done?: () => void): void {
  detailReads.invalidate();
  detailId.value = undefined;
  detail.value = undefined;
  detailError.value = '';
  detailRefreshOnReturn = false;
  focusedLineId.value = undefined;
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
  if (id && active.value)
    document.getElementById(`detail-purchase-line-${id}`)?.scrollIntoView({ block: 'nearest' });
}
function goToOrigin(id: string, lineId: string): void {
  if (route.query.purchaseOrderId === id && route.query.purchaseOrderLineId === lineId) {
    void openDetail(id, undefined, lineId);
    return;
  }
  void router.push({
    name: routeName,
    query: { purchaseOrderId: id, purchaseOrderLineId: lineId },
  });
}

function locatedId(id: unknown): string | undefined {
  return typeof id === 'string' &&
    /^[1-9][0-9]{0,19}$/.test(id) &&
    (id.length < 20 || id <= '18446744073709551615')
    ? id
    : undefined;
}
function applyLocation(): void {
  if (route.name !== routeName || !active.value) return;
  const { purchaseOrderId, purchaseOrderLineId } = route.query;
  const id = locatedId(purchaseOrderId);
  const lineId = locatedId(purchaseOrderLineId);
  const key = `${id ?? ''}/${lineId ?? ''}`;
  if (key === locationApplied) return;
  locationApplied = key;
  if (id) void openDetail(id, undefined, lineId);
}
watch(
  () => [route.name, route.query.purchaseOrderId, route.query.purchaseOrderLineId],
  applyLocation,
);

function changed(id: string, type: PurchaseAction): void {
  if (scope.isActive())
    ElMessage.success(type === 'place' ? '已正式下单。' : '已保存采购办理结果。');
  refreshChanged(id);
}
function savedDraft(id: string): void {
  if (scope.isActive()) ElMessage.success('采购草稿已保存。');
  refreshChanged(id, true);
}
function refreshChanged(id: string, reveal = false): void {
  if (details.has(id)) details.delete(id);
  if (expanded.value.includes(id)) void loadExpanded(id);
  if (reveal || detailId.value === id || !detailId.value) {
    void openDetail(id, undefined, detailId.value === id ? focusedLineId.value : undefined);
  }
  void refreshList();
}

onMounted(() => {
  void refreshList();
  applyLocation();
});
onActivated(() => {
  active.value = true;
  if (refreshOnReturn && !loading.value) void refreshList();
  if (detailRefreshOnReturn && !detailLoading.value) reloadDetail();
  for (const id of expanded.value)
    if (!details.has(id) || !details.get(id)?.order) void loadExpanded(id);
  applyLocation();
});
onDeactivated(() => {
  active.value = false;
  for (const id of expandedRequests.keys()) stopExpanded(id);
});
onScopeDispose(() => {
  disposed = true;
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
.status-filter {
  width: 140px;
}
.purchase-table :deep(.el-table__header th) {
  background: var(--el-fill-color-light);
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
