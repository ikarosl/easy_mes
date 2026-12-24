<template>
  <RouteDialog
    v-if="active && visible"
    :model-value="true"
    :title="actionLabel"
    :width="
      action === 'correct-amounts'
        ? 'min(1180px, calc(100% - 32px))'
        : 'min(620px, calc(100% - 32px))'
    "
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="close"
  >
    <template v-if="target">
      <p class="action-target">
        <strong>{{ target.order.purchaseNo }}</strong> · {{ target.order.supplierName }}
        <template v-if="target.line">
          · {{ target.line.materialCode }} · 计划 {{ target.line.plannedQuantity }}
          {{ target.line.unit }}</template
        >
      </p>
      <p v-if="action === 'place'">正式下单后，供应商、物料和计划量固定。</p>
      <p v-else-if="action === 'close'">本次结束 {{ openCount }} 条进行中的采购行。</p>
      <p v-else-if="action === 'cancel'">
        将取消整张采购单及 {{ target.order.lineCount }} 条采购行。取消为最终状态。
      </p>
      <p v-else-if="action === 'close-line'">结束本行。最后一条进行中行结束后，整单转为已结束。</p>
      <p v-else-if="action === 'reopen-line'">恢复本行为进行中，采购单回到已下单。</p>

      <el-alert
        v-if="failure || formError"
        :title="failure || formError"
        :closable="false"
        type="warning"
      >
        <el-button
          v-if="retryable"
          type="primary"
          link
          :disabled="submitting"
          @click="retry"
          >重试原请求</el-button
        >
        <el-button
          v-if="conflict"
          type="primary"
          link
          :loading="checking"
          @click="checkLatest"
          >刷新并核对</el-button
        >
        <el-button
          v-if="unconfirmed"
          type="primary"
          link
          :loading="checking"
          :disabled="submitting"
          @click="checkLatest"
        >
          查看当前单据
        </el-button>
      </el-alert>
      <el-alert
        v-if="refreshMessage"
        :title="refreshMessage"
        :closable="false"
        type="info"
      />
      <section
        v-if="checkedOrder"
        class="checked-order"
        aria-label="当前单据"
      >
        <strong
          >{{ checkedOrder.purchaseNo }} · {{ purchaseOrderStatusLabels[checkedOrder.status] }} · 第
          {{ checkedOrder.version }} 版</strong
        >
        <el-table
          :data="checkedLines"
          row-key="id"
          size="small"
        >
          <el-table-column
            prop="materialCode"
            label="物料编码"
            min-width="130"
          />
          <el-table-column
            label="状态"
            min-width="90"
          >
            <template #default="{ row }">{{ checkedLineStatus(row) }}</template>
          </el-table-column>
          <el-table-column
            prop="totalAmount"
            label="计划含税总额"
            min-width="116"
          />
          <el-table-column
            prop="giftQuantity"
            label="免收费数量"
            min-width="100"
          />
        </el-table>
      </section>
      <el-form
        id="purchase-order-action"
        label-position="top"
        :disabled="submitting || unconfirmed"
        @submit.prevent="save"
      >
        <template v-if="action === 'update-pricing' && target.line">
          <p>
            累计到货 {{ target.line.receivedQuantity }} {{ target.line.unit }} · 已入库
            {{ target.line.cumulativeInboundQuantity }} {{ target.line.unit }}
          </p>
          <el-form-item
            label="累计免收费数量"
            required
          >
            <PurchaseNumberInput
              v-model="giftQuantity"
              label="累计免收费数量"
              :unit="target.line.unit"
              :max="giftQuantityMax.toString()"
              :decimal-places="0"
              :max-length="20"
            />
          </el-form-item>
          <template v-if="preview">
            <p>
              计价数量
              {{ preview.quantity === null ? '—' : preview.quantity + ' ' + target.line.unit }} ·
              累计货款 {{ preview.amount }}
            </p>
            <el-alert
              v-if="preview.warning"
              type="warning"
              :title="preview.warning"
              :closable="false"
            />
          </template>
        </template>
        <template v-if="action === 'correct-amounts'">
          <el-table
            :data="quotes"
            row-key="id"
            border
          >
            <el-table-column
              label="物料编码"
              min-width="150"
            >
              <template #default="{ row }">
                <strong>{{ row.materialCode }}</strong>
                <div>计划 {{ row.plannedQuantity }} {{ row.unit }}</div>
              </template>
            </el-table-column>
            <el-table-column
              v-for="{ field, label, width, input } in purchaseQuoteFields"
              :key="field"
              :label="label"
              :width="width"
            >
              <template #default="{ row }">
                <PurchaseNumberInput
                  v-model="row.quote[field]"
                  :label="label"
                  :max-length="100"
                  v-bind="input"
                />
              </template>
            </el-table-column>
            <el-table-column
              label="原计划总额"
              min-width="110"
              align="right"
            >
              <template #default="{ row }">{{ row.totalAmount ?? '待定' }}</template>
            </el-table-column>
            <el-table-column
              label="更正后含税总额"
              min-width="148"
              align="right"
            >
              <template #default="{ row }">
                <PurchaseOrderAmountPreview
                  :quantity="row.plannedQuantity"
                  :quote="row.quote"
                />
              </template>
            </el-table-column>
          </el-table>
        </template>
        <el-form-item
          v-if="action !== 'place'"
          class="reason"
          :label="action === 'update-pricing' ? '备注（选填）' : '原因'"
          :required="action !== 'update-pricing'"
        >
          <el-input
            v-model="reason"
            type="textarea"
            :rows="3"
            v-bind="textLimit(noteLimit)"
            show-word-limit
          />
        </el-form-item>
      </el-form>
    </template>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="close()"
        >关闭</el-button
      >
      <el-button
        form="purchase-order-action"
        native-type="submit"
        :type="action === 'cancel' ? 'danger' : 'primary'"
        :loading="submitting"
        :disabled="unconfirmed || conflict"
      >
        {{ action === 'update-pricing' ? '保存' : actionLabel }}
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  procurementMaxLength,
  purchaseLineStatusLabels,
  purchaseOrderStatusLabels,
} from '@mes/contracts/procurement';
import { textLength } from '@mes/contracts/text';
import { textLimit } from '../../text-limit';
import {
  calculateAccruedPurchaseAmount,
  calculatePurchaseLineAmount,
  purchaseBillableQuantity,
} from '@mes/utils/procurement-amount';
import { computed, ref, shallowRef } from 'vue';
import type {
  CorrectPurchaseLineDto,
  DocumentResultDto,
  PurchaseDetailDto,
  PurchaseLineDto,
} from '../../api/generated/api.schemas';
import {
  cancelPurchaseOrder,
  closePurchaseOrder,
  closePurchaseOrderLine,
  correctPurchaseOrderAmounts,
  getPurchaseOrder,
  placePurchaseOrder,
  reopenPurchaseOrderLine,
  updatePurchaseOrderLinePricing,
} from '../../api/generated/purchase-orders';
import { getRequestError } from '../../api/http';
import RouteDialog from '../../components/RouteDialog.vue';
import {
  useIdempotentSubmission,
  type SubmissionScope,
} from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import PurchaseNumberInput from './PurchaseNumberInput.vue';
import PurchaseOrderAmountPreview from './PurchaseOrderAmountPreview.vue';
import {
  giftQuantityWarning,
  purchaseQuote,
  purchaseQuoteFields,
  type PurchaseAction,
  type PurchaseQuoteFields,
} from './purchase-order-form';

