<template>
  <RouteDialog
    v-if="scope.isActive() && visible"
    :model-value="visible"
    title="记录到货"
    width="min(1120px, calc(100% - 32px))"
    :show-close="!submission.submitting.value"
    :close-on-press-escape="!submission.submitting.value"
    :before-close="close"
  >
    <SubmissionNotice
      class="receipt-notice"
      :message="submission.failure.value"
      :busy="submission.submitting.value"
      :unconfirmed="submission.unconfirmed.value"
      :retryable="submission.retryable.value"
      :conflict="submission.conflict.value"
      :can-refresh="Boolean(order)"
      allow-discard
      @retry="retry"
      @refresh="retryRead"
      @discard="close"
    />
    <el-alert
      v-if="readError"
      :title="readError"
      type="error"
      :closable="false"
      class="receipt-notice"
      show-icon
    >
      <el-button
        link
        type="primary"
        :disabled="loading"
        @click="retryRead"
        >重试读取</el-button
      >
    </el-alert>

    <div
      v-if="!order"
      v-loading="loading"
    >
      <el-form
        inline
        @submit.prevent="search"
      >
        <el-form-item label="采购单 / 供应商">
          <el-input
            v-model="searchInput"
            clearable
            v-bind="textLimit(procurementMaxLength.keyword)"
          />
        </el-form-item>
        <el-form-item>
          <el-button
            native-type="submit"
            type="primary"
            >查询</el-button
          >
        </el-form-item>
      </el-form>
      <el-table
        :data="candidates?.items ?? []"
        row-key="id"
        empty-text="没有可登记到货的采购单"
      >
        <el-table-column
          label="采购单号"
          prop="purchaseNo"
          min-width="165"
        />
        <el-table-column
          label="供应商"
          prop="supplierName"
          min-width="210"
        />
        <el-table-column
          label="采购状态"
          width="105"
        >
          <template #default="{ row }">{{
            row.status === 'completed' ? '已结束' : '已下单'
          }}</template>
        </el-table-column>
        <el-table-column
          label="可登记行数"
          prop="lineCount"
          width="110"
        />
        <el-table-column
          label="操作"
          width="85"
        >
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="loading"
              @click="loadOrder(row.id)"
              >选择</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        :total="candidates?.total"
        :current-page="page"
        :page-size="pageSize"
        :disabled="loading"
        total-suffix="张采购单"
        @page-change="changePage"
        @update:page-size="changePageSize"
      />
    </div>

    <el-form
      v-else
      v-loading="loading"
      :disabled="locked"
      label-position="top"
      @submit.prevent="confirm"
    >
      <header class="receipt-order-context">
        <div>
          <strong>{{ order.purchaseNo }}</strong> · {{ order.supplierName }}
        </div>
        <div>
          <el-button
            link
            type="primary"
            @click="loadOrder(order.id)"
            >刷新采购单</el-button
          >
          <el-button
            link
            @click="reselect"
            >更换采购单</el-button
          >
        </div>
      </header>
      <div class="receipt-meta">
        <el-form-item
          label="实际到货时间（北京时间）"
          required
        >
          <el-date-picker
            v-model="receivedAt"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
          />
        </el-form-item>
        <el-form-item label="交接凭据（选填）">
          <el-input
            v-model="handoverEvidence"
            v-bind="textLimit(procurementMaxLength.handoverEvidence)"
            show-word-limit
          />
        </el-form-item>
      </div>
      <el-form-item label="备注（选填）">
        <el-input
          v-model="remark"
          type="textarea"
          :rows="2"
          v-bind="textLimit(procurementMaxLength.receiptRemark)"
          show-word-limit
        />
      </el-form-item>
      <p class="receipt-help">勾选本次交接的采购行并填写数量。已结束的采购行可登记免费补发。</p>
      <el-table
        :data="rows"
        :row-key="(row: DraftRow) => row.line.id"
        empty-text="没有可登记到货的采购行"
      >
        <el-table-column
          label="选择采购行"
          width="122"
        >
          <template #default="{ row }">
            <el-checkbox
              :model-value="row.selected"
              :aria-label="`${row.line.materialCode} ${row.line.status === 'closed' ? '免费补发' : '本次到货'}`"
              :disabled="!row.line.canReceive && !row.selected"
              @change="selectLine(row, $event === true)"
              >{{ row.line.status === 'closed' ? '免费补发' : '本次到货' }}</el-checkbox
            >
          </template>
        </el-table-column>
        <el-table-column
          label="物料名称 / 编码"
          min-width="205"
        >
          <template #default="{ row }">
            <strong>{{ row.line.materialName }}</strong>
            <div class="receipt-help">{{ row.line.materialCode }}</div>
            <div
              v-if="!row.line.canReceive"
              class="line-error"
            >
              当前无法登记
            </div>
            <div
              v-else-if="modeChanged(row)"
              class="line-error"
            >
              采购行状态已变，请核对并重新勾选。
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="采购状态"
          width="98"
        >
          <template #default="{ row }">{{
            row.line.status === 'closed' ? '已结束' : '进行中'
          }}</template>
        </el-table-column>
        <el-table-column
          label="采购计划"
          min-width="96"
        >
          <template #default="{ row }">{{ row.line.plannedQuantity }} {{ row.line.unit }}</template>
        </el-table-column>
        <el-table-column
          label="累计有效到货"
          min-width="118"
        >
          <template #default="{ row }"
            >{{ row.line.receivedQuantity }} {{ row.line.unit }}</template
          >
        </el-table-column>
        <el-table-column
          label="本次到货数量"
          min-width="166"
        >
          <template #default="{ row }">
            <el-input-number
              class="receipt-quantity"
              :model-value="parseQuantity(row.quantity)"
              :aria-label="`${row.line.materialCode} 本次到货数量`"
              :min="1"
              :max="purchaseReceiptMaxQuantity"
              :precision="0"
              inputmode="numeric"
              :formatter="() => row.quantity"
              :parser="(text: string) => parseQuantityInput(row, text)"
              :disabled="!row.selected || !row.line.canReceive"
              @update:model-value="updateQuantity(row, $event)"
            />
            <div
              v-if="row.selected && row.line.canReceive && parseQuantity(row.quantity) === null"
              class="line-error"
            >
              请输入 1 至 {{ purchaseReceiptMaxQuantity.toLocaleString('zh-CN') }} 的整数。
            </div>
          </template>
        </el-table-column>
      </el-table>
    </el-form>

    <template #footer>
      <span
        v-if="order"
        class="selected-count"
        >已选 {{ selectedRows.length }} / {{ purchaseReceiptMaxLines }} 条</span
      >
      <el-button
        :disabled="submission.submitting.value"
        @click="close"
        >关闭</el-button
      >
      <el-button
        v-if="order"
        type="primary"
        :disabled="!canConfirm"
        :loading="submission.submitting.value"
        @click="confirm"
      >
        登记到货
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  purchaseReceiptMaxLines,
  purchaseReceiptMaxQuantity,
  procurementMaxLength,
} from '@mes/contracts/procurement';
import { textLimit } from '../../../text-limit';
import { beijingWallDateTimeToISOString, formatBeijingDateTime } from '@mes/utils';
import { ElMessage } from 'element-plus';
import { computed, onActivated, ref, shallowRef } from 'vue';
import type {
  ConfirmReceiptDto,
  ReceiptCommandResultDto,
  ReceiptPurchaseOrderDetailDto,
  ReceiptPurchaseOrderLineDto,
  ReceiptPurchaseOrderOptionPageDto,
} from '../../../api/generated/api.schemas';
import {
  confirmPurchaseReceipt,
  getReceiptPurchaseOrder,
  listReceiptPurchaseOrderOptions,
} from '../../../api/generated/procurement-receipts';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { ReceiptPageScope } from './receipt-page-scope';

