<template>
  <RouteDialog
    :model-value="visible"
    :title="editing ? '配置 BOM' : '查看备料参考'"
    width="min(1000px, calc(100% - 32px))"
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
    :before-close="close"
  >
    <div class="bom-identity">
      <strong>{{ order.workOrderNo }}</strong>
      <span v-if="order.productCode">{{ order.productCode }}</span>
      <span>{{ order.productName }}</span>
      <span
        >计划
        {{ formatQuantity(snapshot?.plannedQuantity ?? order.plannedQuantity, order.unit) }}</span
      >
    </div>
    <el-alert
      v-if="readError"
      :title="readError"
      type="error"
      :closable="false"
      show-icon
      class="bom-message"
    />
    <SubmissionNotice
      :message="saveError"
      :unconfirmed="unconfirmed"
      :retryable="editing && retryable"
      :busy="loading || submitting"
      class="bom-message"
      @retry="retry"
    />
    <InlineHint
      v-if="snapshot && rows.length && hint"
      :tone="snapshot.saved ? 'info' : 'warning'"
      class="bom-message"
    >
      {{ hint }}
    </InlineHint>

    <el-table
      v-loading="loading"
      :data="rows"
      :empty-text="emptyText"
      row-key="materialId"
      max-height="56vh"
      class="bom-table"
    >
      <el-table-column
        label="基础物料"
        min-width="200"
      >
        <template #default="{ row }">
          <div class="material-identity">
            <strong>{{ row.materialName }}</strong>
            <span>{{ row.materialCode }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column
        prop="unit"
        label="单位"
        width="86"
      />
      <el-table-column
        label="单耗"
        width="110"
        align="right"
      >
        <template #default="{ row }">{{ numberText(row.quantityPerUnit) }}</template>
      </el-table-column>
      <el-table-column
        label="默认版本"
        :min-width="editing ? 250 : 160"
      >
        <template #default="{ row }">
          <template v-if="editing">
            <span
              v-if="!row.materialVariantId && !row.selectable"
              class="unavailable"
              >基础物料当前不可选，请核对成品物料清单。</span
            >
            <el-form-item
              v-else
              class="bom-field"
              :error="row.error"
            >
              <RemoteSearchSelect
                :model-value="row.choice?.id ?? null"
                :aria-label="`${row.materialCode} 默认版本`"
                :options="variantOptions(row.materialId)"
                :missing-selection-label="row.choice?.label"
                :loading="optionMaterialId === row.materialId && variants.loading.value"
                :error="optionMaterialId === row.materialId && variants.failed.value"
                :has-more="optionMaterialId === row.materialId && variants.hasMore.value"
                :disabled="!editable"
                placeholder="请选择默认版本"
                empty-text="暂无可用版本"
                paginated
                @update:model-value="changeVariant(row, $event)"
                @open="openOptions(row.materialId)"
                @search="searchOptions(row.materialId, $event)"
                @refresh="variants.refresh"
                @load-more="variants.loadMore"
              />
            </el-form-item>
          </template>
          <span v-else-if="row.variantCode">
            {{ row.variantCode }}
            <span
              v-if="!row.selectable"
              class="unavailable"
              >（当前不可选）</span
            >
          </span>
          <span
            v-else
            class="unavailable"
            >未选版本</span
          >
        </template>
      </el-table-column>
      <el-table-column
        label="参考用量"
        min-width="136"
        align="right"
      >
        <template #default="{ row }">{{ numberText(row.referenceQuantity) }}</template>
      </el-table-column>
      <el-table-column
        v-if="!editing"
        label="可用库存"
        min-width="150"
        align="right"
      >
        <template #default="{ row }">
          <span v-if="row.availableQuantity !== null">{{ numberText(row.availableQuantity) }}</span>
          <span
            v-else
            class="unavailable"
            >{{ row.materialVariantId ? '未获库存查看权限' : '—' }}</span
          >
        </template>
      </el-table-column>
    </el-table>

    <section
      v-if="!editing && (retainedFailed || retained?.total)"
      class="retained-section"
      aria-label="留给本工单的备料"
    >
      <h3>留给本工单的备料</h3>
      <el-alert
        v-if="retainedFailed"
        title="保留备料未加载，请刷新备料参考。"
        class="bom-message"
        type="error"
        :closable="false"
        show-icon
      />
      <el-table
        v-if="retained?.total"
        v-loading="retainedLoading"
        :data="retained.items"
        row-key="id"
        max-height="220"
      >
        <el-table-column
          prop="taskNo"
          label="原任务"
          min-width="150"
        />
        <el-table-column
          prop="variantCode"
          label="精确版本"
          min-width="160"
        />
        <el-table-column
          label="保留数量"
          min-width="120"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.retainedQuantity, row.unit)
          }}</template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        v-if="retained && retained.total > retainedPageSize"
        :current-page="retainedPage"
        :page-size="retainedPageSize"
        :total="retained.total"
        :disabled="retainedLoading"
        :show-page-size="false"
        compact
        @page-change="changeRetainedPage"
      />
    </section>

    <template #footer>
      <el-button
        :disabled="submitting"
        @click="close"
        >{{ editing ? '取消' : '关闭' }}</el-button
      >
      <el-button
        v-if="!editing || readError || needsReload"
        :loading="loading"
        :disabled="submitting"
        @click="refreshDialog"
        >{{ editing ? '重新加载 BOM' : '刷新备料参考' }}</el-button
      >
      <el-button
        v-if="editing"
        type="primary"
        :loading="submitting"
        :disabled="!editable || !rows.length || !dirty"
        @click="saveBom"
        >保存选版</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, watch } from 'vue';
