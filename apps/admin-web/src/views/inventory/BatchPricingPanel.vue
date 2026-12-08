<template>
  <section
    v-loading="loading"
    class="batch-pricing"
    aria-label="批次单价"
  >
    <div class="pricing-heading">
      <h3>批次单价</h3>
      <el-button
        v-if="pricing && canUpdate && !draft"
        link
        type="primary"
        @click="edit"
        >编辑</el-button
      >
    </div>
    <InlineHint
      v-if="readError"
      tone="danger"
    >
      {{ readError }}
      <el-button
        link
        type="primary"
        @click="load(submission.conflict.value)"
        >重试</el-button
      >
    </InlineHint>
    <el-descriptions
      v-if="pricing"
      :column="2"
      border
      size="small"
    >
      <el-descriptions-item
        label="取价采购行"
        :span="2"
      >
        <template v-if="pricing.purchasePrice">
          <span v-if="hidePurchaseLink">{{ batchPurchaseLineLabel(pricing.purchasePrice) }}</span>
          <RouterLink
            v-else-if="canViewPurchase"
            :to="batchPurchaseLineLocation(pricing.purchasePrice)"
            class="pricing-link"
            >{{ batchPurchaseLineLabel(pricing.purchasePrice) }}</RouterLink
          >
          <span v-else>{{ batchPurchaseLineLabel(pricing.purchasePrice) }}</span>
        </template>
        <span v-else>{{ pricing.purchaseOrderLineId ? '取价信息待核对' : '未关联' }}</span>
      </el-descriptions-item>
      <el-descriptions-item label="采购推算价">
        {{ purchaseStockPriceLabel(pricing.purchasePrice) }}
      </el-descriptions-item>
      <el-descriptions-item label="手动单价">
        {{ batchUnitPriceLabel(pricing.manualUnitPrice, unit) }}
      </el-descriptions-item>
      <el-descriptions-item
        label="默认采用"
        :span="2"
      >
        <span v-if="pricing.priceSource">
          {{ batchPriceSourceLabels[pricing.priceSource] }} ·
          {{
            pricing.priceSource === 'purchase'
              ? purchaseStockPriceLabel(pricing.purchasePrice)
              : batchUnitPriceLabel(pricing.selectedUnitPrice, unit, '待定')
          }}
        </span>
        <span v-else>未选择</span>
      </el-descriptions-item>
    </el-descriptions>
    <PurchaseLineInventorySummary
      v-if="reconciliation"
      :result="reconciliation"
    />

    <InlineHint
      v-if="linkChanged && !readOnly"
      tone="warning"
    >
      保存后将{{ draft?.purchaseOrderLineId ? '更换取价采购行' : '解除取价关联' }}。
    </InlineHint>
    <template v-if="draft && pricing && !readOnly">
      <SubmissionNotice
        :message="submission.failure.value"
        :busy="busy"
        :conflict="submission.conflict.value"
        :unconfirmed="submission.unconfirmed.value"
        :retryable="submission.retryable.value"
        can-refresh
        allow-discard
        @refresh="load(true)"
        @retry="retry"
        @discard="discard"
      />
      <InlineHint
        v-if="latest"
        tone="warning"
      >
        当前版本的取价采购行
        {{ latest.purchasePrice ? batchPurchaseLineLabel(latest.purchasePrice) : '未关联' }}，
        手动单价 {{ batchUnitPriceLabel(latest.manualUnitPrice, unit) }}， 默认采用
        {{ latest.priceSource ? batchPriceSourceLabels[latest.priceSource] : '未选择' }}。
        <el-button
          link
          type="primary"
          @click="adoptLatest"
          >已核对，继续编辑</el-button
        >
      </InlineHint>
      <el-form
        label-position="top"
        :disabled="locked"
        @submit.prevent="save"
      >
        <el-form-item
          label="取价采购行"
          :error="
            showErrors && draft.priceSource === 'purchase' && !draft.purchaseOrderLineId
              ? '采用采购推算价前，请选择采购行。'
              : undefined
          "
        >
          <span v-if="pricing.physicalPurchaseOrderLineId">
            {{
              pricing.purchasePrice
                ? batchPurchaseLineLabel(pricing.purchasePrice)
                : '原采购入库的采购行'
            }}
          </span>
          <RemoteSearchSelect
            v-else
            :model-value="draft.purchaseOrderLineId"
            :options="purchaseOptions"
            :loading="options.loading.value"
            :error="options.failed.value"
            :has-more="options.hasMore.value"
            :missing-selection-label="
              draft.purchasePrice ? batchPurchaseLineLabel(draft.purchasePrice) : undefined
            "
            placeholder="搜索同一物料版本的采购单或供应商"
            paginated
            @open="options.open"
            @search="options.search"
            @refresh="options.refresh"
            @load-more="options.loadMore"
            @update:model-value="selectPurchaseLine"
          />
          <div
            v-if="draft.purchasePrice && draft.purchaseOrderLineId !== pricing.purchaseOrderLineId"
            class="pricing-secondary"
          >
            采购推算价 {{ purchaseStockPriceLabel(draft.purchasePrice) }}
          </div>
        </el-form-item>
        <el-form-item
          label="手动单价"
          :error="showErrors ? manualError : undefined"
        >
          <PurchaseNumberInput
            v-model="draft.manualUnitPrice"
            label="手动单价"
            :unit="`元/${unit}`"
            :max-length="100"
            step="0.01"
          />
        </el-form-item>
        <el-form-item label="默认采用">
          <el-radio-group v-model="draft.priceSource">
            <el-radio value="">未选择</el-radio>
            <el-radio
              v-for="source in batchPriceSources"
              :key="source"
              :value="source"
              >{{ batchPriceSourceLabels[source] }}</el-radio
            >
          </el-radio-group>
        </el-form-item>
        <el-button
          :disabled="busy"
          @click="discard"
          >取消编辑</el-button
        >
        <el-button
          type="primary"
          native-type="submit"
          :loading="busy"
          :disabled="locked || !dirty"
          >保存</el-button
        >
      </el-form>
    </template>
  </section>