const props = defineProps<{ active: boolean; scope: SubmissionScope }>();
const emit = defineEmits<{ saved: [id: string, action: PurchaseAction] }>();
const giftQuantityMax = 18_446_744_073_709_551_615n;
const labels = {
  place: '正式下单',
  cancel: '取消整单',
  close: '结束整单',
  'close-line': '结束采购行',
  'reopen-line': '恢复采购行',
  'correct-amounts': '更正金额',
  'update-pricing': '登记免收费',
} satisfies Record<PurchaseAction, string>;

const target = shallowRef<{ order: PurchaseDetailDto; line?: PurchaseLineDto }>();
const action = ref<PurchaseAction>('place');
const reason = ref('');
const giftQuantity = ref('0');
const preview = computed(() => {
  const line = target.value?.line;
  const gift = giftQuantity.value.trim();
  if (action.value !== 'update-pricing' || !line || !validGiftQuantity(gift)) return null;
  const quantity = purchaseBillableQuantity(line.cumulativeInboundQuantity, gift);
  return {
    quantity,
    amount: quantity === null ? '—' : (calculateAccruedPurchaseAmount(quantity, line) ?? '待定'),
    warning: giftQuantityWarning(line.plannedQuantity, gift, quantity),
  };
});

function validGiftQuantity(value: string): boolean {
  return /^(0|[1-9][0-9]{0,19})$/.test(value) && BigInt(value) <= giftQuantityMax;
}
const quotes = ref<Array<PurchaseLineDto & { quote: PurchaseQuoteFields }>>([]);
const formError = ref('');
const refreshMessage = ref('');
const checkedOrder = shallowRef<PurchaseDetailDto>();
const checking = ref(false);
const reads = useLatestReadRequest(() => {
  checking.value = false;
});
const command = useIdempotentSubmission<DocumentResultDto>(
  props.scope,
  (result) => Boolean(result.id),
  'transport',
);
const { submitting, failure, unconfirmed, retryable, conflict } = command;
const visible = computed(() => Boolean(target.value));
const actionLabel = computed(() => labels[action.value]);
const noteLimit = computed(() =>
  action.value === 'update-pricing'
    ? procurementMaxLength.pricingNote
    : procurementMaxLength.reason,
);
const openCount = computed(
  () => target.value?.order.lines.filter((line) => line.status === 'open').length ?? 0,
);
const checkedLines = computed(
  () =>
    checkedOrder.value?.lines.filter(
      (line) => !target.value?.line || line.id === target.value.line.id,
    ) ?? [],
);
const dirty = computed(() => {
  const line = target.value?.line;
  return Boolean(
    reason.value !== (action.value === 'update-pricing' ? (line?.pricingNote ?? '') : '') ||
    (line && line.giftQuantity !== giftQuantity.value) ||
    quotes.value.some(
      (entry) => JSON.stringify(entry.quote) !== JSON.stringify(purchaseQuote(entry)),
    ),
  );
});

