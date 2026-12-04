<template>
  <section class="receipt-page">
    <div class="receipt-panel receipt-query">
      <el-form
        inline
        aria-label="到货筛选"
        @submit.prevent="search"
      >
        <el-form-item label="到货 / 采购 / 供应商 / 物料">
          <el-input
            v-model="searchInput"
            clearable
            maxlength="100"
            placeholder="搜索单号、供应商、物料或版本"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="statusInput"
            class="status-filter"
            aria-label="到货状态"
          >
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
        <el-form-item>
          <el-button
            type="primary"
            native-type="submit"
            :loading="loading"
            >查询</el-button
          >
          <el-button @click="reset">重置</el-button>
        </el-form-item>
      </el-form>
    </div>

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
            :highlighted-purchase-line-id="purchaseLineId"
            :highlighted-line-id="
              receipt.id === focusedReceiptId ? focusedReceiptLineId : undefined
            "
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
const searchInput = ref('');
const statusInput = ref<StatusFilter>('all');
const keyword = ref('');
const exactReceiptNo = ref('');
const purchaseLineId = ref('');
const focusedReceiptId = ref('');
const focusedReceiptLineId = ref('');
const status = ref<StatusFilter>('all');
const page = ref(1);
const pageSize = ref(10);
const revision = ref(0);
const receiptPage = shallowRef<ReceiptPageDto>();
const expanded = ref(new Set<string>());
const loading = ref(false);
const listError = ref('');
const locationError = ref('');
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
let appliedLocation = '';
let savedId = '';

const location = computed(() => ({
  receiptId: typeof route.query.receiptId === 'string' ? route.query.receiptId : '',
  receiptLineId: typeof route.query.receiptLineId === 'string' ? route.query.receiptLineId : '',
  purchaseOrderId:
    typeof route.query.purchaseOrderId === 'string' ? route.query.purchaseOrderId : '',
  purchaseOrderLineId:
    typeof route.query.purchaseOrderLineId === 'string' ? route.query.purchaseOrderLineId : '',
  receiptNo: typeof route.query.receiptNo === 'string' ? route.query.receiptNo : '',
  focusLineId: typeof route.query.focusLineId === 'string' ? route.query.focusLineId : '',
}));
const locationKey = computed(() =>
  route.name === receiptRouteName ? JSON.stringify(location.value) : '',
);
const emptyText = computed(() => {
  if (listError.value) return '到货列表未加载';
  if (loading.value && !receiptPage.value) return '正在读取到货记录…';
  if (purchaseLineId.value && !exactReceiptNo.value && receiptPage.value) {
    const source = receiptPage.value.source;
    return source
      ? `采购单 ${source.purchaseNo} 的${source.materialName}暂无到货记录。`
      : '找不到这个采购行。';
  }
  return keyword.value || status.value !== 'all' ? '当前筛选下没有到货单。' : '当前页没有到货单。';
});
const closeState = computed(() => {
  if (editor.value?.busy || detail.value?.busy) return 'saving';
  return editor.value?.dirty || detail.value?.dirty ? 'dirty' : 'clean';
});
const unregisterClose = useTabsStore().registerCloseGuard(receiptRouteName, () => closeState.value);

