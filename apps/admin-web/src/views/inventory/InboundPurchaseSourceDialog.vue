<template>
  <Teleport to="#admin-content">
    <RouteDialog
      :model-value="active"
      :title="title"
      width="min(650px, calc(100% - 24px))"
      :before-close="close"
      :show-close="!submission.submitting.value"
    >
      <el-form
        label-position="top"
        :disabled="locked"
        @submit.prevent="save"
      >
        <el-form-item
          v-if="purchase"
          label="采购行"
          >{{ purchase.purchaseNo }} · 采购行 ID {{ purchase.id }} ·
          {{ purchase.supplierName }}</el-form-item
        >
        <el-form-item
          v-if="purchase"
          label="补关联入库行"
          required
        >
          <RemoteSearchSelect
            :model-value="candidate?.id ?? null"
            :options="lineOptions"
            :loading="lines.loading.value"
            :error="lines.failed.value"
            :has-more="lines.hasMore.value"
            :missing-selection-label="candidate ? lineLabel(candidate) : undefined"
            placeholder="搜索入库单号、入库行 ID 或批号"
            paginated
            @open="lines.open"
            @search="lines.search"
            @refresh="lines.refresh"
            @load-more="lines.loadMore"
            @update:model-value="chooseLine"
          />
        </el-form-item>
        <template v-else-if="inbound">
          <el-form-item label="入库行"
            >{{ inbound.order.orderNo }} · 入库行 ID {{ inbound.line.id }} ·
            {{ inbound.line.name }} · {{ inbound.line.batchCode }}</el-form-item
          >
          <el-form-item label="原采购来源">{{
            original ? purchaseLabel(original) : '未关联采购行'
          }}</el-form-item>
          <el-form-item
            label="采购行"
            required
          >
            <RemoteSearchSelect
              :model-value="chosen?.purchaseOrderLineId ?? null"
              :options="purchaseOptions"
              :loading="purchases.loading.value"
              :error="purchases.failed.value"
              :has-more="purchases.hasMore.value"
              :missing-selection-label="chosen ? purchaseLabel(chosen) : undefined"
              placeholder="搜索采购单号、采购行 ID 或供应商"
              paginated
              @open="purchases.open"
              @search="purchases.search"
              @refresh="purchases.refresh"
              @load-more="purchases.loadMore"
              @update:model-value="choosePurchase"
            />
          </el-form-item>
        </template>
        <el-form-item
          v-if="targetId"
          label="到货行（选填）"
          :error="receiptConflict ? '原到货行属于另一采购行，请重选或清除。' : ''"
        >
          <RemoteSearchSelect
            :model-value="receipt?.id ?? null"
            :options="receiptOptions"
            :loading="receipts.loading.value"
            :error="receipts.failed.value"
            :has-more="receipts.hasMore.value"
            :missing-selection-label="receipt?.label"
            placeholder="搜索所选采购行的到货单"
            paginated
            @open="receipts.open"
            @search="receipts.search"
            @refresh="receipts.refresh"
            @load-more="receipts.loadMore"
            @update:model-value="chooseReceipt"
          />
        </el-form-item>
        <el-descriptions
          v-if="quantity != null"
          :column="1"
          border
        >
          <el-descriptions-item label="入库量">{{ quantity }} {{ unit }}</el-descriptions-item>
          <el-descriptions-item
            v-if="original && original.purchaseOrderLineId !== targetId"
            label="原采购行累计入库"
          >
            {{ preview(originalTotal, -quantity) }}
          </el-descriptions-item>
          <el-descriptions-item
            v-if="targetId"
            label="所选采购行累计入库"
          >
            {{ preview(targetTotal, targetId === original?.purchaseOrderLineId ? 0 : quantity) }}
          </el-descriptions-item>
        </el-descriptions>
        <InlineHint
          v-if="readError"
          tone="danger"
          >{{ readError }}
          <el-button
            link
            type="primary"
            @click="loadTotals"
            >重试</el-button
          ></InlineHint
        >
        <el-form-item
          label="办理原因"
          required
        >
          <el-input
            v-model="reason"
            type="textarea"
            :rows="2"
            maxlength="2000"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <SubmissionNotice
        :message="submission.failure.value"
        :conflict="submission.conflict.value"
        :unconfirmed="submission.unconfirmed.value"
        :retryable="submission.retryable.value"
        :busy="submission.submitting.value"
        can-refresh
        allow-discard
        @refresh="refreshConflict"
        @retry="retry"
        @discard="close"
      />
      <template #footer>
        <el-button
          :disabled="submission.submitting.value"
          @click="close"
          >取消</el-button
        >
        <el-button
          type="primary"
          :disabled="!canSubmit"
          :loading="submission.submitting.value"
          @click="save"
          >{{ title }}</el-button
        >
      </template>
    </RouteDialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { purchaseSourceMaintenancePermissions } from '@mes/contracts/inventory';