</template>

<script setup lang="ts">
import {
  batchPriceSources,
  batchPricingPermissions,
  type BatchPriceSource,
} from '@mes/contracts/inventory';
import { purchaseOrderPermissions } from '@mes/contracts/procurement';
import { normalizeManualBatchUnitPrice } from '@mes/utils/procurement-amount';
import { ElMessage } from 'element-plus';
import { computed, onActivated, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import type {
  BatchPricingUpdateResultDto,
  InventoryBatchPricingDto,
  PurchaseLineInventoryReconciliationDto,
  PurchaseStockPriceDto,
} from '../../api/generated/api.schemas';
import {
  getInventoryBatchPricing,
  getPurchaseLineInventoryReconciliation,
  listInventoryBatchPurchaseLineOptions,
  updateInventoryBatchPricing,
} from '../../api/generated/inventory-pricing';
import InlineHint from '../../components/InlineHint.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import PurchaseNumberInput from '../procurement/PurchaseNumberInput.vue';
import PurchaseLineInventorySummary from './PurchaseLineInventorySummary.vue';
import {
  batchPriceSourceLabels,
  batchPurchaseLineLabel,
  batchPurchaseLineLocation,
  batchUnitPriceLabel,
  purchaseStockPriceLabel,
} from './batch-pricing-presentation';
import { inventoryReadError } from './use-inventory-list';

interface PricingDraft {
  purchaseOrderLineId: string | null;
  purchasePrice: PurchaseStockPriceDto | null;
  manualUnitPrice: string;
  priceSource: BatchPriceSource | '';
}

const props = defineProps<{
  batchId: string;
  unit: string;
  enabled: boolean;
  startInEdit?: boolean;
  attachPurchaseLine?: PurchaseStockPriceDto;
  hidePurchaseLink?: boolean;
  showReconciliation?: boolean;
  readOnly?: boolean;
}>();
const emit = defineEmits<{ saved: [] }>();
const auth = useAuthStore();
const route = useRoute();
const generation = auth.sessionGeneration;
const canViewPurchase = computed(() => auth.hasPermission(purchaseOrderPermissions.view));
const canUpdate = computed(
  () => !props.readOnly && auth.hasPermission(batchPricingPermissions.update),
);
const canView = computed(() => auth.hasPermission(batchPricingPermissions.view));
const pricing = shallowRef<InventoryBatchPricingDto>();
const latest = shallowRef<InventoryBatchPricingDto>();
const reconciliation = shallowRef<PurchaseLineInventoryReconciliationDto>();
const draft = ref<PricingDraft>();
const showErrors = ref(false);
const loading = ref(false);
const readError = ref('');
const read = useLatestReadRequest(() => (loading.value = false));
let pendingRead = true;
let disposed = false;
let startEditing = props.startInEdit;
const scope = {
  isCurrent: () => !disposed && auth.sessionGeneration === generation && canView.value,
  isActive: () => props.enabled && read.isActive(),
};
const submission = useIdempotentSubmission<BatchPricingUpdateResultDto>(
  scope,
  (result) => result.id === props.batchId && Number.isInteger(result.version),
  'transport',
);
const busy = submission.submitting;
const locked = computed(
  () =>
    busy.value ||
    submission.unconfirmed.value ||
    submission.conflict.value ||
    loading.value ||
    !canUpdate.value,
);
const dirty = computed(() => {
  const entry = pricing.value;
  const input = draft.value;
  return Boolean(
    entry &&
    input &&
    (entry.purchaseOrderLineId !== input.purchaseOrderLineId ||
      (entry.manualUnitPrice ?? '') !== input.manualUnitPrice.trim() ||
      (entry.priceSource ?? '') !== input.priceSource),
  );
});
const linkChanged = computed(() =>
  Boolean(
    draft.value &&
    pricing.value?.purchaseOrderLineId &&
    pricing.value.purchaseOrderLineId !== draft.value.purchaseOrderLineId,
  ),
);
const manualError = computed(() => {
  if (!draft.value) return '';
  try {
    const price = normalizeManualBatchUnitPrice(draft.value.manualUnitPrice);
    return price === null && draft.value.priceSource === 'manual' ? '请填写手动单价。' : '';
  } catch (cause) {
    return cause instanceof Error ? cause.message : '请填写有效的手动单价。';
  }
});
const closeStatus = () =>
  busy.value ? 'saving' : dirty.value || submission.unconfirmed.value ? 'dirty' : 'clean';
if (typeof route.name === 'string') {
  onScopeDispose(useTabsStore().registerCloseGuard(route.name, closeStatus));
}
function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}
watch(closeStatus, (status) => {
  if (status === 'clean') window.removeEventListener('beforeunload', warnBeforeUnload);
  else window.addEventListener('beforeunload', warnBeforeUnload);
});

