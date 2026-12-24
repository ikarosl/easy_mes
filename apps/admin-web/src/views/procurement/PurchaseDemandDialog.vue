<template>
  <RouteDialog
    v-if="active && visible"
    :model-value="true"
    title="按需求采购"
    width="min(1300px, calc(100% - 32px))"
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
    :before-close="close"
  >
    <el-form
      class="filters"
      inline
      @submit.prevent="search"
    >
      <el-form-item
        label="生产任务"
        required
        class="task-filter"
      >
        <el-radio-group
          v-model="taskSearchField"
          class="task-search-fields"
          size="small"
          aria-label="生产任务搜索范围"
          :disabled="locked"
          @change="tasks.search('')"
        >
          <el-radio value="taskNo">任务号</el-radio>
          <el-radio value="productModel">产品型号</el-radio>
        </el-radio-group>
        <RemoteSearchSelect
          :key="taskSearchField"
          class="task-options"
          :model-value="task?.taskId ?? null"
          :options="taskOptions"
          :missing-selection-label="task && taskLabel(task)"
          :loading="tasks.loading.value"
          :error="tasks.failed.value"
          :has-more="tasks.hasMore.value"
          :disabled="locked"
          aria-label="生产任务"
          :placeholder="taskSearchField === 'taskNo' ? '搜索生产任务号' : '搜索产品型号'"
          empty-text="没有符合条件的生产任务"
          paginated
          @open="tasks.open"
          @search="tasks.search"
          @refresh="tasks.refresh"
          @load-more="tasks.loadMore"
          @update:model-value="chooseTask"
        />
      </el-form-item>
      <el-form-item label="物料">
        <el-input
          v-model="keyword"
          clearable
          v-bind="textLimit(procurementMaxLength.keyword)"
          placeholder="物料编码或名称"
          :disabled="!task || locked"
          style="width: 210px"
          @clear="search"
        />
      </el-form-item>
      <el-form-item
        ><el-button
          native-type="submit"
          :loading="loading"
          :disabled="!task || locked"
          >查询</el-button
        ></el-form-item
      >
    </el-form>
    <InlineHint v-if="!task"
      >请选择有未完成需求的生产任务。每次只能为一个任务采购，按供应商分别生成草稿。</InlineHint
    >
    <template v-else>
      <InlineHint class="demand-hint">
        建议采购量 = 任务未完成需求 − 可用库存 − 本任务采购中，最低为
        0。可用库存含其他任务已分配未领的数量，请核对后调整本次采购量。
      </InlineHint>
      <el-alert
        v-if="readError"
        type="error"
        :title="readError"
        :closable="false"
      />
      <PurchaseDemandTable
        :items="items"
        :selected-ids="selectedIds"
        :loading="loading"
        :disabled="locked"
        :error="!!readError"
        @toggle="toggle"
      />
      <el-pagination
        layout="total, prev, pager, next"
        :total="total"
        :page-size="10"
        :current-page="page"
        :disabled="locked || loading"
        @current-change="load"
      />
      <div class="detail-section-heading">
        <div class="detail-section-label">
          本次采购
          <small
            >{{ selectedIds.size }} 种物料 · {{ lines.length }} / {{ maxLines }} 行 ·
            {{ supplierCount }} 家供应商</small
          >
          <small>无税单价选填，税率默认 {{ PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT }}%。</small>
        </div>
        <el-button
          link
          type="primary"
          :disabled="locked || !lines.length"
          :loading="checking"
          @click="refreshSelected"
          >刷新已选需求</el-button
        >
      </div>
      <el-alert
        v-if="failure || fieldError"
        :title="
          fieldError ||
          (conflict
            ? '需求或供货情况已变化，本次未生成草稿。请点「刷新已选需求」，核对数量后再提交。'
            : failure)
        "
        type="warning"
        :closable="false"
      >
        <el-button
          v-if="retryable"
          link
          type="primary"
          :disabled="submitting"
          @click="retry"
          >重试原请求</el-button
        >
        <el-button
          v-if="unconfirmed"
          link
          type="primary"
          :disabled="submitting"
          @click="review"
          >返回列表核对</el-button
        >
      </el-alert>
      <el-table
        :data="lines"
        row-key="key"
        max-height="30vh"
        size="small"
        border
        empty-text="请在上方勾选物料。勾选后可调整本次采购量，也可分给多家供应商。"
      >
        <el-table-column
          label="物料"
          min-width="174"
        >
          <template #default="{ row }">
            <div>{{ row.item.materialCode }} · {{ row.item.materialName }}</div>
            <el-text
              v-if="row.warning"
              type="danger"
              >{{ row.warning }}</el-text
            >
          </template>
        </el-table-column>
        <el-table-column
          label="供应商"
          min-width="176"
          ><template #default="{ row }"
            ><PurchaseCandidateSelect
              v-model="row.supplier"
              kind="supplier"
              :active="active && visible"
              :disabled="locked" /></template
        ></el-table-column>
        <el-table-column
          label="本次采购量"
          min-width="138"
          ><template #default="{ row }"
            ><PurchaseNumberInput
              v-model="row.quantity"
              :label="row.item.materialCode + ' 采购量'"
              :unit="row.item.unit"
              :decimal-places="0"
              :min="1"
              :max="99999999"
              :max-length="8"
              :disabled="locked" /></template
        ></el-table-column>
        <el-table-column
          v-for="{ field, label, width, input } in purchaseQuoteFields"
          :key="field"
          :label="label"
          :width="width"
        >
          <template #default="{ row }">
            <PurchaseNumberInput
              v-model="row.quote[field]"
              :label="row.item.materialCode + ' ' + label"
              :max-length="100"
              :disabled="locked"
              v-bind="input"
            />
          </template>
        </el-table-column>
        <el-table-column
          label="计划含税总额"
          min-width="140"
          align="right"
        >
          <template #default="{ row }">
            <PurchaseOrderAmountPreview
              :quantity="row.quantity"
              :quote="row.quote"
            />
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="130"
          ><template #default="{ row, $index }"
            ><el-button
              link
              type="primary"
              :disabled="locked || !!row.warning || lines.length >= maxLines"
              @click="add(row.item)"
              >再选供应商</el-button
            ><el-button
              link
              type="danger"
              :disabled="locked"
              @click="remove($index)"
              >移除</el-button
            ></template
          ></el-table-column
        >
      </el-table>
    </template>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="close()"
        >关闭</el-button
      >
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="locked || conflict || !lines.length"
        @click="save"
        >按供应商生成草稿</el-button
      >
    </template>
  </RouteDialog>