import type {
  InventoryLineDto,
  InventoryOrderDetailDto,
  InventoryPurchaseSourceDto,
  UnlinkedInboundLineDto,
} from '../../api/generated/api.schemas';
import {
  listUnlinkedInboundLines,
  listInboundPurchaseSourceOptions,
  listPurchaseInboundSources,
  listPurchaseInboundRecords,
  updateInboundPurchaseSource,
  getInventoryOrder,
} from '../../api/generated/inventory';
import RouteDialog from '../../components/RouteDialog.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import InlineHint from '../../components/InlineHint.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { inventoryReadError } from './use-inventory-list';
import {
  notifyPurchaseSourceChange,
  notifyPurchaseInboundChange,
} from './purchase-inbound-changes';

const props = defineProps<{
  purchase?: {
    id: string;
    orderId: string;
    purchaseNo: string;
    supplierName: string;
    unit: string;
  };
  inbound?: { order: InventoryOrderDetailDto; line: InventoryLineDto };
}>();
const emit = defineEmits<{ close: []; saved: [] }>();
const auth = useAuthStore(),
  route = useRoute();
const generation = auth.sessionGeneration;
const active = ref(true);
let disposed = false;
onActivated(() => (active.value = true));
onDeactivated(() => (active.value = false));
onScopeDispose(() => {
  disposed = true;
});
const scope = {
  isActive: () => active.value,
  isCurrent: () =>
    !disposed &&
    generation === auth.sessionGeneration &&
    purchaseSourceMaintenancePermissions.some(auth.hasPermission),
};
const submission = useIdempotentSubmission<{ id: string }>(
  scope,
  (result) => Boolean(result.id),
  'transport',
);
const locked = computed(
  () => submission.submitting.value || submission.unconfirmed.value || submission.conflict.value,
);
const original = shallowRef(props.inbound?.line.purchaseSource ?? null);
const chosen = shallowRef(original.value);
const candidate = shallowRef<UnlinkedInboundLineDto>();
const initialReceipt = props.inbound?.line.source;
type ReceiptChoice = { id: string; purchaseId: string; label: string; receiptId: string };
const receipt = shallowRef<ReceiptChoice | null>(
  initialReceipt
    ? {
        id: initialReceipt.receiptLineId,
        purchaseId: initialReceipt.purchaseOrderLineId,
        label: initialReceipt.receiptNo + ' · 到货行 ID ' + initialReceipt.receiptLineId,
        receiptId: initialReceipt.receiptId,
      }
    : null,
);
const reason = ref('');
const version = ref(props.inbound?.order.version);
const originalReceiptId = ref(initialReceipt?.receiptLineId);
const inboundQuantity = ref(props.inbound?.line.effectiveQuantity);
const title = computed(() =>
  props.purchase ? '补关联入库行' : original.value ? '更正采购来源' : '补关联采购行',
);
const targetId = computed(() => props.purchase?.id ?? chosen.value?.purchaseOrderLineId);
const quantity = computed(() => candidate.value?.quantity ?? inboundQuantity.value);
const unit = computed(() => props.purchase?.unit ?? props.inbound?.line.unit ?? '');
const receiptConflict = computed(() =>
  Boolean(receipt.value && receipt.value.purchaseId !== targetId.value),
);
const changed = computed(() =>
  props.purchase
    ? Boolean(candidate.value)
    : targetId.value !== original.value?.purchaseOrderLineId ||
      (receipt.value?.id ?? null) !== (originalReceiptId.value ?? null),
);
const dirty = computed(
  () => changed.value || !!reason.value.trim() || submission.unconfirmed.value,
);
const closeStatus = () =>
  submission.submitting.value
    ? ('saving' as const)
    : dirty.value
      ? ('dirty' as const)
      : ('clean' as const);
