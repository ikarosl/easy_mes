<template>
  <section class="receipt-page">
    <CompactFilterPanel
      label="到货筛选"
      layout="page"
      :loading="loading"
      :disabled="modalOpen"
      @apply="search"
      @clear="reset"
    >
      <el-form-item
        label="关键词"
        class="receipt-keyword-filter"
      >
        <el-input
          v-model="filterInput.keyword"
          clearable
          maxlength="100"
          placeholder="搜索单号、供应商、物料或版本"
        />
      </el-form-item>
      <el-form-item label="完整到货单号">
        <el-input
          v-model="filterInput.receiptNo"
          clearable
          maxlength="100"
          placeholder="输入完整到货单号"
          @clear="clearReceiptNo"
        />
      </el-form-item>
      <el-form-item
        label="采购行编号"
        :error="sourceFilterError"
      >
        <el-input
          v-model="filterInput.purchaseOrderLineId"
          clearable
          inputmode="numeric"
          maxlength="20"
          placeholder="输入来源采购行编号"
          @input="sourceFilterError = ''"
          @clear="clearPurchaseLine"
        />
        <span
          v-if="sourceSummary"
          class="source-summary"
          :title="sourceSummary"
        >
          {{ sourceSummary }}
        </span>
      </el-form-item>
      <el-form-item
        label="状态"
        class="receipt-status-filter"
      >
        <el-select v-model="filterInput.status">
          <el-option
            value="all"
            label="全部"
          />
          <el-option
            value="active"
            label="有效"
          />
          <el-option
            value="voided"
            label="已作废"
          />
        </el-select>
      </el-form-item>
    </CompactFilterPanel>

    <div class="receipt-panel">
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="canRegister"
            type="primary"
            :icon="Plus"
            :disabled="modalOpen"
            @click="openCreate"
          >
            记录到货
          </el-button>
          <!--
          <el-button
            text
            :disabled="!receiptPage?.items.length || loading"
            @click="expandPage"
            >展开当前页</el-button
          >
          <el-button
            text
            :disabled="!expanded.size"
            @click="expanded = new Set()"
            >收起当前页</el-button
          >
          -->
        </template>
        <template #tools>
          <el-tooltip
            content="刷新到货列表"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              :loading="loading"
              aria-label="刷新到货列表"
              @click="load"
            />
          </el-tooltip>
        </template>
      </TableToolbar>
      <el-alert
        v-if="listError"
        :title="listError"
        type="error"
        :closable="false"
        class="list-notice"
        show-icon
      />
      <el-alert
        v-if="locationError"
        :title="locationError"
        type="error"
        :closable="false"
        class="list-notice"
        show-icon
      >
        <el-button
          link
          type="primary"
          :disabled="modalOpen"
          @click="applyLocation"
          >重试定位</el-button
        >
      </el-alert>
      <div
        v-if="focus || sourceFocusVisible"
        class="receipt-focus"
      >
        <span>明细定位 · {{ focus?.receiptNo || '来源采购行' }}</span>
        <el-button
          link
          type="primary"
          @click="clearLineFocus"
          >清除行定位</el-button
        >
      </div>
      <ReceiptListTable
        v-loading="loading"
        :receipts="receiptPage?.items ?? []"
        row-key="id"
        :expanded-keys="[...expanded]"
        preserve-expanded-content
        :empty-text="emptyText"
        @toggle="toggleReceipt($event.id)"
      >
        <template #lines="{ receipt, expanded: isExpanded }">
          <ReceiptWorklistLines
            :receipt="receipt"
            :expanded="isExpanded"
            :revision="revision"
            :scope="scope"
            :highlighted-purchase-line-id="
              receipt.receiptNo === focus?.receiptNo ? focus.purchaseOrderLineId : undefined
            "
            :highlighted-line-id="
              focus === undefined
                ? receipt.matchedLine?.receiptLineId
                : receipt.receiptNo === focus?.receiptNo
                  ? focus.lineId
                  : undefined
            "
            @locate="locateLine(receipt.receiptNo, $event)"
            @detail="openDetail(receipt.id, $event)"
          />
        </template>
        <template #actions="{ receipt }">
          <el-button
            link
            type="primary"
            @click="openDetail(receipt.id)"
            >单据详情</el-button
          >
        </template>
      </ReceiptListTable>
      <PaginationFooter
        :total="receiptPage?.total"
        :current-page="page"
        :page-size="pageSize"
        :disabled="loading"
        total-suffix="张到货单"
        @page-change="changePage"
        @update:page-size="changePageSize"
      />
    </div>

    <ReceiptCreateDialog
      ref="editor"
      :scope="scope"
      :can-register="canRegister"
      @saved="saved"
      @closed="clearAppliedLocation"
    />
    <ReceiptDetailDialog
      ref="detail"
      :scope="scope"
      :can-void="canVoid"
      :can-handle="canHandle"
      @loaded="locateReceiptDetail"
      @changed="refreshAfterWrite"
      @closed="clearAppliedLocation"
    />
  </section>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import { receiptPermissions } from '@mes/contracts/procurement';
