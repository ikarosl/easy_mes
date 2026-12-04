<template>
  <section class="inspection-page">
    <div class="query-panel">
      <el-form
        inline
        @submit.prevent="search"
      >
        <el-form-item label="到货 / 采购 / 供应商 / 物料">
          <el-input
            v-model="searchKeyword"
            clearable
            maxlength="100"
            placeholder="搜索单号、供应商、物料或版本"
            class="keyword"
          />
        </el-form-item>
        <el-form-item label="到货状态">
          <el-select
            v-model="searchState"
            class="status-filter"
          >
            <el-option
              value="all"
              label="全部"
            />
            <el-option
              value="valid"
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
    <div class="table-panel">
      <TableToolbar>
        <!--
        <template #actions>
          <el-button
            text
            :disabled="loading || !result?.items.length"
            @click="expandPage"
          >
            展开当前页到货单
          </el-button>
          <el-button
            text
            :disabled="!result?.items.length"
            @click="collapsePage"
            >收起当前页到货单</el-button
          >
        </template>
        -->
        <template #tools>
          <el-tooltip
            content="刷新到货目录"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              :loading="loading"
              aria-label="刷新到货目录"
              @click="load"
            />
          </el-tooltip>
        </template>
      </TableToolbar>
      <div
        v-loading="loading"
        class="receipt-list"
      >
        <InlineHint
          v-if="error"
          tone="danger"
          >{{ error }}</InlineHint
        >
        <div
          v-for="group in receiptGroups"
          :key="group.key"
          :class="{ 'located-block': group.key === 'located' }"
        >
          <div
            v-if="group.key === 'located'"
            class="located-heading"
          >
            <strong>跳转目标</strong>
            <el-button
              :icon="Close"
              text
              circle
              aria-label="关闭跳转目标"
              @click="clearLocation"
            />
          </div>
          <ReceiptListTable
            :receipts="group.receipts"
            row-key="receiptId"
            :expanded-keys="[...expanded]"
            :empty-text="error ? '到货目录未加载' : '当前筛选下暂无到货'"
            @toggle="toggle($event.receiptId)"
          >
            <template #lines="{ receipt }">
              <InspectionReceiptLines
                :state="states.get(receipt.receiptId)"
                :highlighted-line-id="locatedLine?.receiptLineId"
                :can-inspect="canInspect"
                @retry="loadLines(receipt.receiptId)"
                @open="openLine"
              />
            </template>
          </ReceiptListTable>
        </div>
      </div>
      <PaginationFooter
        :total="result?.total"
        :current-page="page"
        :page-size="pageSize"
        :disabled="loading"
        total-suffix="张到货单"
        @page-change="changePage"
        @update:page-size="changePageSize"
      />
    </div>
    <InboundInspectionDetailDialog
      ref="detail"
      @closed="clearRouteLocation"
      @changed="refreshChangedReceipt"
      @located="locate"
    />
  </section>
</template>

<script setup lang="ts">
import { Close, Refresh } from '@element-plus/icons-vue';
import { incomingInspectionPermissions } from '@mes/contracts/procurement';
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  useTemplateRef,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { InspectionReceiptDto } from '../../api/generated/api.schemas';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import InboundInspectionDetailDialog from './components/InboundInspectionDetailDialog.vue';
import InspectionReceiptLines from './components/InspectionReceiptLines.vue';
import ReceiptListTable from '../procurement/receipts/ReceiptListTable.vue';
import { incomingInspectionRoute } from './inspection-requests';
import type { InspectionLocation } from './use-incoming-inspection-detail';
import { useIncomingInspectionReceipts } from './use-incoming-inspection-receipts';