if (typeof route.name === 'string')
  onScopeDispose(useTabsStore().registerCloseGuard(route.name, closeStatus));
function warn(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}
watch(closeStatus, (s) => {
  if (s === 'clean') window.removeEventListener('beforeunload', warn);
  else window.addEventListener('beforeunload', warn);
});
onScopeDispose(() => window.removeEventListener('beforeunload', warn));
const lines = usePagedSearchOptions({
  active: () => scope.isActive() && scope.isCurrent() && !!props.purchase && !locked.value,
  async fetchPage(query, signal) {
    return (
      await listUnlinkedInboundLines(
        { ...query, purchaseOrderLineId: props.purchase!.id },
        { signal },
      )
    ).data;
  },
});
function lineLabel(row: UnlinkedInboundLineDto) {
  return (
    row.orderNo +
    ' · 入库行 ID ' +
    row.id +
    ' · ' +
    row.batchCode +
    ' · ' +
    row.quantity +
    ' ' +
    row.unit
  );
}
const lineOptions = computed(() =>
  lines.items.value.map((row) => ({ value: row.id, label: lineLabel(row) })),
);
function chooseLine(id: string | null) {
  candidate.value = lines.items.value.find((row) => row.id === id);
}
const purchases = usePagedSearchOptions({
  active: () => scope.isActive() && scope.isCurrent() && !!props.inbound && !locked.value,
  async fetchPage(query, signal) {
    const { data } = await listInboundPurchaseSourceOptions(
      props.inbound!.order.id,
      props.inbound!.line.id,
      query,
      { signal },
    );
    return { ...data, items: data.items.map((row) => ({ ...row, id: row.purchaseOrderLineId })) };
  },
});
function purchaseLabel(row: InventoryPurchaseSourceDto) {
  return row.purchaseNo + ' · 采购行 ID ' + row.purchaseOrderLineId + ' · ' + row.supplierName;
}
const purchaseOptions = computed(() =>
  purchases.items.value.map((row) => ({ value: row.id, label: purchaseLabel(row) })),
);
function choosePurchase(id: string | null) {
  chosen.value = purchases.items.value.find((row) => row.id === id) ?? null;
}
const receipts = usePagedSearchOptions({
  active: () => scope.isActive() && scope.isCurrent() && !!targetId.value && !locked.value,
  async fetchPage(query, signal) {
    const { data } = await listPurchaseInboundSources(
      { ...query, purchaseOrderLineId: targetId.value },
      { signal },
    );
    return {
      ...data,
      items: data.items.map((row) => ({
        id: row.receiptLineId,
        purchaseId: row.purchaseOrderLineId,
        receiptId: row.receiptId,
        label: row.receiptNo + ' · 到货行 ID ' + row.receiptLineId,
      })),
    };
  },
});
const receiptOptions = computed(() =>
  receipts.items.value
    .filter((row) => row.purchaseId === targetId.value)
    .map((row) => ({ value: row.id, label: row.label })),
);
function chooseReceipt(id: string | null) {
  receipt.value =
    receipts.items.value.find((row) => row.id === id && row.purchaseId === targetId.value) ?? null;
}

