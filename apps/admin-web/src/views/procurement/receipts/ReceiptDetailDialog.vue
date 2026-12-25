<template>
  <RouteDialog
    v-if="scope.isActive() && visible && !voidDialog?.visible"
    :model-value="visible"
    :title="detail ? `到货详情 · ${detail.receiptNo}` : '到货详情'"
    width="min(1080px, calc(100% - 32px))"
    :show-close="!submission.submitting.value"
    :close-on-press-escape="!submission.submitting.value"
    :before-close="close"
  >
    <div
      v-loading="loading"
      class="receipt-detail"
    >
      <el-alert
        v-if="detailError"
        :title="detailError"
        type="error"
        :closable="false"
        class="notice"
        show-icon
      >
        <el-button
          link
          type="primary"
          @click="loadDetail"
          >重试读取详情</el-button
        >
      </el-alert>
      <template v-if="detail">
        <el-alert
          v-if="detail.isVoided"
          title="到货单已作废"
          type="warning"
          :closable="false"
          class="notice"
          show-icon
        >
          <div class="receipt-note">{{ detail.voidReason }}</div>
          <div
            v-if="detail.voidedAt"
            class="muted"
          >
            {{ formatBeijingDateTime(detail.voidedAt) }} · 作废人 ID {{ detail.voidedBy }}
          </div>
        </el-alert>
        <el-descriptions
          :column="2"
          border
          size="small"
        >
          <el-descriptions-item label="采购单">{{ detail.purchaseNo }}</el-descriptions-item>
          <el-descriptions-item label="供应商">{{ detail.supplierName }}</el-descriptions-item>
          <el-descriptions-item label="实际到货时间">{{
            formatBeijingDateTime(detail.receivedAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="交接凭据"
            ><span class="receipt-note">{{
              detail.handoverEvidence || '—'
            }}</span></el-descriptions-item
          >
          <el-descriptions-item
            v-if="detail.remark"
            label="备注"
            :span="2"
            ><span class="receipt-note">{{ detail.remark }}</span></el-descriptions-item
          >
        </el-descriptions>

        <div class="receipt-workbench">
          <nav
            class="receipt-index"
            aria-label="到货明细"
          >
            <strong>到货明细 · {{ detail.lines.length }} 条</strong>
            <el-input
              v-model="lineSearch"
              clearable
              placeholder="搜索物料名称或编码"
              aria-label="筛选到货明细"
            />
            <button
              v-for="line in filteredLines"
              :key="line.id"
              type="button"
              class="receipt-index-item"
              :class="{ selected: selectedLineId === line.id }"
              :aria-current="selectedLineId === line.id ? 'true' : undefined"
              :disabled="submission.submitting.value"
              @click="selectLine(line.id)"
            >
              <strong>{{ line.materialName }}</strong>
              <span class="receipt-index-quantity"
                >本次到货 {{ line.receivedQuantity }} {{ line.unit }} · 累计入库
                {{ line.cumulativeInboundQuantity }} {{ line.unit }}</span
              >
              <span class="muted">{{ line.materialCode }}</span>
            </button>
            <span
              v-if="!filteredLines.length"
              class="muted"
              >没有符合筛选的明细。</span
            >
          </nav>
          <section
            v-if="selectedLine"
            class="receipt-handling"
          >
            <strong v-if="!filteredLines.some((line) => line.id === selectedLineId)">
              {{ selectedLine.materialName }} · {{ selectedLine.materialCode }}
            </strong>
            <div class="inbound-actions">
              <template v-if="selectedLine.inboundOrderCount !== undefined">
                <span>入库单</span>
                <ReceiptInboundOrders
                  :line="selectedLine"
                  :receipt-no="detail.receiptNo"
                />
              </template>
              <ReceiptInboundActions
                :receipt-line-id="selectedLine.id"
                :voided="detail.isVoided"
              />
            </div>
            <ReceiptInspectionSummary
              :line="selectedLine"
              :receipt-no="detail.receiptNo"
            />
            <SubmissionNotice
              class="notice"
              :message="submission.failure.value"
              :busy="submission.submitting.value"
              :unconfirmed="submission.unconfirmed.value"
              :retryable="submission.retryable.value"
              allow-discard
              @retry="retry"
              @discard="discardNote"
            />
            <el-form
              v-if="canHandle && (!detail.isVoided || note)"
              label-position="top"
              class="handling-form"
              @submit.prevent="saveNote"
            >
              <el-form-item label="到货事项">
                <el-input
                  v-model="note"
                  type="textarea"
                  :rows="3"
                  v-bind="textLimit(procurementMaxLength.handlingNote)"
                  show-word-limit
                  :readonly="handlingLocked"
                  placeholder="填写本次联系经过或供应商确认的处理办法"
                />
              </el-form-item>
              <el-button
                v-if="!detail.isVoided"
                type="primary"
                native-type="submit"
                :loading="submission.submitting.value"
                :disabled="handlingLocked || !note.trim()"
                >追加事项</el-button
              >
            </el-form>
            <section
              v-loading="handlingLoading"
              class="handling-records"
              aria-label="到货事项历史"
            >
              <h4>到货事项历史</h4>
              <el-alert
                v-if="handlingError"
                :title="handlingError"
                type="error"
                :closable="false"
                show-icon
              >
                <el-button
                  link
                  type="primary"
                  @click="loadHandling"
                  >重试读取事项</el-button
                >
              </el-alert>
              <p
                v-if="handlingPage && !handlingPage.total"
                class="muted"
              >
                该到货行暂无事项。
              </p>
              <ul v-if="handlingPage?.items.length">
                <li
                  v-for="item in handlingPage.items"
                  :key="item.id"
                >
                  <div class="receipt-note">{{ item.note }}</div>
                  <div class="muted">
                    {{ formatBeijingDateTime(item.createdAt) }} · 登记人 ID {{ item.createdBy }}
                  </div>
                </li>
              </ul>
              <PaginationFooter
                v-if="handlingPage && handlingPage.total > 10"
                :total="handlingPage.total"
                :current-page="handlingIndex"
                :page-size="10"
                :show-page-size="false"
                :disabled="handlingLoading"
                layout="prev, pager, next"
                total-suffix="条事项"
                compact
                @page-change="changeHandlingPage"
              />
            </section>
          </section>
        </div>
      </template>
    </div>

    <template #footer>
      <el-button
        :disabled="loading || submission.submitting.value"
        @click="loadDetail"
        >刷新详情</el-button
      >
      <el-button
        :disabled="submission.submitting.value"
        @click="close"
        >关闭</el-button
      >
      <el-button
        v-if="canVoid && detail && !detail.isVoided"
        type="danger"
        :disabled="
          loading ||
          Boolean(detailError) ||
          submission.submitting.value ||
          submission.unconfirmed.value
        "
        @click="openVoid"
        >整单作废</el-button
      >
    </template>
  </RouteDialog>
  <ReceiptVoidDialog
    ref="voidDialog"
    :scope="scope"
    :can-void="canVoid"
    @saved="voided"
  />
</template>

<script setup lang="ts">
import { procurementMaxLength } from '@mes/contracts/procurement';
import { textLimit } from '../../../text-limit';
import { formatBeijingDateTime } from '@mes/utils';
import { ElMessage } from 'element-plus';
import { computed, nextTick, onActivated, ref, shallowRef, useTemplateRef } from 'vue';
import type {
  ReceiptCommandResultDto,
  ReceiptDetailDto,
  ReceiptHandlingPageDto,
} from '../../../api/generated/api.schemas';
import {
  getPurchaseReceipt,
  listReceiptLineHandling,
  recordReceiptHandling,
} from '../../../api/generated/procurement-receipts';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import ReceiptInspectionSummary from '../../quality/components/ReceiptInspectionSummary.vue';
import ReceiptInboundActions from './ReceiptInboundActions.vue';
import ReceiptInboundOrders from './ReceiptInboundOrders.vue';
import { onPurchaseInboundChange } from '../../inventory/purchase-inbound-changes';
import ReceiptVoidDialog from './ReceiptVoidDialog.vue';
import type { ReceiptPageScope } from './receipt-page-scope';

const props = defineProps<{ scope: ReceiptPageScope; canVoid: boolean; canHandle: boolean }>();
const emit = defineEmits<{ closed: []; changed: []; loaded: [receipt: ReceiptDetailDto] }>();
const voidDialog = useTemplateRef('voidDialog');
const targetId = ref('');
const detail = shallowRef<ReceiptDetailDto>();
const detailError = ref('');
const loading = ref(false);
const selectedLineId = ref('');
const lineSearch = ref('');
const note = ref('');
const handlingPage = shallowRef<ReceiptHandlingPageDto>();
const handlingIndex = ref(1);
const handlingLoading = ref(false);
const handlingError = ref('');
let pendingDetail = false;
let pendingHandling = false;
let confirmingDiscard = false;
const visible = computed(() => Boolean(targetId.value));
const selectedLine = computed(() =>
  detail.value?.lines.find((line) => line.id === selectedLineId.value),
);
const filteredLines = computed(() => {
  const keyword = lineSearch.value.trim().toLowerCase();
  return (detail.value?.lines ?? []).filter((line) =>
    [line.materialName, line.materialCode].some((value) => value.toLowerCase().includes(keyword)),
  );
});
const detailRead = useLatestReadRequest(() => (loading.value = false));
const handlingRead = useLatestReadRequest(() => (handlingLoading.value = false));
const submission = useIdempotentSubmission<ReceiptCommandResultDto>(
  props.scope,
  (data) => typeof data.id === 'string',
  'transport',
);
const handlingLocked = computed(
  () =>
    !props.canHandle ||
    Boolean(detail.value?.isVoided) ||
    loading.value ||
    Boolean(detailError.value) ||
    submission.submitting.value ||
    submission.unconfirmed.value ||
    submission.conflict.value,
);
const noteDirty = computed(() => Boolean(note.value || submission.unconfirmed.value));
const dirty = computed(
  () => visible.value && (noteDirty.value || Boolean(voidDialog.value?.dirty)),
);
const busy = computed(() => submission.submitting.value || Boolean(voidDialog.value?.busy));

async function loadDetail(): Promise<void> {
  const id = targetId.value;
  if (!id || !detailRead.isActive() || !props.scope.isCurrent()) return;
  const current = detailRead.begin(() => targetId.value === id && props.scope.isCurrent());
  loading.value = true;
  pendingDetail = true;
  detailError.value = '';
  try {
    const { data } = await getPurchaseReceipt(id, {
      signal: current.signal,
      skipErrorHandling: true,
    });
    if (!current.isCurrent()) return;
    if (data.id !== id || data.lineCount !== data.lines.length) {
      detailError.value = '到货单明细未加载完整，请重试。';
      return;
    }
    detail.value = data;
    if (!selectedLineId.value) selectedLineId.value = data.lines[0]?.id ?? '';
    if (selectedLineId.value && !selectedLine.value) {
      detailError.value = '本张到货单没有所选明细，请从左侧核对。';
      return;
    }
    emit('loaded', data);
    if (submission.conflict.value) submission.reset();
    void loadHandling();
  } catch (cause) {
    if (current.isCurrent())
      detailError.value = props.scope.readError(cause, '到货详情读取失败，已保留输入。');
  } finally {
    if (current.isCurrent()) {
      loading.value = false;
      pendingDetail = false;
    }
  }
}

async function loadHandling(): Promise<void> {
  const id = selectedLine.value?.id;
  if (!id || !handlingRead.isActive() || !props.scope.isCurrent()) return;
  const current = handlingRead.begin(
    () => props.scope.isCurrent() && selectedLineId.value === id && visible.value,
  );
  handlingLoading.value = true;
  pendingHandling = true;
  handlingError.value = '';
  try {
    const { data } = await listReceiptLineHandling(
      id,
      { page: handlingIndex.value, pageSize: 10 },
      { signal: current.signal, skipErrorHandling: true },
    );
    if (current.isCurrent()) handlingPage.value = data;
  } catch (cause) {
    if (current.isCurrent())
      handlingError.value = props.scope.readError(cause, '到货事项读取失败，已保留输入。');
  } finally {
    if (current.isCurrent()) {
      handlingLoading.value = false;
      pendingHandling = false;
    }
  }
}

function open(id: string, lineId?: string): boolean {
  if (visible.value || !props.scope.isActive() || !props.scope.isCurrent()) return false;
  targetId.value = id;
  detail.value = undefined;
  handlingPage.value = undefined;
  handlingError.value = '';
  handlingIndex.value = 1;
  note.value = '';
  lineSearch.value = '';
  selectedLineId.value = lineId ?? '';
  submission.reset();
  void loadDetail();
  return true;
}

async function discardNote(): Promise<boolean> {
  if (confirmingDiscard) return false;
  confirmingDiscard = true;
  try {
    if (!(await submission.confirmDiscard(noteDirty.value))) return false;
    note.value = '';
    submission.reset();
    return true;
  } finally {
    confirmingDiscard = false;
  }
}

async function close(): Promise<void> {
  if (voidDialog.value?.visible || !(await discardNote())) return;
  targetId.value = '';
  pendingDetail = false;
  pendingHandling = false;
  detailRead.invalidate();
  handlingRead.invalidate();
  emit('closed');
}

async function selectLine(id: string): Promise<void> {
  if (id === selectedLineId.value || !(await discardNote())) return;
  selectedLineId.value = id;
  handlingPage.value = undefined;
  handlingIndex.value = 1;
  await loadHandling();
}

function changeHandlingPage(page: number): void {
  handlingIndex.value = page;
  void loadHandling();
}

async function saveNote(): Promise<void> {
  const id = selectedLine.value?.id;
  const text = note.value.trim();
  if (!id || handlingLocked.value || !text) return;
  const result = await submission.submit((options) =>
    recordReceiptHandling(id, { note: text }, options),
  );
  if (result) noteSaved();
}

async function retry(): Promise<void> {
  if (!props.canHandle) return;
  const result = await submission.retry();
  if (result) noteSaved();
}

function noteSaved(): void {
  note.value = '';
  if (props.scope.isActive()) ElMessage.success('到货事项已追加。');
  handlingIndex.value = 1;
  if (handlingRead.isActive()) void loadHandling();
  else pendingHandling = true;
}

async function openVoid(): Promise<void> {
  if (!props.canVoid || !detail.value || detail.value.isVoided || !(await discardNote())) return;
  voidDialog.value?.open(detail.value.id);
}

function voided(): void {
  if (detailRead.isActive()) void loadDetail();
  else pendingDetail = true;
  emit('changed');
}

onPurchaseInboundChange(
  () => targetId.value,
  () => {
    pendingDetail = true;
  },
);

onActivated(async () => {
  await nextTick();
  if (pendingDetail && !loading.value) void loadDetail();
  else if (pendingHandling && !handlingLoading.value) void loadHandling();
});

function matches(receiptId: string, receiptLineId: string): boolean {
  return (
    Boolean(targetId.value && (receiptId || receiptLineId)) &&
    (receiptId ? targetId.value === receiptId : true) &&
    (receiptLineId ? selectedLineId.value === receiptLineId : true)
  );
}

defineExpose({ open, matches, visible, dirty, busy });
</script>

<style scoped>
.receipt-detail {
  min-height: 48px;
}
.notice {
  margin-bottom: 12px;
}
.receipt-note {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.inbound-actions:has(*) {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 12px;
}
.muted {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.receipt-workbench {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(0, 2fr);
  gap: 16px;
  margin-top: 16px;
}
.receipt-index {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 430px;
  padding-right: 4px;
  overflow: auto;
}
.receipt-index-item {
  display: grid;
  gap: 4px;
  padding: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-bg-color);
  text-align: left;
  color: var(--el-text-color-primary);
  cursor: pointer;
  overflow-wrap: anywhere;
}
.receipt-index-item span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.receipt-index-item .receipt-index-quantity {
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}
.receipt-index-item.selected {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}
.handling-records h4 {
  margin: 0;
}
.handling-records {
  padding-top: 16px;
}
.handling-records ul {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
}
.handling-records li {
  border-top: 1px solid var(--el-border-color-lighter);
  padding: 8px 0;
}
.handling-records li > .muted {
  margin-top: 4px;
}
@media (max-width: 700px) {
  .receipt-workbench {
    grid-template-columns: minmax(0, 1fr);
  }
  .receipt-index {
    max-height: 220px;
  }
}
</style>
