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
      <div
        v-if="purchaseOrderLineId"
        class="receipt-source-filter"
      >
        <span>采购行 ID {{ purchaseOrderLineId }}</span>
        <el-button
          type="primary"
          link
          @click="clearPurchaseLineFilter"
          >清除采购行筛选</el-button
        >
      </div>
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
        :quantity-label="purchaseOrderLineId ? '本次到货' : '物料行'"
        :empty-text="listError ? '到货列表未加载' : '当前页没有到货单。'"
        @toggle="toggleReceipt($event.id)"
      >
        <template #lines="{ receipt, expanded: isExpanded }">
          <ReceiptWorklistLines
            :receipt="receipt"
            :expanded="isExpanded"
            :revision="revision"
            :scope="scope"
            @detail="openDetail(receipt.id, $event)"
          />
        </template>
        <template #quantity="{ receipt }">
          {{
            receipt.matchedLine
              ? receipt.matchedLine.receivedQuantity + ' ' + receipt.matchedLine.unit
              : receipt.lineCount
          }}
        </template>
        <template #actions="{ receipt }">
          <el-button
            link
            type="primary"
            @click="openDetail(receipt.id, receipt.matchedLine?.receiptLineId)"
            >{{ receipt.matchedLine ? '查看本行' : '单据详情' }}</el-button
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
import type { ReceiptPageDto } from '../../api/generated/api.schemas';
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
const routePurchaseOrderLineId = computed(() => {
  if (route.name !== receiptRouteName) return undefined;
  const id = route.query.purchaseOrderLineId;
  return typeof id === 'string' ? id : '';
});
const purchaseOrderLineId = ref(routePurchaseOrderLineId.value ?? '');
const searchInput = ref('');
const statusInput = ref<StatusFilter>('all');
const keyword = ref('');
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
const detail = useTemplateRef<ReceiptDialogState & { open(id: string, lineId?: string): boolean }>(
  'detail',
);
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
}));
const locationKey = computed(() =>
  route.name === receiptRouteName ? JSON.stringify(location.value) : '',
);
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
    keyword: keyword.value || undefined,
    voided: status.value === 'all' ? undefined : status.value === 'voided',
    purchaseOrderLineId: purchaseOrderLineId.value || undefined,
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

function search(): void {
  keyword.value = searchInput.value.trim();
  status.value = statusInput.value;
  changePage(1);
}

function reset(): void {
  searchInput.value = '';
  statusInput.value = 'all';
  if (purchaseOrderLineId.value) {
    keyword.value = '';
    status.value = 'all';
    clearPurchaseLineFilter();
  } else {
    search();
  }
}

function clearPurchaseLineFilter(): void {
  const { purchaseOrderLineId, ...query } = route.query;
  void router.replace({ query });
}

function applyPurchaseLineFilter(): boolean {
  const lineId = routePurchaseOrderLineId.value;
  if (lineId === undefined || lineId === purchaseOrderLineId.value) return false;
  purchaseOrderLineId.value = lineId;
  page.value = 1;
  if (lineId) {
    searchInput.value = '';
    keyword.value = '';
    statusInput.value = 'all';
    status.value = 'all';
  }
  return true;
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
  if (!key || key === appliedLocation || modalOpen.value || !scope.isActive() || !scope.isCurrent())
    return;
  const { receiptId, receiptLineId, purchaseOrderId } = location.value;
  if (!(receiptId || receiptLineId || purchaseOrderId)) return;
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

function clearAppliedLocation(): void {
  if (locationKey.value && locationKey.value === appliedLocation) {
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
  locationKey,
  () => {
    locationRead.invalidate();
    locationError.value = '';
    void applyLocation();
  },
  { flush: 'post' },
);
watch(
  routePurchaseOrderLineId,
  () => {
    if (applyPurchaseLineFilter()) {
      if (scope.isActive()) void load();
      else pendingList = true;
    }
  },
  { flush: 'post' },
);
watch(closeState, (state) => {
  if (state === 'clean') window.removeEventListener('beforeunload', warnBeforeUnload);
  else window.addEventListener('beforeunload', warnBeforeUnload);
});
onMounted(() => {
  void load();
  void applyLocation();
});
onActivated(() => {
  if (applyPurchaseLineFilter() || (pendingList && !loading.value)) void load();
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
  overflow: hidden;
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
.receipt-source-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-bottom: 14px;
}
.status-filter {
  width: 105px;
}
.list-notice {
  width: auto;
  margin: 6px 16px 12px;
}
</style>