const options = usePagedSearchOptions<PurchaseStockPriceDto & { id: string }>({
  active: () =>
    Boolean(pricing.value && draft.value && !locked.value && scope.isActive() && scope.isCurrent()),
  async fetchPage(query, signal) {
    const { data } = await listInventoryBatchPurchaseLineOptions(
      { ...query, materialVariantId: pricing.value!.materialVariantId },
      { signal, skipErrorHandling: true },
    );
    return {
      total: data.total,
      items: data.items.map((item) => ({ ...item, id: item.purchaseOrderLineId })),
    };
  },
});
const purchaseOptions = computed(() =>
  options.items.value.map((item) => ({
    value: item.purchaseOrderLineId,
    label: batchPurchaseLineLabel(item),
  })),
);

async function load(reviewLatest = false): Promise<void> {
  if (!scope.isActive() || !scope.isCurrent() || busy.value) return;
  const current = read.begin(scope.isCurrent);
  pendingRead = true;
  loading.value = true;
  readError.value = '';
  try {
    const { data } = await getInventoryBatchPricing(props.batchId, {
      signal: current.signal,
      skipErrorHandling: true,
    });
    if (!current.isCurrent()) return;
    if (reviewLatest) {
      latest.value = data;
    } else {
      pricing.value = data;
      if (startEditing) {
        startEditing = false;
        edit();
      }
      reconciliation.value = undefined;
      if (props.showReconciliation && data.purchaseOrderLineId) {
        const { data: summary } = await getPurchaseLineInventoryReconciliation(
          data.purchaseOrderLineId,
          { page: 1, pageSize: 1 },
          { signal: current.signal, skipErrorHandling: true },
        );
        if (current.isCurrent()) reconciliation.value = summary;
      }
    }
  } catch (cause) {
    if (current.isCurrent())
      readError.value = inventoryReadError(cause, '批次单价读取失败，请重试。');
  } finally {
    if (current.isCurrent()) {
      loading.value = false;
      pendingRead = false;
    }
  }
}