const totals = shallowRef(new Map<string, string>()),
  readError = ref('');
const reads = useLatestReadRequest(() => {});
const originalTotal = computed(() => totals.value.get(original.value?.purchaseOrderLineId ?? ''));
const targetTotal = computed(() => totals.value.get(targetId.value ?? ''));
async function loadTotals() {
  if (!active.value || !scope.isCurrent()) return;
  const read = reads.begin(scope.isCurrent);
  totals.value = new Map();
  readError.value = '';
  const ids = new Set(
    [original.value?.purchaseOrderLineId, targetId.value].filter((v): v is string => !!v),
  );
  try {
    const result = await Promise.all(
      [...ids].map(
        async (id) =>
          [
            id,
            (
              await listPurchaseInboundRecords(
                { purchaseOrderLineId: id, pageSize: 1 },
                { signal: read.signal, skipErrorHandling: true },
              )
            ).data.cumulativeInboundQuantity,
          ] as const,
      ),
    );
    if (read.isCurrent()) totals.value = new Map(result);
  } catch (cause) {
    if (read.isCurrent()) readError.value = inventoryReadError(cause, '累计入库量未加载');
  }
}
watch([targetId, () => original.value?.purchaseOrderLineId, active], loadTotals, {
  immediate: true,
  flush: 'post',
});
function preview(total: string | undefined, delta: number) {
  return total === undefined
    ? '读取中…'
    : total + ' → ' + (BigInt(total) + BigInt(delta)).toString() + ' ' + unit.value;
}
const canSubmit = computed(
  () =>
    !locked.value &&
    changed.value &&
    !!reason.value.trim() &&
    targetTotal.value !== undefined &&
    (!original.value || originalTotal.value !== undefined) &&
    quantity.value != null &&
    !receiptConflict.value,
);
async function close() {
  if (await submission.confirmDiscard(dirty.value)) emit('close');
}
function finish() {
  notifyPurchaseSourceChange([
    props.purchase?.orderId ?? chosen.value?.purchaseOrderId,
    original.value?.purchaseOrderId,
  ]);
  notifyPurchaseInboundChange([{ source: initialReceipt ?? null }, { source: receipt.value }]);
  if (active.value) ElMessage.success('采购来源已保存');
  emit('saved');
}
async function save() {
  if (!canSubmit.value || !targetId.value) return;
  const orderId = candidate.value?.orderId ?? props.inbound?.order.id,
    lineId = candidate.value?.id ?? props.inbound?.line.id;
  const checkedVersion = candidate.value?.version ?? version.value;
  if (!orderId || !lineId || !checkedVersion) return;
  const body = {
    purchaseOrderLineId: targetId.value,
    receiptLineId: receipt.value?.id ?? null,
    version: checkedVersion,
    reason: reason.value.trim(),
  };
  if (
    await submission.submit((options) =>
      updateInboundPurchaseSource(orderId, lineId, body, options),
    )
  )
    finish();
}
async function retry() {
  if (await submission.retry()) finish();
}
async function refreshConflict() {
  if (props.inbound) {
    try {
      const { data } = await getInventoryOrder('inbound', props.inbound.order.id);
      const row = data.lines.find((l) => l.id === props.inbound!.line.id);
      if (!row || !scope.isCurrent()) return;
      original.value = row.purchaseSource;
      inboundQuantity.value = row.effectiveQuantity;
      version.value = data.version;
      originalReceiptId.value = row.procurementReceiptLineId ?? undefined;
    } catch (cause) {
      readError.value = inventoryReadError(cause, '入库行未加载');
      return;
    }
  } else {
    candidate.value = undefined;
  }
  submission.reset();
  await loadTotals();
}
</script>
<style scoped>
.el-descriptions {
  margin-bottom: 16px;
}
</style>