</template>
<script setup lang="ts">
import { procurementMaxLength } from '@mes/contracts/procurement';
import { textLimit } from '../../text-limit';
import {
  calculatePurchaseLineAmount,
  PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
} from '@mes/utils/procurement-amount';
import { ElMessage } from 'element-plus';
import { computed, ref } from 'vue';
import type {
  PurchaseDemandDto,
  PurchaseDemandTaskDto,
  DemandPurchaseDto,
  DemandPurchaseResultDto,
} from '../../api/generated/api.schemas';
import {
  listPurchaseDemandTasks,
  listPurchaseDemands,
  createDemandPurchaseOrders,
} from '../../api/generated/purchase-orders';
import { getRequestError } from '../../api/http';
import InlineHint from '../../components/InlineHint.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import {
  useIdempotentSubmission,
  type SubmissionScope,
} from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { RouteMessageBox } from '../../utils/route-message-box';
import PurchaseCandidateSelect from './PurchaseCandidateSelect.vue';
import PurchaseDemandTable from './PurchaseDemandTable.vue';
import PurchaseNumberInput from './PurchaseNumberInput.vue';
import PurchaseOrderAmountPreview from './PurchaseOrderAmountPreview.vue';
import {
  purchaseQuote,
  purchaseQuoteFields,
  type PurchaseOption,
  type PurchaseQuoteFields,
} from './purchase-order-form';

interface Selection {
  key: number;
  item: PurchaseDemandDto;
  supplier: PurchaseOption | null;
  quantity: string;
  quote: PurchaseQuoteFields;
  warning?: string;
}
const maxLines = 100;
const props = defineProps<{ active: boolean; scope: SubmissionScope }>();
const emit = defineEmits<{ saved: [ids: string[]]; review: [] }>();
const reviewing = ref(false);
const visible = ref(false),
  keyword = ref(''),
  page = ref(1),
  total = ref(0),
  loading = ref(false),
  checking = ref(false);
const items = ref<PurchaseDemandDto[]>([]),
  lines = ref<Selection[]>([]);