interface DraftRow {
  line: ReceiptPurchaseOrderLineDto;
  selected: boolean;
  freeReplacement: boolean;
  quantity: string;
}

const props = defineProps<{ scope: ReceiptPageScope; canRegister: boolean }>();
const emit = defineEmits<{ saved: [id: string]; closed: [] }>();
const visible = ref(false);
const loading = ref(false);
const readError = ref('');
const order = shallowRef<ReceiptPurchaseOrderDetailDto>();
const candidates = shallowRef<ReceiptPurchaseOrderOptionPageDto>();
const rows = ref<DraftRow[]>([]);
const receivedAt = ref('');
const handoverEvidence = ref('');
const remark = ref('');
const searchInput = ref('');
const keyword = ref('');
const page = ref(1);
const pageSize = ref(10);
let initialReceivedAt = '';
let attemptedOrderId: string | undefined;
let pendingRead = false;

const read = useLatestReadRequest(() => (loading.value = false));
const submission = useIdempotentSubmission<ReceiptCommandResultDto>(
  props.scope,
  (data) => typeof data.id === 'string',
  'transport',
);
const locked = computed(
  () => submission.submitting.value || submission.unconfirmed.value || !props.canRegister,
);
const selectedRows = computed(() => rows.value.filter((row) => row.selected));
const dirty = computed(
  () =>
    visible.value &&
    Boolean(
      submission.unconfirmed.value ||
      handoverEvidence.value ||
      remark.value ||
      receivedAt.value !== initialReceivedAt ||
      rows.value.some((row) => row.selected || row.quantity),
    ),
);
const canConfirm = computed(() =>
  Boolean(
    order.value &&
    receivedAt.value &&
    !loading.value &&
    !readError.value &&
    !locked.value &&
    !submission.conflict.value &&
    selectedRows.value.length > 0 &&
    selectedRows.value.length <= purchaseReceiptMaxLines &&
    selectedRows.value.every(
      (row) => row.line.canReceive && !modeChanged(row) && parseQuantity(row.quantity) !== null,
    ),
  ),
);

