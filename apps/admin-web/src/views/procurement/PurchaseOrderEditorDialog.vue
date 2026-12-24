<template>
  <RouteDialog
    v-if="active && visible"
    :model-value="true"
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
            prop="materialCode"
            label="物料编码"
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
            prop="taxRatePercent"
            label="税率 %"
            width="90"
          />
          <el-table-column
            prop="totalAmount"
            label="计划总额"
            width="95"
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
            v-bind="textLimit(procurementMaxLength.orderRemark)"
            show-word-limit
          />
        </el-form-item>
        <div class="line-toolbar">
          <strong>采购明细 {{ editing.lines.length }} / 100</strong>
          <el-button
            v-if="!editing.original?.taskId"
            type="primary"
            plain
            :disabled="editing.lines.length >= 100"
            @click="addLine"
            >添加物料</el-button
          >
        </div>
        <p class="form-hint">
          <template v-if="editing.original?.taskId"
            >生产任务 {{ editing.original.taskNo }} 的采购明细可移除，不能新增或更换物料。</template
          >
          <template v-else>同一物料只列一行。</template>
          计划含税总额按计划量 × 无税单价 ×（1 + 税率）推算。
        </p>
        <el-table
          :data="editing.lines"
          row-key="key"
          empty-text="请添加采购物料"
          border
        >
          <el-table-column
            label="物料"
            min-width="225"
          >
            <template #default="{ row }">
              <span v-if="editing.original?.taskId">{{ row.material?.label }}</span>
              <PurchaseCandidateSelect
                v-else
                v-model="row.material"
                kind="material"
                :active="active && !reviewing"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="计划量"
            width="164"
          >
            <template #default="{ row }">
              <PurchaseNumberInput
                v-model="row.plannedQuantity"
                label="计划量"
                :unit="row.material?.unit"
                :min="1"
                :decimal-places="0"
                :max-length="8"
              />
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
            label="计划含税总额"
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
          <el-table-column
            label="操作"
            width="68"
          >
            <template #default="{ row }">
              <el-button
                type="danger"
                link
                :disabled="!!editing.original?.taskId && editing.lines.length === 1"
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
import { procurementMaxLength, purchaseOrderStatusLabels } from '@mes/contracts/procurement';
import { textLength } from '@mes/contracts/text';
import { textLimit } from '../../text-limit';
import { computed, ref, shallowRef } from 'vue';
import type {
  DocumentResultDto,
  PurchaseDetailDto,
  PurchaseDraftDto,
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
import PurchaseNumberInput from './PurchaseNumberInput.vue';
import PurchaseOrderAmountPreview from './PurchaseOrderAmountPreview.vue';
import {
  draftLine,
  orderDraftPayload,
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
const emit = defineEmits<{ saved: [id: string, created: boolean]; review: [] }>();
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
const visible = computed(() => Boolean(editing.value) && !reviewing.value);
const dirty = computed(() => Boolean(editing.value && draftSignature(editing.value) !== baseline));
function draftSignature(draft: EditingDraft): string {
  return JSON.stringify({ supplier: draft.supplier?.id, remark: draft.remark, lines: draft.lines });
}

function open(order?: PurchaseDetailDto): void {
  if (editing.value || submitting.value) return;
  editing.value = {
    original: order,
    supplier: order ? { id: order.supplierId, label: order.supplierName } : null,
    remark: order?.remark ?? '',
    lines: order?.lines.map((line) => draftLine(++nextKey, line)) ?? [draftLine(++nextKey)],
  };
  baseline = draftSignature(editing.value);
}

function addLine(): void {
  if (editing.value && !editing.value.original?.taskId && editing.value.lines.length < 100)
    editing.value.lines.push(draftLine(++nextKey));
}

function removeLine(key: number): void {
  if (editing.value) editing.value.lines = editing.value.lines.filter((line) => line.key !== key);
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
  if (textLength(draft.remark) > procurementMaxLength.orderRemark) {
    fieldError.value = `采购单备注最多填写 ${procurementMaxLength.orderRemark} 个字符。`;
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
  const created = !editing.value?.original;
  reset();
  emit('saved', id, created);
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
  visible,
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