import type {
  RetainedWorkOrderMaterialPageDto,
  UpdateWorkOrderBomDto,
  WorkOrderBomDto,
  WorkOrderBomLineDto,
  WorkOrderBomUpdateResultDto,
  WorkOrderBomVariantOptionDto,
  WorkOrderItemDto,
} from '../../../api/generated/api.schemas';
import {
  getWorkOrderBom,
  listWorkOrderBomVariantOptions,
  listWorkOrderRetainedMaterialDemands,
  updateWorkOrderBom,
} from '../../../api/generated/work-orders';
import { ApiRequestError, getRequestError } from '../../../api/http';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useBomDialog } from '../../../composables/use-bom-dialog';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { lastTaskChange } from '../tasks/task-changes';
import { formatQuantity } from './work-order-presentation';
import { canShowRequestError } from './work-order-requests';

type BomOrder = Pick<
  WorkOrderItemDto,
  'id' | 'workOrderNo' | 'plannedQuantity' | 'productId' | 'productName' | 'productCode' | 'unit'
>;
interface VariantChoice {
  id: string;
  label: string;
}
interface BomRow extends WorkOrderBomLineDto {
  choice: VariantChoice | null;
  error?: string;
}

const props = defineProps<{
  order: BomOrder;
  mode: 'configure' | 'reference';
  visible: boolean;
  current: () => boolean;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();

const snapshot = shallowRef<WorkOrderBomDto>();
const rows = ref<BomRow[]>([]);
const editing = computed(() => props.mode === 'configure');
const dirty = computed(
  () =>
    editing.value && rows.value.some((row) => (row.choice?.id ?? null) !== row.materialVariantId),
);
const active = () => props.visible && props.current();
const numberFormatter = new Intl.NumberFormat('zh-CN');
const retained = shallowRef<RetainedWorkOrderMaterialPageDto>();
const retainedPage = ref(1);
const retainedPageSize = 10;
const retainedLoading = ref(false);
const retainedFailed = ref(false);
const retainedStale = ref(true);
const retainedReads = useLatestReadRequest(() => (retainedLoading.value = false));
const {
  loading,
  loaded,
  readError,
  saveError,
  needsReload,
  unconfirmed,
  retryable,
  submitting,
  editable,
  reload,
  close,
  save,
  retry,
} = useBomDialog<WorkOrderBomDto, WorkOrderBomUpdateResultDto>({
  label: '工单物料清单',
  routeName: 'production-orders',
  visible: () => props.visible,
  current: props.current,
  dirty: () => dirty.value,
  async read(signal) {
    const { data } = await getWorkOrderBom(props.order.id, { signal, skipErrorHandling: true });
    if (!matchesOrder(data) || !Array.isArray(data.lines) || typeof data.saved !== 'boolean') {
      throw new ApiRequestError('工单物料清单响应不完整。');
    }
    return data;
  },
  apply(data) {
    snapshot.value = data;
    rows.value = data.lines.map((line) => ({
      ...line,
      choice:
        line.materialVariantId && line.variantCode
          ? {
              id: line.materialVariantId,
              label: line.selectable ? line.variantCode : `${line.variantCode}（当前不可选）`,
            }
          : null,
    }));
  },
  close: () => emit('close'),
  resultMatches: matchesOrder,
  saved: () => emit('saved'),
});

const emptyText = computed(() => {
  if (readError.value && !loaded.value) return '工单物料清单未加载';
  if (!loaded.value) return '正在加载';
  return snapshot.value?.productBomVersion === null && !snapshot.value.saved
    ? '工单未关联成品'
    : '成品尚未配置物料清单';
});
const hint = computed(() => {
  if (snapshot.value?.saved) {
    return editing.value
      ? '改选版本时沿用工单已保存的基础物料和单耗。'
      : '参考用量按工单计划量乘以已保存的单耗计算。多张工单可看到同一批可用库存。';
  }
  return editing.value
    ? '首次保存时采用当前成品物料清单，请为每种基础物料选定一个默认版本。'
    : '工单尚未保存选版。参考用量按当前成品物料清单计算，库存将在选版后显示。';
});

const optionMaterialId = ref<string>();
const variants = usePagedSearchOptions<WorkOrderBomVariantOptionDto & { id: string }>({
  active: () => active() && editing.value,
  async fetchPage(query, signal) {
    const materialId = optionMaterialId.value;
    if (!materialId) return { items: [], total: 0 };
    const { data } = await listWorkOrderBomVariantOptions(
      props.order.id,
      { ...query, materialId },
      { signal, skipErrorHandling: true },
    );
    return {
      items: data.items.map((option) => ({ ...option, id: option.materialVariantId })),
      total: data.total,
    };
  },
  onError(cause) {
    const error = getRequestError(cause);
    if (active() && canShowRequestError(error)) {
      ElMessage.error({ message: error.message, grouping: true });
    }
  },
});

function matchesOrder(result: WorkOrderBomUpdateResultDto): boolean {
  return result?.workOrderId === props.order.id && Number.isInteger(result.version);
}

function numberText(quantity: string | number): string {
  return numberFormatter.format(typeof quantity === 'string' ? BigInt(quantity) : quantity);
}

function variantOptions(materialId: string) {
  return variants.items.value
    .filter((option) => option.materialId === materialId)
    .map((option) => ({
      value: option.id,
      label: option.variantCode,
      disabled: !option.selectable,
    }));
}

function openOptions(materialId: string): void {
  optionMaterialId.value = materialId;
  void variants.open();
}

function searchOptions(materialId: string, query: string): void {
  if (optionMaterialId.value !== materialId) openOptions(materialId);
  void variants.search(query);
}

function changeVariant(row: BomRow, id: string | null): void {
  if (id === null) row.choice = null;
  else {
    const option = variants.items.value.find(
      (item) => item.id === id && item.materialId === row.materialId,
    );
    if (option) row.choice = { id: option.id, label: option.variantCode };
  }
  row.error = undefined;
}

async function saveBom(): Promise<void> {
  const bom = snapshot.value;
  if (!editing.value || !bom || !editable.value || !dirty.value) return;
  const lines: UpdateWorkOrderBomDto['lines'] = [];
  for (const row of rows.value) {
    row.error = row.choice ? undefined : '请选择默认版本。';
    if (row.choice) lines.push({ materialId: row.materialId, materialVariantId: row.choice.id });
  }
  if (lines.length !== rows.value.length) return;
  const payload: UpdateWorkOrderBomDto = {
    version: bom.version,
    productBomVersion: bom.saved ? undefined : bom.productBomVersion,
    lines,
  };
  await save((options) => updateWorkOrderBom(props.order.id, payload, options));
}

async function loadRetained(): Promise<void> {
  if (editing.value || !active() || !retainedReads.isActive()) return;
  const read = retainedReads.begin(active);
  retainedLoading.value = true;
  retainedFailed.value = false;
  retainedStale.value = true;
  try {
    const { data } = await listWorkOrderRetainedMaterialDemands(
      props.order.id,
      { page: retainedPage.value, pageSize: retainedPageSize },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0)
      throw new ApiRequestError('保留备料未加载完整。');
    retained.value = data;
    retainedStale.value = false;
  } catch {
    if (read.isCurrent()) retainedFailed.value = true;
  } finally {
    if (read.isCurrent()) retainedLoading.value = false;
  }
}

function changeRetainedPage(page: number): void {
  retainedPage.value = page;
  void loadRetained();
}

function refreshDialog(): void {
  void reload();
  if (!editing.value) void loadRetained();
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) retainedReads.invalidate();
    else if (retainedStale.value && !retainedFailed.value) void loadRetained();
  },
  { immediate: true },
);
watch(lastTaskChange, (change) => {
  if (!change || change.previousWorkOrderId !== props.order.id || editing.value) return;
  retainedStale.value = true;
  retainedFailed.value = false;
  if (active()) void loadRetained();
});
</script>

<style scoped>
.bom-identity {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.bom-identity,
.bom-message {
  margin-bottom: 12px;
}
.bom-identity span,
.material-identity span,
.unavailable {
  color: var(--el-text-color-secondary);
}
.material-identity {
  display: flex;
  flex-direction: column;
}
.bom-table {
  font-variant-numeric: tabular-nums;
}
.bom-field {
  margin: 0;
}
.bom-field :deep(.el-form-item__error) {
  position: static;
}
.retained-section {
  margin-top: 16px;
}
.retained-section h3 {
  margin: 0 0 8px;
  font-size: 15px;
}
</style>