import {
  computed,
  onActivated,
  onMounted,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ReceiptDetailDto, ReceiptPageDto } from '../../api/generated/api.schemas';
import {
  getReceiptLineLocation,
  listPurchaseReceipts,
} from '../../api/generated/procurement-receipts';
import CompactFilterPanel from '../../components/CompactFilterPanel.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import ReceiptCreateDialog from './receipts/ReceiptCreateDialog.vue';
import ReceiptDetailDialog from './receipts/ReceiptDetailDialog.vue';
import { receiptRouteName, useReceiptPageScope } from './receipts/receipt-page-scope';
import ReceiptListTable from './receipts/ReceiptListTable.vue';
import ReceiptWorklistLines from './receipts/ReceiptWorklistLines.vue';

defineOptions({ name: 'PurchaseReceiptsPage' });
type StatusFilter = 'all' | 'active' | 'voided';
interface ReceiptFilters {
  keyword: string;
  receiptNo: string;
  purchaseOrderLineId: string;
  status: StatusFilter;
}

interface ReceiptFocus {
  receiptNo: string;
  lineId: string;
  purchaseOrderLineId: string;
}

interface ReceiptDialogState {
  visible: boolean;
  dirty: boolean;
  busy: boolean;
}

const route = useRoute();
const router = useRouter();
const scope = useReceiptPageScope();
const auth = useAuthStore();
const canRegister = computed(() => auth.hasPermission(receiptPermissions.confirm));
const canVoid = computed(() => auth.hasPermission(receiptPermissions.void));
const canHandle = computed(() => auth.hasPermission(receiptPermissions.handle));
const emptyFilters: ReceiptFilters = {
  keyword: '',
  receiptNo: '',
  purchaseOrderLineId: '',
  status: 'all',
};
const filterInput = reactive({ ...emptyFilters });
const filters = shallowRef<ReceiptFilters>(emptyFilters);
// undefined 沿用查询命中的采购行，null 表示用户已清除这处高亮。
const focus = shallowRef<ReceiptFocus | null>();
const page = ref(1);
const pageSize = ref(10);
const revision = ref(0);
const receiptPage = shallowRef<ReceiptPageDto>();
const expanded = ref(new Set<string>());
const loading = ref(false);
const listError = ref('');
const locationError = ref('');
const sourceFilterError = ref('');
const editor = useTemplateRef<ReceiptDialogState & { open(orderId?: string): boolean }>('editor');
const detail = useTemplateRef<
  ReceiptDialogState & {
    open(id: string, lineId?: string): boolean;
    matches(receiptId: string, receiptLineId: string): boolean;
  }
>('detail');
const modalOpen = computed(() => Boolean(editor.value?.visible || detail.value?.visible));
const listRead = useLatestReadRequest(() => (loading.value = false));
const locationRead = useLatestReadRequest(() => undefined);
let pendingList = false;
let lastQuery = '';
let lastListPath = '';
let appliedLocation = '';
let savedId = '';

