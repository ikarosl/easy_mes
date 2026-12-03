<template>
  <RouteDialog
    v-if="active"
    :model-value="Boolean(editing) && !reviewing"
    :title="editing?.original ? '编辑采购草稿' : '新建采购 · 独立备料采购'"
    width="min(1480px, calc(100% - 32px))"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="close"
  >
    <template v-if="editing">
      <el-alert
        v-if="failure || fieldError"
        :title="failure || fieldError"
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
          v-if="conflict && editing.original"
          type="primary"
          link
          :loading="checking"
          @click="checkLatest"
        >
          查看最新版本
        </el-button>
        <el-button
          v-if="unconfirmed"
          type="primary"
          link
          :disabled="submitting"
          @click="review"
        >
          返回列表核对
        </el-button>
      </el-alert>
      <el-alert
        v-if="checkError"
        :title="checkError"
        :closable="false"
        type="error"
      />
      <section
        v-if="latest"
        class="latest-order"
        aria-label="最新采购草稿"
      >
        <p>
          {{ latest.purchaseNo }} · {{ latest.supplierName }} · 第 {{ latest.version }} 版 ·
          {{ purchaseOrderStatusLabels[latest.status] }}
        </p>
        <p v-if="latest.remark">备注 {{ latest.remark }}</p>
        <el-table
          :data="latest.lines"
          row-key="id"
          size="small"
        >
          <el-table-column
            prop="variantCode"
            label="物料版本"
            min-width="125"
          />
          <el-table-column
            prop="plannedQuantity"
            label="计划量"
            width="80"
          />
          <el-table-column
            prop="taxExclusiveAmount"
            label="无税单价"
            width="90"
          />
          <el-table-column
            prop="taxInclusiveAmount"
            label="含税单价"
            width="90"
          />
          <el-table-column
            prop="taxRatePercent"
            label="税率 %"
            width="90"
          />
          <el-table-column
            prop="totalAmount"
            label="计划总额"
            width="95"
          />
          <el-table-column
            prop="originPurchaseNo"
            label="余量换单来源"
            min-width="110"
          />
        </el-table>
        <el-button
          v-if="latest.status === 'draft'"
          type="warning"
          plain
          @click="adoptLatest"
        >
          核对后用当前输入替换最新草稿
        </el-button>
      </section>

      <el-form
        id="purchase-order-editor"
        label-width="88px"
        :disabled="submitting || unconfirmed"
        @submit.prevent="save"
      >
        <el-form-item
          label="供应商"
          required
        >
          <PurchaseCandidateSelect
            v-model="editing.supplier"
            kind="supplier"
            :active="active && !reviewing"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input
            v-model="editing.remark"
            type="textarea"
            :rows="2"
            maxlength="2000"
            show-word-limit
          />
        </el-form-item>
        <div class="line-toolbar">
          <strong>采购明细 {{ editing.lines.length }} / 100</strong>
          <el-button
            type="primary"
            plain
            :disabled="editing.lines.length >= 100"
            @click="addLine"
            >添加物料</el-button
          >
        </div>
        <p class="form-hint">
          同一物料版本只列一行。计划含税总额优先采用手填总额；按单价计算时先用含税单价。
        </p>
        <el-table
          :data="editing.lines"
          row-key="key"
          empty-text="请添加采购物料"
          border
        >
          <el-table-column
            label="物料版本"
            min-width="225"
          >
            <template #default="{ row }">
              <PurchaseCandidateSelect
                :model-value="row.material"
                kind="material"
                :active="active && !reviewing"
                @update:model-value="chooseMaterial(row, $event)"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="计划量"
            width="130"
          >
            <template #default="{ row }">
              <el-input
                v-model="row.plannedQuantity"
                aria-label="计划量"
                inputmode="numeric"
                maxlength="8"
              >
                <template
                  v-if="row.material?.unit"
                  #suffix
                  >{{ row.material.unit }}</template
                >
              </el-input>
            </template>
          </el-table-column>
          <el-table-column
            v-for="{ field, label, width } in purchaseQuoteFields"
            :key="field"
            :label="label"
            :width="width"
          >
            <template #default="{ row }">
              <el-input
                v-model="row.quote[field]"
                :aria-label="label"
                inputmode="decimal"
                :maxlength="field === 'manualTotalAmount' ? 128 : 100"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="计划含税总额"
            min-width="108"
            align="right"
          >
            <template #default="{ row }">{{
              previewPlanTotal(row.plannedQuantity, row.quote)
            }}</template>
          </el-table-column>
          <el-table-column
            label="余量换单来源"
            min-width="205"
          >
            <template #default="{ row }">
              <PurchaseCandidateSelect
                :key="row.material?.id"
                v-model="row.origin"
                kind="origin"
                :active="active && !reviewing"
                :disabled="!row.material"
                :material-variant-id="row.material?.id"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="68"
          >
            <template #default="{ row }">
              <el-button
                type="danger"
                link
                @click="removeLine(row.key)"
                >移除</el-button
              >
            </template>
          </el-table-column>
        </el-table>
      </el-form>
    </template>

    <template #footer>
      <el-button
        :disabled="submitting"
        @click="close()"
        >关闭</el-button
      >
      <el-button
        form="purchase-order-editor"
        native-type="submit"
        type="primary"
        :loading="submitting"
        :disabled="unconfirmed || conflict"
      >
        保存草稿
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { purchaseOrderStatusLabels } from '@mes/contracts/procurement';
import { computed, ref, shallowRef } from 'vue';
import type {
  DocumentResultDto,
  PurchaseDetailDto,
  PurchaseDraftDto,
  PurchaseLineDto,
} from '../../api/generated/api.schemas';
import {
  createPurchaseOrder,
  getPurchaseOrder,
  updatePurchaseOrder,
} from '../../api/generated/purchase-orders';
import { getRequestError } from '../../api/http';
import RouteDialog from '../../components/RouteDialog.vue';
import {
  useIdempotentSubmission,
  type SubmissionScope,
} from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import PurchaseCandidateSelect from './PurchaseCandidateSelect.vue';
import {
  draftLine,
  orderDraftPayload,
  previewPlanTotal,
  purchaseQuote,
  purchaseQuoteFields,
  type DraftLine,
  type PurchaseOption,
} from './purchase-order-form';