const task = ref<PurchaseDemandTaskDto>();
const taskSearchField = ref<'taskNo' | 'productModel'>('taskNo');
const tasks = usePagedSearchOptions({
  active: () => visible.value && props.active && props.scope.isCurrent(),
  async fetchPage({ keyword, ...page }, signal) {
    const { data } = await listPurchaseDemandTasks(
      { ...page, [taskSearchField.value]: keyword },
      { signal, skipErrorHandling: true },
    );
    return { total: data.total, items: data.items.map((item) => ({ ...item, id: item.taskId })) };
  },
});
const taskOptions = computed(() =>
  tasks.items.value.map((item) => ({ value: item.taskId, label: taskLabel(item) })),
);
const selectedIds = computed(() => new Set(lines.value.map((line) => line.item.materialId)));
const readError = ref(''),
  fieldError = ref('');
const reads = useLatestReadRequest(() => {
  loading.value = false;
});
const checks = useLatestReadRequest(() => {
  checking.value = false;
});
const command = useIdempotentSubmission<DemandPurchaseResultDto>(
  props.scope,
  (result) => Boolean(result.ids?.length),
  'transport',
);
const { submitting, unconfirmed, retryable, failure, conflict } = command;
const locked = computed(() => submitting.value || unconfirmed.value || checking.value);
const supplierCount = computed(
  () => new Set(lines.value.map((l) => l.supplier?.id).filter(Boolean)).size,
);
let nextKey = 0,
  filter = '';