const dialogLocation = computed(() => ({
  receiptId: queryText('receiptId'),
  receiptLineId: queryText('receiptLineId'),
  purchaseOrderId: queryText('purchaseOrderId'),
}));
const locationKey = computed(() => {
  const target = dialogLocation.value;
  return route.name === receiptRouteName &&
    (target.receiptId || target.receiptLineId || target.purchaseOrderId)
    ? JSON.stringify(target)
    : '';
});
const sourceSummary = computed(() => {
  const source = receiptPage.value?.source;
  if (source && filterInput.purchaseOrderLineId === filters.value.purchaseOrderLineId)
    return `${source.purchaseNo} · ${source.materialName}`;
  return '';
});
const focusedReceipt = computed(() =>
  receiptPage.value?.items.find((item) => item.receiptNo === focus.value?.receiptNo),
);
const sourceFocusVisible = computed(
  () =>
    focus.value === undefined &&
    receiptPage.value?.items.some((item) => item.matchedLine && expanded.value.has(item.id)),
);
const emptyText = computed(() => {
  if (listError.value) return '到货列表未加载';
  if (loading.value && !receiptPage.value) return '正在读取到货记录…';
  const { receiptNo, purchaseOrderLineId, keyword, status } = filters.value;
  if (purchaseOrderLineId && receiptPage.value?.source === null) return '找不到这个采购行。';
  if (
    purchaseOrderLineId &&
    !receiptNo &&
    !keyword &&
    status === 'all' &&
    receiptPage.value?.total === 0
  ) {
    const source = receiptPage.value.source;
    if (source) return `采购单 ${source.purchaseNo} 的${source.materialName}暂无到货记录。`;
  }
  return receiptNo || purchaseOrderLineId || keyword || status !== 'all'
    ? '当前筛选下没有到货单。'
    : '当前页没有到货单。';
});
const closeState = computed(() => {
  if (editor.value?.busy || detail.value?.busy) return 'saving';
  return editor.value?.dirty || detail.value?.dirty ? 'dirty' : 'clean';
});
const unregisterClose = useTabsStore().registerCloseGuard(receiptRouteName, () => closeState.value);

async function load(): Promise<void> {
  if (!listRead.isActive() || !scope.isCurrent()) return;
  const { receiptNo, purchaseOrderLineId, keyword, status } = filters.value;
  const query = {
    page: page.value,
    pageSize: pageSize.value,
    receiptNo: receiptNo || undefined,
    purchaseOrderLineId: purchaseOrderLineId || undefined,
    keyword: keyword || undefined,
    voided: status === 'all' ? undefined : status === 'voided',
  };
  const key = JSON.stringify(query);
  const changed = key !== lastQuery;
  if (changed) {
    receiptPage.value = undefined;
    expanded.value.clear();
  }
  lastQuery = key;
  const current = listRead.begin(() => scope.isCurrent());
  loading.value = true;
  pendingList = true;
  listError.value = '';
  try {
    const { data } = await listPurchaseReceipts(query, {
      signal: current.signal,
      skipErrorHandling: true,
    });
    if (!current.isCurrent()) return;
    receiptPage.value = data;
    const [onlyReceipt] = data.items;
    if (changed && (receiptNo || purchaseOrderLineId) && data.total === 1 && onlyReceipt) {
      expanded.value.add(onlyReceipt.id);
    }
    revealFocus();
    revision.value++;
  } catch (cause) {
    if (current.isCurrent())
      listError.value = scope.readError(cause, '到货列表读取失败，请刷新重试。');
  } finally {
    if (current.isCurrent()) {
      loading.value = false;
      pendingList = false;
    }
  }
}

function queryText(key: string): string {
  const value = route.query[key];
  return typeof value === 'string' ? value : '';
}

function revealFocus(): void {
  const target = focusedReceipt.value;
  if (target) expanded.value.add(target.id);
}

function replaceListLocation(): void {
  if (route.name !== receiptRouteName) return;
  const { keyword, receiptNo, purchaseOrderLineId, status } = filters.value;
  void router.replace({
    hash: route.hash,
    query: {
      ...route.query,
      keyword: keyword || undefined,
      receiptNo: receiptNo || undefined,
      sourcePurchaseOrderLineId: purchaseOrderLineId || undefined,
      status: status === 'all' ? undefined : status,
      focusReceiptNo: focus.value?.receiptNo === receiptNo ? undefined : focus.value?.receiptNo,
      focusLineId: focus.value?.lineId || undefined,
      focusPurchaseOrderLineId: focus.value?.purchaseOrderLineId || undefined,
      clearSourceFocus: focus.value === null ? '1' : undefined,
      purchaseOrderLineId: undefined,
      locate: undefined,
    },
  });
}