interface EditingDraft {
  original?: PurchaseDetailDto;
  supplier: PurchaseOption | null;
  remark: string;
  lines: DraftLine[];
}

const props = defineProps<{ active: boolean; scope: SubmissionScope }>();
const emit = defineEmits<{ saved: [id: string]; review: [] }>();
const editing = ref<EditingDraft>();
const latest = shallowRef<PurchaseDetailDto>();
const fieldError = ref('');
const checkError = ref('');
const checking = ref(false);
const reviewing = ref(false);
const reads = useLatestReadRequest(() => {
  checking.value = false;
});
let nextKey = 0;
let baseline = '';

const command = useIdempotentSubmission<DocumentResultDto>(
  props.scope,
  (result) => Boolean(result.id),
  'transport',
);
const { submitting, failure, unconfirmed, retryable, conflict } = command;
const dirty = computed(() => Boolean(editing.value && draftSignature(editing.value) !== baseline));

function draftSignature(draft: EditingDraft): string {
  return JSON.stringify({ supplier: draft.supplier?.id, remark: draft.remark, lines: draft.lines });
}

function open(order?: PurchaseDetailDto, renewFrom?: PurchaseLineDto): void {
  if (editing.value || submitting.value) return;
  let lines = order?.lines.map((line) => draftLine(++nextKey, line)) ?? [draftLine(++nextKey)];
  if (order && renewFrom) {
    const replacement = draftLine(++nextKey, renewFrom);
    replacement.plannedQuantity = '';
    replacement.quote = purchaseQuote();
    replacement.origin = {
      id: renewFrom.id,
      label: `${order.purchaseNo} 第 ${renewFrom.lineNo} 行`,
    };
    lines = [replacement];
  }
  editing.value = {
    original: renewFrom ? undefined : order,
    supplier: order ? { id: order.supplierId, label: order.supplierName } : null,
    remark: renewFrom ? '' : (order?.remark ?? ''),
    lines,
  };
  baseline = draftSignature(editing.value);
}

function addLine(): void {
  if (editing.value && editing.value.lines.length < 100)
    editing.value.lines.push(draftLine(++nextKey));
}

function removeLine(key: number): void {
  if (editing.value) editing.value.lines = editing.value.lines.filter((line) => line.key !== key);
}

function chooseMaterial(line: DraftLine, option: PurchaseOption | null): void {
  if (line.material?.id !== option?.id) line.origin = null;
  line.material = option;
}

function reset(): void {
  reads.invalidate();
  command.reset();
  editing.value = undefined;
  latest.value = undefined;
  fieldError.value = '';
  checkError.value = '';
  reviewing.value = false;
}

async function close(done?: () => void): Promise<void> {
  if (!(await command.confirmDiscard(dirty.value))) return;
  reset();
  if (typeof done === 'function') done();
}

async function save(): Promise<void> {
  const draft = editing.value;
  if (!draft || submitting.value || unconfirmed.value || conflict.value) return;
  fieldError.value = '';
  if (!draft.supplier) {
    fieldError.value = '请选择供应商。';
    return;
  }
  let body: PurchaseDraftDto;
  try {
    body = {
      supplierId: draft.supplier.id,
      remark: draft.remark,
      lines: orderDraftPayload(draft.lines),
    };
  } catch (cause) {
    fieldError.value = cause instanceof Error ? cause.message : '请核对采购明细。';
    return;
  }
  const original = draft.original;
  const result = await command.submit((options) =>
    original
      ? updatePurchaseOrder(original.id, { ...body, version: original.version }, options)
      : createPurchaseOrder(body, options),
  );
  if (result) saved(result.id);
}

async function retry(): Promise<void> {
  const result = await command.retry();
  if (result) saved(result.id);
}

function review(): void {
  reviewing.value = true;
  emit('review');
}

function saved(id: string): void {
  reset();
  emit('saved', id);
}

async function checkLatest(): Promise<void> {
  const id = editing.value?.original?.id;
  if (!id || checking.value) return;
  const read = reads.begin(() => props.scope.isCurrent() && editing.value?.original?.id === id);
  checking.value = true;
  checkError.value = '';
  try {
    const { data } = await getPurchaseOrder(id, { signal: read.signal, skipErrorHandling: true });
    if (read.isCurrent()) latest.value = data;
  } catch (cause) {
    if (read.isCurrent()) checkError.value = getRequestError(cause).message;
  } finally {
    if (read.isCurrent()) checking.value = false;
  }
}

function adoptLatest(): void {
  if (!editing.value || latest.value?.status !== 'draft') return;
  editing.value.original = latest.value;
  latest.value = undefined;
  command.reset();
}

function closeStatus(): 'clean' | 'dirty' | 'saving' {
  if (submitting.value) return 'saving';
  return dirty.value || unconfirmed.value ? 'dirty' : 'clean';
}

defineExpose({
  open,
  closeStatus,
  reviewing,
  resume: () => {
    reviewing.value = false;
  },
});
</script>

<style scoped>
.line-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.form-hint {
  color: var(--el-text-color-secondary);
}

.latest-order {
  margin-block: 12px;
}

.latest-order .el-button {
  margin-top: 8px;
}

:deep(.el-alert) {
  margin-bottom: 12px;
}
</style>