function parseQuantity(text: string): number | null {
  const quantity = Number(text);
  return /^\d+$/.test(text.trim()) && quantity >= 1 && quantity <= purchaseReceiptMaxQuantity
    ? quantity
    : null;
}

function modeChanged(row: DraftRow): boolean {
  return row.selected && row.freeReplacement !== (row.line.status === 'closed');
}

function parseQuantityInput(row: DraftRow, text: string): string {
  row.quantity = text;
  return parseQuantity(text) === null ? '' : text;
}

function updateQuantity(row: DraftRow, value?: number | null): void {
  if (value != null && value !== parseQuantity(row.quantity)) row.quantity = String(value);
}

function selectLine(row: DraftRow, selected: boolean): void {
  row.selected = selected;
  if (selected) row.freeReplacement = row.line.status === 'closed';
}

function mergeDraft(latest: ReceiptPurchaseOrderDetailDto): void {
  const existing = new Map(rows.value.map((row) => [row.line.id, row]));
  const refreshed = latest.lines.map((line) => {
    const old = existing.get(line.id);
    existing.delete(line.id);
    return { selected: false, freeReplacement: false, quantity: '', ...old, line };
  });
  // 保留已填但已不能办理的行，供用户核对并取消勾选。
  for (const row of existing.values()) {
    if (row.selected || row.quantity)
      refreshed.push({ ...row, line: { ...row.line, canReceive: false } });
  }
  rows.value = refreshed;
}

async function runRead<T>(
  work: (signal: AbortSignal) => Promise<{ data: T }>,
  apply: (data: T) => void,
  message: string,
): Promise<void> {
  if (!read.isActive() || !visible.value || !props.scope.isCurrent() || locked.value) return;
  const current = read.begin(() => visible.value && props.scope.isCurrent());
  loading.value = true;
  pendingRead = true;
  readError.value = '';
  try {
    const { data } = await work(current.signal);
    if (current.isCurrent()) apply(data);
  } catch (cause) {
    if (current.isCurrent()) readError.value = props.scope.readError(cause, message);
  } finally {
    if (current.isCurrent()) {
      loading.value = false;
      pendingRead = false;
    }
  }
}