function setFilters(next: ReceiptFilters): void {
  sourceFilterError.value = '';
  if (!next.purchaseOrderLineId && focus.value === null) focus.value = undefined;
  filters.value = next;
  changePage(1);
}

function search(): void {
  filterInput.keyword = filterInput.keyword.trim();
  filterInput.receiptNo = filterInput.receiptNo.trim();
  filterInput.purchaseOrderLineId = filterInput.purchaseOrderLineId.trim();
  const id = filterInput.purchaseOrderLineId;
  if (id && (!/^[1-9]\d{0,19}$/u.test(id) || (id.length === 20 && id > '18446744073709551615'))) {
    sourceFilterError.value = '请输入有效的采购行编号。';
    return;
  }
  setFilters({ ...filterInput });
  replaceListLocation();
}

function reset(): void {
  Object.assign(filterInput, emptyFilters);
  search();
}

function clearReceiptNo(): void {
  if (!filters.value.receiptNo) return;
  setFilters({ ...filters.value, receiptNo: '' });
  replaceListLocation();
}

function clearPurchaseLine(): void {
  if (!filters.value.purchaseOrderLineId) return;
  setFilters({ ...filters.value, purchaseOrderLineId: '' });
  replaceListLocation();
}

function locateLine(receiptNo: string, lineId: string): void {
  focus.value = { receiptNo, lineId, purchaseOrderLineId: '' };
  replaceListLocation();
}

function clearLineFocus(): void {
  focus.value = filters.value.purchaseOrderLineId ? null : undefined;
  replaceListLocation();
}

function changePage(next: number): void {
  page.value = next;
  void load();
}

function changePageSize(next: number): void {
  pageSize.value = next;
  changePage(1);
}

function toggleReceipt(id: string): void {
  if (expanded.value.has(id)) expanded.value.delete(id);
  else expanded.value.add(id);
}

/*
function expandPage(): void {
  expanded.value = new Set(receiptPage.value?.items.map((receipt) => receipt.id));
}

*/

function openCreate(): void {
  if (modalOpen.value) return;
  locationRead.invalidate();
  editor.value?.open();
}

function openDetail(id: string, lineId?: string): void {
  if (modalOpen.value) return;
  locationRead.invalidate();
  detail.value?.open(id, lineId);
}

function applyListLocation(): void {
  if (
    route.name !== receiptRouteName ||
    route.fullPath === lastListPath ||
    !scope.isActive() ||
    !scope.isCurrent() ||
    modalOpen.value
  )
    return;
  lastListPath = route.fullPath;
  const receiptNo = queryText('receiptNo').trim();
  const purchaseOrderLineId = queryText('purchaseOrderLineId');
  const keyword = queryText('keyword').trim();
  const routeStatus = queryText('status');
  const status = routeStatus === 'active' || routeStatus === 'voided' ? routeStatus : 'all';
  const sourceLineId =
    queryText('sourcePurchaseOrderLineId') || (receiptNo ? '' : purchaseOrderLineId);
  const lineId = queryText('focusLineId');
  const focusedPurchaseLineId =
    queryText('focusPurchaseOrderLineId') || (receiptNo ? purchaseOrderLineId : '');
  const focusedReceiptNo = queryText('focusReceiptNo') || receiptNo;
  const explicit = route.query.locate === '1';
  if (
    locationKey.value &&
    !receiptNo &&
    !keyword &&
    !sourceLineId &&
    !focusedReceiptNo &&
    status === 'all'
  ) {
    if (!lastQuery) void load();
    return;
  }

  if (focusedReceiptNo && (lineId || focusedPurchaseLineId)) {
    focus.value = {
      receiptNo: focusedReceiptNo,
      lineId,
      purchaseOrderLineId: focusedPurchaseLineId,
    };
  } else {
    focus.value = sourceLineId && route.query.clearSourceFocus === '1' ? null : undefined;
  }
  const next: ReceiptFilters = { keyword, receiptNo, purchaseOrderLineId: sourceLineId, status };
  const changed =
    next.keyword !== filters.value.keyword ||
    next.receiptNo !== filters.value.receiptNo ||
    next.purchaseOrderLineId !== filters.value.purchaseOrderLineId ||
    next.status !== filters.value.status;
  if (changed || explicit) {
    Object.assign(filterInput, next);
    setFilters(next);
  } else if (!lastQuery) {
    void load();
  } else {
    revealFocus();
  }
  if (explicit || purchaseOrderLineId) replaceListLocation();
}