async function load(): Promise<void> {
  if (!listRead.isActive() || !scope.isCurrent()) return;
  const query = {
    page: page.value,
    pageSize: pageSize.value,
    receiptNo: exactReceiptNo.value || undefined,
    purchaseOrderLineId: !exactReceiptNo.value ? purchaseLineId.value || undefined : undefined,
    keyword: exactReceiptNo.value ? undefined : keyword.value || undefined,
    voided: status.value === 'all' ? undefined : status.value === 'voided',
  };
  const key = JSON.stringify(query);
  if (key !== lastQuery) {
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
    if (focusedReceiptLineId.value || purchaseLineId.value) {
      const target = exactReceiptNo.value
        ? data.items.find((item) => item.receiptNo === exactReceiptNo.value)
        : data.total === 1
          ? data.items[0]
          : undefined;
      if (target) {
        focusedReceiptId.value = target.id;
        expanded.value.add(target.id);
      }
    }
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

function clearReceiptFocus(): void {
  purchaseLineId.value = '';
  exactReceiptNo.value = '';
  focusedReceiptId.value = '';
  focusedReceiptLineId.value = '';
}

function submitSearch(): void {
  keyword.value = searchInput.value.trim();
  status.value = statusInput.value;
  changePage(1);
}

function search(): void {
  clearReceiptFocus();
  if (location.value.receiptNo || location.value.purchaseOrderLineId) {
    const { receiptNo, focusLineId, purchaseOrderLineId, locate, ...query } = route.query;
    appliedLocation = '';
    locationRead.invalidate();
    locationError.value = '';
    void router.replace({ query });
  }
  submitSearch();
}

function reset(): void {
  searchInput.value = '';
  statusInput.value = 'all';
  search();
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

async function applyLocation(): Promise<void> {
  const key = locationKey.value;
  const explicit = route.query.locate === '1';
  if (!key || (key === appliedLocation && !explicit) || !scope.isActive() || !scope.isCurrent())
    return;
  if (modalOpen.value) {
    if (detail.value?.matches(location.value.receiptId, location.value.receiptLineId))
      appliedLocation = key;
    return;
  }
  const { receiptId, receiptLineId, purchaseOrderId, purchaseOrderLineId, receiptNo, focusLineId } =
    location.value;
  if (!(receiptId || receiptLineId || purchaseOrderId || purchaseOrderLineId || receiptNo)) return;
  const current = locationRead.begin(
    () => key === locationKey.value && !modalOpen.value && scope.isCurrent(),
  );
  locationError.value = '';
  try {
    if (!receiptId && !receiptLineId && (receiptNo || purchaseOrderLineId)) {
      clearReceiptFocus();
      purchaseLineId.value = purchaseOrderLineId;
      exactReceiptNo.value = searchInput.value = receiptNo;
      focusedReceiptLineId.value = focusLineId;
      statusInput.value = 'all';
      expanded.value.clear();
      appliedLocation = key;
      submitSearch();
      if (explicit) {
        const { locate, ...query } = route.query;
        void router.replace({ query });
      }
    } else if (receiptLineId) {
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
  const target = location.value;
  if (!scope.isCurrent() || (!target.receiptLineId && !target.receiptId)) return;
  if (target.receiptId && target.receiptId !== receipt.id) return;
  if (target.receiptLineId && !receipt.lines.some((line) => line.id === target.receiptLineId))
    return;
  if (focusedReceiptId.value === receipt.id && focusedReceiptLineId.value === target.receiptLineId)
    return;
  purchaseLineId.value = '';
  focusedReceiptId.value = receipt.id;
  focusedReceiptLineId.value = target.receiptLineId;
  exactReceiptNo.value = receipt.receiptNo;
  searchInput.value = receipt.receiptNo;
  statusInput.value = 'all';
  submitSearch();
}

function clearAppliedLocation(): void {
  if (
    (location.value.receiptId || location.value.receiptLineId || location.value.purchaseOrderId) &&
    locationKey.value === appliedLocation
  ) {
    const { receiptId, receiptLineId, purchaseOrderId, ...query } = route.query;
    appliedLocation = '';
    void router.replace({ query });
  } else {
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

watch(
  [locationKey, () => route.query.locate],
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
  if (!location.value.receiptNo && !location.value.purchaseOrderLineId) void load();
  void applyLocation();
});
onActivated(() => {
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

.receipt-query {
  padding: 16px 20px 0;
}
.receipt-query :deep(.el-input) {
  width: min(300px, 55vw);
}
.status-filter {
  width: 105px;
}
.list-notice {
  width: auto;
  margin: 6px 16px 12px;
}
</style>