function open() {
  if (visible.value) return;
  visible.value = true;
}
function taskLabel(item: PurchaseDemandTaskDto): string {
  return [item.taskNo, item.productModel || item.productCode, item.productName]
    .filter(Boolean)
    .join(' · ');
}
async function chooseTask(taskId: string | null) {
  if (locked.value || taskId === task.value?.taskId) return;
  const next = tasks.items.value.find((item) => item.taskId === taskId);
  if (taskId && !next) return;
  if (task.value && lines.value.length) {
    try {
      await RouteMessageBox.confirm(
        `将放弃本次为任务 ${task.value.taskNo} 填写的 ${lines.value.length} 行采购明细和报价。确定继续吗？`,
        next ? '更换生产任务' : '清除生产任务',
        { type: 'warning', confirmButtonText: '确认清除', cancelButtonText: '保留' },
      );
    } catch {
      return;
    }
  }
  if (!visible.value || !props.active || !props.scope.isCurrent()) return;
  resetTask();
  task.value = next;
  if (next) search();
}
function search() {
  if (!task.value || locked.value) return;
  filter = keyword.value.trim();
  void load(1);
}
async function load(next: number) {
  const taskId = task.value?.taskId;
  if (!taskId) return;
  const read = reads.begin(
    () => visible.value && props.scope.isCurrent() && task.value?.taskId === taskId,
  );
  loading.value = true;
  readError.value = '';
  try {
    const { data } = await listPurchaseDemands(
      { taskId, page: next, pageSize: 10, keyword: filter || undefined },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    items.value = data.items;
    page.value = data.page;
    total.value = data.total;
  } catch (error) {
    if (read.isCurrent()) {
      items.value = [];
      readError.value = getRequestError(error).message;
    }
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}
async function toggle(rows: PurchaseDemandDto[], checked: boolean) {
  if (locked.value || loading.value || !task.value) return;
  if (checked) {
    const additions = rows.filter(
      (item) => !item.blockedReason && !selectedIds.value.has(item.materialId),
    );
    if (lines.value.length + additions.length > maxLines) {
      ElMessage.warning(`本次最多采购 ${maxLines} 行，请减少勾选的物料或分批生成草稿。`);
      return;
    }
    for (const item of additions) add(item);
    return;
  }
  const ids = new Set(rows.map((item) => item.materialId));
  const removals = lines.value.filter((line) => ids.has(line.item.materialId));
  if (
    removals.length > ids.size ||
    removals.some(
      (line) =>
        line.supplier ||
        line.quantity !== suggestedQuantity(line.item) ||
        line.quote.taxExclusiveAmount ||
        line.quote.taxRatePercent !== PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
    )
  ) {
    try {
      await RouteMessageBox.confirm(
        `取消勾选将移除 ${removals.length} 行采购明细，已填的数量、供应商和报价无法恢复。`,
        '取消勾选',
        { type: 'warning', confirmButtonText: '移除', cancelButtonText: '保留' },
      );
    } catch {
      return;
    }
  }
  lines.value = lines.value.filter((line) => !ids.has(line.item.materialId));
  selectionChanged();
}
function remove(index: number) {
  lines.value.splice(index, 1);
  selectionChanged();
}
function selectionChanged() {
  fieldError.value = '';
  if (!lines.value.length) command.reset();
}
function suggestedQuantity(item: PurchaseDemandDto): string {
  const qty = BigInt(item.suggestedQuantity);
  return !qty ? '' : qty > 99999999n ? '99999999' : item.suggestedQuantity;
}
function add(item: PurchaseDemandDto) {
  const duplicate = selectedIds.value.has(item.materialId);
  lines.value.push({
    key: ++nextKey,
    item,
    supplier: null,
    quote: purchaseQuote(),
    quantity: duplicate ? '' : suggestedQuantity(item),
  });
  selectionChanged();
}
async function refreshSelected() {
  const taskId = task.value?.taskId;
  if (!taskId || locked.value || !lines.value.length) return;
  const read = checks.begin(
    () => visible.value && props.scope.isCurrent() && task.value?.taskId === taskId,
  );
  checking.value = true;
  fieldError.value = '';
  try {
    const { data } = await listPurchaseDemands(
      {
        taskId,
        pageSize: maxLines,
        materialIds: [...selectedIds.value].join(','),
      },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    for (const line of lines.value) {
      const current = data.items.find((item) => item.materialId === line.item.materialId);
      line.warning = current ? (current.blockedReason ?? undefined) : '已无需求，请移除';
      if (current) line.item = current;
    }
    command.reset();
    fieldError.value = '已刷新需求。请核对保留的供应商、本次采购量、无税单价和税率。';
    void load(page.value);
  } catch (error) {
    if (read.isCurrent()) fieldError.value = getRequestError(error).message;
  } finally {
    if (read.isCurrent()) checking.value = false;
  }
}
async function save() {
  if (!task.value || locked.value || conflict.value || !lines.value.length) return;
  fieldError.value = '';
  const body: DemandPurchaseDto = { taskId: task.value.taskId, lines: [] };
  for (const { item, quantity, supplier, warning, quote } of lines.value) {
    if (warning || !supplier || !/^[1-9]\d{0,7}$/.test(quantity)) {
      fieldError.value =
        item.materialCode + ' ' + (warning || '请选择供应商，采购量须为 1 至 99,999,999 的整数。');
      return;
    }
    if (
      body.lines.some((l) => l.supplierId === supplier.id && l.materialCode === item.materialCode)
    ) {
      fieldError.value = item.materialCode + ' 在同一供应商下只能填写一次。';
      return;
    }
    try {
      const { taxExclusiveAmount, taxRatePercent } = calculatePurchaseLineAmount({
        plannedQuantity: quantity,
        ...quote,
      });
      body.lines.push({
        materialCode: item.materialCode,
        fingerprint: item.fingerprint,
        supplierId: supplier.id,
        plannedQuantity: Number(quantity),
        taxExclusiveAmount,
        taxRatePercent,
      });
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause;
      fieldError.value = item.materialCode + ' · ' + supplier.label + ' ' + cause.message + '。';
      return;
    }
  }
  const result = await command.submit((options) => createDemandPurchaseOrders(body, options));
  if (result) saved(result);
}
async function retry() {
  const result = await command.retry();
  if (result) saved(result);
}
function saved(result: DemandPurchaseResultDto) {
  reset();
  emit('saved', result.ids);
}
function review() {
  visible.value = false;
  reviewing.value = true;
  emit('review');
}
function resume() {
  reviewing.value = false;
  visible.value = true;
}
function resetTask() {
  reads.invalidate();
  checks.invalidate();
  command.reset();
  task.value = undefined;
  keyword.value = '';
  readError.value = '';
  lines.value = [];
  items.value = [];
  page.value = 1;
  total.value = 0;
  fieldError.value = '';
}
function reset() {
  taskSearchField.value = 'taskNo';
  reviewing.value = false;
  visible.value = false;
  resetTask();
}
async function close(done?: () => void) {
  if (!(await command.confirmDiscard(lines.value.length > 0))) return;
  reset();
  done?.();
}
function closeStatus() {
  return submitting.value ? 'saving' : lines.value.length || unconfirmed.value ? 'dirty' : 'clean';
}
defineExpose({ open, visible, closeStatus, reviewing, resume });
</script>
<style scoped>
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}
.filters .el-form-item {
  margin: 0 0 12px;
}
.task-filter {
  flex: 1 1 480px;
  max-width: 700px;
  min-width: 0;
}
.task-filter :deep(.el-form-item__content) {
  column-gap: 12px;
  min-width: 0;
}
.task-search-fields {
  column-gap: 10px;
}
.task-search-fields .el-radio {
  margin-right: 0;
}
.task-options {
  flex: 1 1 210px;
  min-width: 0;
}
.demand-hint {
  margin-bottom: 12px;
}
.el-pagination {
  margin: 12px 0;
  justify-content: flex-end;
}
</style>