async function applyLocation(): Promise<void> {
  const key = locationKey.value;
  if (!key || key === appliedLocation || !scope.isActive() || !scope.isCurrent()) return;
  if (modalOpen.value) {
    if (detail.value?.matches(dialogLocation.value.receiptId, dialogLocation.value.receiptLineId))
      appliedLocation = key;
    return;
  }
  const { receiptId, receiptLineId, purchaseOrderId } = dialogLocation.value;
  const current = locationRead.begin(
    () => key === locationKey.value && !modalOpen.value && scope.isCurrent(),
  );
  locationError.value = '';
  try {
    if (receiptLineId) {
      const { data } = await getReceiptLineLocation(receiptLineId, {
        signal: current.signal,
        skipErrorHandling: true,
      });
      if (current.isCurrent() && detail.value?.open(data.receiptId, receiptLineId))
        appliedLocation = key;
    } else if (receiptId) {
      if (detail.value?.open(receiptId)) appliedLocation = key;
    } else if (canRegister.value) {
      if (editor.value?.open(purchaseOrderId)) appliedLocation = key;
    } else {
      locationError.value = '当前账号没有登记到货的权限。';
    }
  } catch (cause) {
    if (current.isCurrent()) locationError.value = scope.readError(cause, '到货明细定位失败。');
  }
}

function locateReceiptDetail(receipt: ReceiptDetailDto): void {
  const target = dialogLocation.value;
  if (!scope.isCurrent() || (!target.receiptLineId && !target.receiptId)) return;
  if (target.receiptId && target.receiptId !== receipt.id) return;
  if (target.receiptLineId && !receipt.lines.some((line) => line.id === target.receiptLineId))
    return;
  if (filters.value.receiptNo === receipt.receiptNo && focus.value?.lineId === target.receiptLineId)
    return;
  focus.value = target.receiptLineId
    ? { receiptNo: receipt.receiptNo, lineId: target.receiptLineId, purchaseOrderLineId: '' }
    : undefined;
  const next = { ...emptyFilters, receiptNo: receipt.receiptNo };
  Object.assign(filterInput, next);
  setFilters(next);
  replaceListLocation();
}

function clearAppliedLocation(): void {
  if (locationKey.value && locationKey.value === appliedLocation) {
    const { receiptId, receiptLineId, purchaseOrderId, ...query } = route.query;
    appliedLocation = '';
    void router.replace({ query, hash: route.hash });
  } else {
    applyListLocation();
    void applyLocation();
  }
}

function refreshAfterWrite(): void {
  if (scope.isActive()) void load();
  else pendingList = true;
}

function saved(id: string): void {
  savedId = id;
  clearAppliedLocation();
  refreshAfterWrite();
  openSaved();
}

function openSaved(): void {
  if (savedId && detail.value?.open(savedId)) savedId = '';
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

watch(() => (route.name === receiptRouteName ? route.fullPath : ''), applyListLocation, {
  flush: 'post',
});
watch(
  locationKey,
  () => {
    locationRead.invalidate();
    locationError.value = '';
    void applyLocation();
  },
  { flush: 'post' },
);
watch(closeState, (state) => {
  if (state === 'clean') window.removeEventListener('beforeunload', warnBeforeUnload);
  else window.addEventListener('beforeunload', warnBeforeUnload);
});
onMounted(() => {
  applyListLocation();
  void applyLocation();
});
onActivated(() => {
  applyListLocation();
  if (pendingList && !loading.value) void load();
  openSaved();
  void applyLocation();
});
onScopeDispose(() => {
  unregisterClose();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<style scoped>
.receipt-keyword-filter {
  --filter-field-width: 11rem;
}
.receipt-status-filter {
  --filter-field-width: 7rem;
}
.receipt-page {
  display: grid;
  gap: 16px;
  min-width: 0;
}

.receipt-panel {
  min-width: 0;
  overflow: clip;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.list-notice {
  width: auto;
  margin: 6px 16px 12px;
}
.source-summary {
  max-inline-size: 100%;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.receipt-focus {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin: 0 16px 8px;
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
}
</style>