function edit(): void {
  const entry = pricing.value;
  if (!entry || draft.value || !canUpdate.value) return;
  const attach = entry.physicalPurchaseOrderLineId ? undefined : props.attachPurchaseLine;
  draft.value = {
    purchaseOrderLineId: attach?.purchaseOrderLineId ?? entry.purchaseOrderLineId,
    purchasePrice: attach ?? entry.purchasePrice,
    manualUnitPrice: entry.manualUnitPrice ?? '',
    priceSource: entry.priceSource ?? '',
  };
}

function selectPurchaseLine(id: string | null): void {
  const input = draft.value;
  if (!input || locked.value || id === input.purchaseOrderLineId) return;
  const quote = options.items.value.find((item) => item.purchaseOrderLineId === id) ?? null;
  input.purchasePrice = quote;
  input.purchaseOrderLineId = quote?.purchaseOrderLineId ?? null;
}

function adoptLatest(): void {
  const next = latest.value;
  const previous = pricing.value;
  const input = draft.value;
  if (!next || busy.value) return;
  if (previous && input) {
    if (
      next.physicalPurchaseOrderLineId ||
      input.purchaseOrderLineId === previous.purchaseOrderLineId
    ) {
      input.purchaseOrderLineId = next.purchaseOrderLineId;
      input.purchasePrice = next.purchasePrice;
    }
    if (input.manualUnitPrice.trim() === (previous.manualUnitPrice ?? '')) {
      input.manualUnitPrice = next.manualUnitPrice ?? '';
    }
    if (input.priceSource === (previous.priceSource ?? '')) {
      input.priceSource = next.priceSource ?? '';
    }
  }
  pricing.value = next;
  if (next.purchaseOrderLineId !== previous?.purchaseOrderLineId) reconciliation.value = undefined;
  latest.value = undefined;
  submission.reset();
}

async function discard(): Promise<boolean> {
  if (!draft.value && !submission.unconfirmed.value) return true;
  if (!(await submission.confirmDiscard(dirty.value))) return false;
  draft.value = undefined;
  showErrors.value = false;
  if (latest.value) adoptLatest();
  submission.reset();
  return true;
}

async function save(): Promise<void> {
  const entry = pricing.value;
  const input = draft.value;
  if (!entry || !input || locked.value || !dirty.value) return;
  showErrors.value = true;
  if (manualError.value || (input.priceSource === 'purchase' && !input.purchaseOrderLineId)) return;
  const body = {
    version: entry.version,
    purchaseOrderLineId: input.purchaseOrderLineId,
    manualUnitPrice: normalizeManualBatchUnitPrice(input.manualUnitPrice),
    priceSource: input.priceSource || null,
  };
  const result = await submission.submit((request) =>
    updateInventoryBatchPricing(entry.batchId, body, request),
  );
  if (result) saved();
}

async function retry(): Promise<void> {
  if (canUpdate.value && (await submission.retry())) saved();
}

function saved(): void {
  draft.value = undefined;
  latest.value = undefined;
  showErrors.value = false;
  pendingRead = true;
  if (scope.isActive()) ElMessage.success('批次单价已保存。');
  void load();
  emit('saved');
}

function loadIfPending(): void {
  if (pendingRead && !loading.value) void load(submission.conflict.value);
}
watch(
  () => props.enabled,
  (enabled) => {
    if (enabled) loadIfPending();
    else {
      if (!draft.value) pendingRead = true;
      read.invalidate();
    }
  },
  { immediate: true },
);
onActivated(loadIfPending);
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
defineExpose({ discard });
</script>

<style scoped>
.batch-pricing > * + * {
  margin-top: 12px;
}
.pricing-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.pricing-heading h3 {
  margin: 0;
}
.pricing-link {
  color: var(--el-color-primary);
}
.pricing-secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