function validAction(
  type: PurchaseAction,
  order: PurchaseDetailDto,
  line?: PurchaseLineDto,
): boolean {
  switch (type) {
    case 'place':
      return order.status === 'draft';
    case 'cancel':
      return order.canCancel;
    case 'close':
      return order.status === 'ordered';
    case 'close-line':
      return order.status === 'ordered' && line?.status === 'open';
    case 'reopen-line':
      return (
        (order.status === 'ordered' || order.status === 'completed') && line?.status === 'closed'
      );
    case 'correct-amounts':
      return order.status === 'ordered' || order.status === 'completed';
    case 'update-pricing':
      return line?.status === 'open' || line?.status === 'closed';
  }
}

function checkedLineStatus(line: PurchaseLineDto): string {
  return purchaseLineStatusLabels[line.status];
}

function open(type: PurchaseAction, order: PurchaseDetailDto, line?: PurchaseLineDto): boolean {
  if (target.value || !validAction(type, order, line)) return false;
  action.value = type;
  target.value = { order, line };
  giftQuantity.value = line?.giftQuantity ?? '0';
  reason.value = type === 'update-pricing' ? (line?.pricingNote ?? '') : '';
  quotes.value =
    type === 'correct-amounts'
      ? order.lines.map((entry) => ({ ...entry, quote: purchaseQuote(entry) }))
      : [];
  return true;
}

function reset(): void {
  reads.invalidate();
  command.reset();
  target.value = undefined;
  reason.value = '';
  quotes.value = [];
  formError.value = '';
  refreshMessage.value = '';
  checkedOrder.value = undefined;
}

async function close(done?: () => void): Promise<void> {
  if (!(await command.confirmDiscard(dirty.value))) return;
  reset();
  if (typeof done === 'function') done();
}

function correctionLines(): CorrectPurchaseLineDto[] {
  const lines: CorrectPurchaseLineDto[] = [];
  for (const entry of quotes.value) {
    const original = purchaseQuote(entry);
    if (JSON.stringify(original) === JSON.stringify(entry.quote)) continue;
    try {
      const amounts = calculatePurchaseLineAmount({
        plannedQuantity: entry.plannedQuantity,
        ...entry.quote,
      });
      lines.push({
        id: entry.id,
        version: entry.version,
        taxExclusiveAmount: amounts.taxExclusiveAmount,
        taxRatePercent: amounts.taxRatePercent,
      });
    } catch (cause) {
      if (cause instanceof RangeError) throw new Error(`第 ${entry.lineNo} 行${cause.message}。`);
      throw cause;
    }
  }
  if (!lines.length) throw new Error('请至少更正一条采购行的金额。');
  return lines;
}