defineOptions({ name: 'InboundInspectionsPage' });
const detail = useTemplateRef('detail');
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const searchKeyword = ref('');
const searchState = ref<'all' | 'valid' | 'voided'>('all');
const {
  keyword,
  voided,
  page,
  pageSize,
  result,
  states,
  expanded,
  loading,
  error,
  locatedLine,
  load,
  loadLines,
  toggle,
  // expandPage,
  // collapsePage,
  locate,
  clearLocation: clearListLocation,
  refreshChangedReceipt,
} = useIncomingInspectionReceipts();
type ReceiptRow = Omit<InspectionReceiptDto, 'lineCount'> & { lineCount?: number };
const receiptGroups = computed<{ key: string; receipts: ReceiptRow[] }[]>(() => {
  const items = result.value?.items ?? [];
  const pageGroup = { key: 'page', receipts: items };
  const target = locatedLine.value;
  if (!target || items.some((receipt) => receipt.receiptId === target.receiptId))
    return [pageGroup];
  const lineCount = states.get(target.receiptId)?.items?.length;
  return [{ key: 'located', receipts: [{ ...target, lineCount }] }, pageGroup];
});
const canInspect = computed(() => auth.hasPermission(incomingInspectionPermissions.inspect));
const closeStatus = computed(() => detail.value?.closeStatus ?? 'clean');
const unregister = useTabsStore().registerCloseGuard(
  incomingInspectionRoute,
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

let active = true;
let lastLocation = '';
let accepted: Record<string, string> = {};
let locating = false;
let locateAgain = false;
function routeLocation(): InspectionLocation {
  return {
    receiptLineId:
      typeof route.query.receiptLineId === 'string' ? route.query.receiptLineId : undefined,
    reportId: typeof route.query.reportId === 'string' ? route.query.reportId : undefined,
    tab: route.query.tab === 'history' ? 'history' : undefined,
  };
}

async function locateFromRoute(): Promise<void> {
  if (!active || route.name !== incomingInspectionRoute) return;
  if (locating) {
    locateAgain = true;
    return;
  }
  const target = routeLocation();
  const key = JSON.stringify(target);
  if (lastLocation === key || (!target.receiptLineId && !target.reportId)) return;
  locating = true;
  lastLocation = key;
  try {
    await nextTick();
    if (
      !active ||
      route.name !== incomingInspectionRoute ||
      lastLocation !== key ||
      key !== JSON.stringify(routeLocation())
    )
      return;
    const opened = await detail.value?.open({ ...target, fromRoute: true });
    if (
      !active ||
      route.name !== incomingInspectionRoute ||
      lastLocation !== key ||
      key !== JSON.stringify(routeLocation())
    )
      return;
    if (opened) {
      accepted = {
        ...(target.receiptLineId ? { receiptLineId: target.receiptLineId } : {}),
        ...(target.reportId ? { reportId: target.reportId } : {}),
        ...(target.tab ? { tab: target.tab } : {}),
      };
    } else {
      lastLocation = JSON.stringify(accepted);
      await replaceLocation(accepted);
    }
  } finally {
    locating = false;
    if (locateAgain) {
      locateAgain = false;
      void locateFromRoute();
    }
  }
}

async function replaceLocation(target: Record<string, string>): Promise<void> {
  if (route.name !== incomingInspectionRoute) return;
  const query = { ...route.query };
  delete query.receiptLineId;
  delete query.reportId;
  delete query.tab;
  await router.replace({ query: { ...query, ...target } });
}

async function clearLocation(): Promise<void> {
  clearListLocation();
  await clearRouteLocation();
}

async function clearRouteLocation(): Promise<void> {
  accepted = {};
  lastLocation = '';
  if (route.query.receiptLineId || route.query.reportId || route.query.tab)
    await replaceLocation({});
}

function openLine(receiptLineId: string, reportId?: string): void {
  void detail.value?.open({ receiptLineId, reportId });
}

async function search(): Promise<void> {
  keyword.value = searchKeyword.value;
  voided.value = searchState.value === 'all' ? undefined : searchState.value === 'voided';
  page.value = 1;
  await clearLocation();
  await load();
}

function reset(): void {
  searchKeyword.value = '';
  searchState.value = 'all';
  void search();
}

async function changePage(next: number): Promise<void> {
  page.value = next;
  await clearLocation();
  await load();
}

async function changePageSize(size: number): Promise<void> {
  pageSize.value = size;
  await changePage(1);
}

watch(
  () => [route.name, route.query.receiptLineId, route.query.reportId, route.query.tab],
  locateFromRoute,
);
onMounted(() => {
  if (!loading.value && !result.value) void load();
  void locateFromRoute();
});
onActivated(() => {
  active = true;
  void locateFromRoute();
});
onDeactivated(() => (active = false));
onScopeDispose(() => {
  active = false;
  unregister();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<style scoped>
.inspection-page {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.query-panel,
.table-panel {
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.query-panel {
  padding: 16px 20px 0;
}
.keyword {
  width: min(260px, 55vw);
}
.status-filter {
  width: 126px;
}
.receipt-list {
  min-width: 0;
}
.located-block {
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--el-color-primary-light-5);
  border-radius: 8px;
}
.located-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
</style>