async function loadOrders(): Promise<void> {
  attemptedOrderId = undefined;
  await runRead(
    (signal) =>
      listReceiptPurchaseOrderOptions(
        { page: page.value, pageSize: pageSize.value, keyword: keyword.value || undefined },
        { signal, skipErrorHandling: true },
      ),
    (data) => (candidates.value = data),
    '可登记到货的采购单读取失败。',
  );
}

async function loadOrder(id: string): Promise<void> {
  attemptedOrderId = id;
  await runRead(
    (signal) => getReceiptPurchaseOrder(id, { signal, skipErrorHandling: true }),
    (data) => {
      mergeDraft(data);
      order.value = data;
      submission.reset();
    },
    '采购单明细读取失败，已保留本次输入。',
  );
}

function retryRead(): void {
  if (attemptedOrderId) void loadOrder(attemptedOrderId);
  else void loadOrders();
}

function search(): void {
  keyword.value = searchInput.value.trim();
  changePage(1);
}

function changePage(next: number): void {
  page.value = next;
  void loadOrders();
}

function changePageSize(next: number): void {
  pageSize.value = next;
  changePage(1);
}

function resetDraft(): void {
  order.value = undefined;
  rows.value = [];
  initialReceivedAt = formatBeijingDateTime(Date.now());
  receivedAt.value = initialReceivedAt;
  handoverEvidence.value = '';
  remark.value = '';
  submission.reset();
}

function open(orderId?: string): boolean {
  if (visible.value || !props.canRegister || !props.scope.isActive() || !props.scope.isCurrent())
    return false;
  resetDraft();
  keyword.value = '';
  searchInput.value = '';
  page.value = 1;
  candidates.value = undefined;
  visible.value = true;
  if (orderId) void loadOrder(orderId);
  else void loadOrders();
  return true;
}

async function reselect(): Promise<void> {
  if (locked.value || !(await submission.confirmDiscard(dirty.value))) return;
  resetDraft();
  await loadOrders();
}

function finish(): void {
  visible.value = false;
  pendingRead = false;
  read.invalidate();
}

async function close(): Promise<void> {
  if (!(await submission.confirmDiscard(dirty.value))) return;
  finish();
  emit('closed');
}

async function confirm(): Promise<void> {
  if (!canConfirm.value || !order.value) return;
  const input: ConfirmReceiptDto = {
    purchaseOrderId: order.value.id,
    purchaseOrderVersion: order.value.version,
    receivedAt: beijingWallDateTimeToISOString(receivedAt.value),
    handoverEvidence: handoverEvidence.value.trim() || null,
    remark: remark.value.trim() || null,
    lines: selectedRows.value.map((row) => ({
      purchaseOrderLineId: row.line.id,
      version: row.line.version,
      receivedQuantity: parseQuantity(row.quantity)!,
      freeReplacement: row.freeReplacement || undefined,
    })),
  };
  const result = await submission.submit((options) => confirmPurchaseReceipt(input, options));
  if (result) saved(result.id);
}

async function retry(): Promise<void> {
  if (!props.canRegister) return;
  const result = await submission.retry();
  if (result) saved(result.id);
}

function saved(id: string): void {
  finish();
  if (props.scope.isActive()) ElMessage.success('到货已登记。');
  emit('saved', id);
}

onActivated(() => {
  if (visible.value && pendingRead && !loading.value) retryRead();
});
defineExpose({ open, visible, dirty, busy: submission.submitting });
</script>

<style scoped>
.receipt-notice {
  margin-bottom: 12px;
}

.receipt-order-context,
.receipt-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
}

.receipt-meta > :last-child {
  flex: 1 1 300px;
}

.receipt-help,
.selected-count {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.selected-count {
  margin-right: 12px;
}

.line-error {
  color: var(--el-color-danger);
  font-size: 12px;
  line-height: 1.4;
}

.receipt-quantity {
  width: 100%;
}
</style>