async function save(): Promise<void> {
  const current = target.value;
  if (!current || submitting.value || unconfirmed.value || conflict.value) return;
  const type = action.value;
  const { order, line } = current;
  const note = reason.value.trim();
  formError.value = '';
  if (type !== 'place' && type !== 'update-pricing' && !note) {
    formError.value = '请填写办理原因。';
    return;
  }
  if (type !== 'place' && textLength(note) > noteLimit.value) {
    formError.value = `${type === 'update-pricing' ? '备注' : '原因'}最多填写 ${noteLimit.value} 个字符。`;
    return;
  }
  const gift = giftQuantity.value.trim();
  let amounts: CorrectPurchaseLineDto[] = [];
  try {
    if (type === 'correct-amounts') amounts = correctionLines();
    if (type === 'update-pricing' && !validGiftQuantity(gift)) {
      throw new Error('累计免收费数量须为有效的非负整数。');
    }
  } catch (cause) {
    formError.value = cause instanceof Error ? cause.message : '请核对采购数据。';
    return;
  }
  const orderBody = { version: order.version, reason: note };
  const result = await command.submit((options) => {
    switch (type) {
      case 'place':
        return placePurchaseOrder(order.id, { version: order.version }, options);
      case 'cancel':
        return cancelPurchaseOrder(order.id, orderBody, options);
      case 'close':
        return closePurchaseOrder(order.id, orderBody, options);
      case 'correct-amounts':
        return correctPurchaseOrderAmounts(order.id, { ...orderBody, lines: amounts }, options);
      case 'close-line':
        return closePurchaseOrderLine(line!.id, { version: line!.version, reason: note }, options);
      case 'reopen-line':
        return reopenPurchaseOrderLine(line!.id, { version: line!.version, reason: note }, options);
      case 'update-pricing':
        return updatePurchaseOrderLinePricing(
          line!.id,
          {
            version: line!.version,
            remark: note || null,
            giftQuantity: gift,
          },
          options,
        );
    }
  });
  if (result) saved(result.id);
}

async function retry(): Promise<void> {
  const result = await command.retry();
  if (result) saved(result.id);
}

function saved(id: string): void {
  const type = action.value;
  reset();
  emit('saved', id, type);
}

async function checkLatest(): Promise<void> {
  const current = target.value;
  if (!current || checking.value) return;
  const read = reads.begin(() => target.value === current && props.scope.isCurrent());
  checking.value = true;
  refreshMessage.value = '';
  try {
    const { data: order } = await getPurchaseOrder(current.order.id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (!read.isCurrent()) return;
    if (unconfirmed.value) {
      checkedOrder.value = order;
      return;
    }
    const line = order.lines.find((entry) => entry.id === current.line?.id);
    if (!validAction(action.value, order, line)) {
      refreshMessage.value = '最新状态无法办理此操作。关闭窗口后可查看采购单。';
      return;
    }
    if (action.value === 'correct-amounts') {
      const previous = new Map(quotes.value.map((entry) => [entry.id, entry]));
      quotes.value = order.lines.map((entry) => {
        const quote = purchaseQuote(entry);
        const editing = previous.get(entry.id);
        if (editing) {
          const original = purchaseQuote(editing);
          for (const { field } of purchaseQuoteFields) {
            if (editing.quote[field] !== original[field]) quote[field] = editing.quote[field];
          }
        }
        return { ...entry, quote };
      });
    }
    if (line && current.line) {
      if (giftQuantity.value === current.line.giftQuantity) giftQuantity.value = line.giftQuantity;
      if (action.value === 'update-pricing' && reason.value === (current.line.pricingNote ?? ''))
        reason.value = line.pricingNote ?? '';
    }
    checking.value = false;
    target.value = { order, line };
    command.reset();
    refreshMessage.value = '已载入最新记录并保留本次输入，请核对后提交。';
  } catch (cause) {
    if (read.isCurrent()) refreshMessage.value = getRequestError(cause).message;
  } finally {
    if (read.isCurrent()) checking.value = false;
  }
}

function closeStatus(): 'clean' | 'dirty' | 'saving' {
  if (submitting.value) return 'saving';
  return dirty.value || unconfirmed.value ? 'dirty' : 'clean';
}

defineExpose({ open, closeStatus, visible });
</script>

<style scoped>
.action-target {
  overflow-wrap: anywhere;
}
.reason,
:deep(.el-alert) {
  margin-top: 12px;
}
.checked-order {
  margin-block: 12px;
}
</style>
