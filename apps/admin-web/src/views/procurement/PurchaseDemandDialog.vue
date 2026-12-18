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
      inline
      @submit.prevent="search"
    >
      <el-form-item label="未完成需求">
        <el-input
          v-model="keyword"
          clearable
          maxlength="100"
          placeholder="物料编码、名称或任务号"
          style="width: 250px"
        />
      </el-form-item>
      <el-form-item
        ><el-button
          native-type="submit"
          :loading="loading"
          :disabled="locked"
          >查询</el-button
        ></el-form-item
      >
    </el-form>
    <p>
      按物料汇总所有来源任务的未完成需求，再扣除可用库存、采购单草稿的计划量和已下采购单的未入库量。<br />
      首次加入该物料时，系统按缺口自动填写「本次采购量」，最多填 99,999,999。没有缺口时留空。
    </p>
    <el-alert
      v-if="readError"
      type="error"
      :title="readError"
      :closable="false"
    />
    <el-table
      v-loading="loading"
      :data="items"
      row-key="materialCode"
      max-height="32vh"
      size="small"
      border
      empty-text="没有匹配的未完成需求"
    >
      <el-table-column
        label="物料"
        min-width="220"
      >
        <template #default="{ row }"
          ><strong>{{ row.materialCode }}</strong> · {{ row.materialName }}（{{
            row.unit
          }}）</template
        >
      </el-table-column>
      <el-table-column
        label="来源任务"
        min-width="230"
      >
        <template #default="{ row }">
          <div
            v-for="source in row.sources"
            :key="source.demandId"
            class="demand-source"
          >
            <span>{{ source.taskNo }} · 需求 #{{ source.demandId }}</span>
            <span v-if="row.sources.length > 1"
              >{{ source.outstandingQuantity }} {{ row.unit }}</span
            >
          </div>
        </template>
      </el-table-column>
      <el-table-column
        prop="outstandingQuantity"
        label="未完成需求"
        align="right"
        width="110"
      />
      <el-table-column
        v-for="column in quantities"
        :key="column.key"
        :label="column.label"
        align="right"
        min-width="95"
      >
        <template #default="{ row }">{{ row.blockedReason ? '—' : row[column.key] }}</template>
      </el-table-column>
      <el-table-column
        label="操作"
        min-width="100"
      >
        <template #default="{ row }">
          <span v-if="row.blockedReason">{{ row.blockedReason }}</span>
          <el-button
            v-else
            link
            type="primary"
            :disabled="locked || lines.length >= 100"
            @click="add(row)"
            >{{
              lines.some((line) => line.item.materialCode === row.materialCode)
                ? '再选供应商'
                : '加入采购'
            }}</el-button
          >
        </template>
      </el-table-column>
    </el-table>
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
        本次采购 <small>{{ lines.length }} / 100 行 · {{ supplierCount }} 家供应商</small>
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
      :title="failure || fieldError"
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
      empty-text="请从上方加入物料。同一物料可分给多家供应商。"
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
        width="70"
        ><template #default="{ $index }"
          ><el-button
            link
            type="danger"
            :disabled="locked"
            @click="lines.splice($index, 1)"
            >移除</el-button
          ></template
        ></el-table-column
      >
    </el-table>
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
import {
  calculatePurchaseLineAmount,
  PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
} from '@mes/utils/procurement-amount';
import { computed, ref } from 'vue';
import type {
  PurchaseDemandDto,
  DemandPurchaseDto,
  DemandPurchaseResultDto,
} from '../../api/generated/api.schemas';
import {
  listPurchaseDemands,
  createDemandPurchaseOrders,
} from '../../api/generated/purchase-orders';
import { getRequestError } from '../../api/http';
import RouteDialog from '../../components/RouteDialog.vue';
import {
  useIdempotentSubmission,
  type SubmissionScope,
} from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import PurchaseCandidateSelect from './PurchaseCandidateSelect.vue';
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
const quantities = [
  { key: 'availableQuantity', label: '可用库存' },
  { key: 'draftQuantity', label: '采购单草稿' },
  { key: 'pendingQuantity', label: '已下采购单' },
];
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
  keyword.value = '';
  search();
}
function search() {
  filter = keyword.value.trim();
  void load(1);
}
async function load(next: number) {
  const read = reads.begin(() => visible.value && props.scope.isCurrent());
  loading.value = true;
  readError.value = '';
  try {
    const { data } = await listPurchaseDemands(
      { page: next, pageSize: 10, keyword: filter || undefined },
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
function add(item: PurchaseDemandDto) {
  const duplicate = lines.value.some((l) => l.item.materialCode === item.materialCode);
  const qty = BigInt(item.suggestedQuantity);
  lines.value.push({
    key: ++nextKey,
    item,
    supplier: null,
    quote: purchaseQuote(),
    quantity: duplicate || !qty ? '' : qty > 99999999n ? '99999999' : item.suggestedQuantity,
  });
}
async function refreshSelected() {
  const read = checks.begin(() => visible.value && props.scope.isCurrent());
  checking.value = true;
  fieldError.value = '';
  try {
    const { data } = await listPurchaseDemands(
      {
        pageSize: 100,
        materialIds: [...new Set(lines.value.map((l) => l.item.materialId))].join(','),
      },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    for (const line of lines.value) {
      const current = data.items.find((item) => item.materialCode === line.item.materialCode);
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
  if (locked.value || conflict.value || !lines.value.length) return;
  fieldError.value = '';
  const body: DemandPurchaseDto = { lines: [] };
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
function reset() {
  reviewing.value = false;
  reads.invalidate();
  checks.invalidate();
  command.reset();
  visible.value = false;
  lines.value = [];
  items.value = [];
  page.value = 1;
  total.value = 0;
  fieldError.value = '';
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
.demand-source {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.demand-source > span + span {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.el-pagination {
  margin: 12px 0;
  justify-content: flex-end;
}
</style>
