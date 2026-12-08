<template>
  <RouteDialog
    :model-value="visible"
    title="批量绑定单件刻码"
    width="min(860px, 75vw)"
    :before-close="requestClose"
    :show-close="!busy"
    :close-on-press-escape="!busy"
  >
    <div class="batch-binding-preview">
      <el-descriptions
        :column="2"
        border
      >
        <el-descriptions-item label="任务">{{ taskNo }}</el-descriptions-item>
        <el-descriptions-item label="追踪卡"
          ><strong>{{ current.cardNo }}</strong></el-descriptions-item
        >
        <el-descriptions-item label="登记人员">{{ personnelLabel }}</el-descriptions-item>
        <el-descriptions-item label="待绑量"
          ><strong>{{ remaining }}</strong></el-descriptions-item
        >
      </el-descriptions>
      <el-form
        class="range-form"
        label-position="top"
        @submit.prevent="applyEnd"
      >
        <el-form-item label="起始号">
          <el-input
            :model-value="start"
            disabled
          />
        </el-form-item>
        <el-form-item label="结束号">
          <el-input
            v-model="endText"
            inputmode="numeric"
            :maxlength="trackingItemMarkCodeMaxLength"
            :disabled="locked"
            :aria-invalid="Boolean(endError)"
            aria-describedby="batch-mark-end-feedback"
            @blur="normalizeEnd"
          />
          <el-text
            id="batch-mark-end-feedback"
            role="status"
            type="danger"
            size="small"
          >
            {{ endError }}
          </el-text>
        </el-form-item>
        <el-button
          native-type="submit"
          :disabled="locked || Boolean(endError) || !hasUnappliedEnd"
          >更新预览</el-button
        >
      </el-form>
      <div class="range-summary">
        <div role="status">
          共 <strong>{{ rangeLength.toString() }}</strong> 个，已选
          <strong>{{ selectedCount.toString() }}</strong> 个，已移除
          <strong>{{ excludedInRange.length }}</strong> 个
        </div>
        <el-button
          link
          type="primary"
          :disabled="locked || loading"
          @click="checkPreview(true)"
        >
          重新查重
        </el-button>
      </div>
      <InlineHint
        v-if="countError"
        tone="warning"
        >{{ countError }}</InlineHint
      >
      <InlineHint
        v-if="occupiedInSelection.length"
        tone="warning"
      >
        已选刻码中有 {{ occupiedInSelection.length }} 个已被占用，请移除后保存。
        <el-button
          link
          type="primary"
          :disabled="busy"
          @click="showOccupiedCode"
          >查看占用刻码</el-button
        >
      </InlineHint>
      <InlineHint
        v-if="conflict"
        tone="warning"
      >
        请重新核对追踪卡后保存。
        <el-button
          link
          type="primary"
          :loading="refreshing"
          :disabled="locked"
          @click="refreshCard"
        >
          核对当前卡
        </el-button>
      </InlineHint>
      <el-alert
        v-if="previewError"
        :title="previewError"
        type="error"
        :closable="false"
        show-icon
      />
      <template v-if="rows.length">
        <el-table
          :data="rows"
          row-key="code"
        >
          <el-table-column
            prop="code"
            label="单件刻码"
            min-width="290"
          />
          <el-table-column
            label="占用状态"
            min-width="130"
          >
            <template #default="{ row }">
              <el-tag
                v-if="row.occupied"
                type="danger"
                >已占用</el-tag
              >
              <span v-else-if="row.checked">可用</span>
              <span v-else>{{ loading ? '查重中' : '待查重' }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="本次绑定"
            min-width="100"
          >
            <template #default="{ row }">{{ row.excluded ? '已移除' : '已选' }}</template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="100"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                :disabled="locked"
                @click="toggle(row.code)"
              >
                {{ row.excluded ? '恢复' : '移除' }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <div
          v-if="hasPreviousPage || hasNextPage"
          class="range-pagination"
        >
          <el-button
            :disabled="!hasPreviousPage || busy"
            @click="movePage(-1)"
            >上一页</el-button
          >
          <el-button
            :disabled="!hasNextPage || busy"
            @click="movePage(1)"
            >下一页</el-button
          >
        </div>
      </template>
      <TrackingSubmissionNotice
        :message="failure"
        :unconfirmed="unconfirmed"
        :retryable="retryable"
        :conflict="conflict"
        :busy="busy"
        allow-discard
        @retry="retrySave"
        @discard="requestClose"
      />
    </div>
    <template #footer>
      <el-button
        :disabled="busy"
        @click="requestClose"
        >取消</el-button
      >
      <el-button
        v-if="unconfirmed"
        :disabled="busy"
        @click="$emit('inspect-records')"
        >查看绑定记录</el-button
      >
      <el-button
        v-else
        type="primary"
        :loading="mutation.submitting.value || preparing"
        :disabled="!canSave"
        @click="save"
        >确认绑定 {{ selectedCount.toString() }} 个刻码</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  trackingItemMarkAvailabilityBatchSize,
  trackingItemMarkCodeMaxLength,
} from '@mes/contracts/production';
import { computed, ref, shallowRef, watch } from 'vue';
import type { SaveTrackingItemMarksDto } from '../../../api/generated/api.schemas';
import {
  checkProductionTrackingItemMarkAvailability,
  getProductionTrackingCard,
  saveProductionTrackingItemMarks,
} from '../../../api/generated/production-tracking';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  invalidTrackingItemMarkCode,
  isValidTrackingItemMarkCode,
  newTrackingMarkChange,
  normalizeTrackingItemMarkCode,
} from './tracking-item-mark-code';
import { canUseTrackingCard } from './tracking-presentation';
import {
  showTrackingReadError,
  useTrackingCloseGuard,
  type TrackingCardItem,
} from './tracking-requests';
import { useTrackingSubmission } from './use-tracking-submission';

const props = defineProps<{
  card: TrackingCardItem;
  taskNo: string;
  start: string;
  personnelId: string;
  trayId?: string;
  personnelLabel: string;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
const emit = defineEmits<{
  close: [];
  saved: [lastCode: string, count: number];
  'inspect-records': [];
}>();
const current = shallowRef(props.card);
const remaining = computed(() =>
  Math.max(0, current.value.quantity - current.value.activeItemMarkCount),
);
const rangeStart = BigInt(props.start);
const maxCode = 10n ** BigInt(trackingItemMarkCodeMaxLength) - 1n;
const candidateEnd = rangeStart + BigInt(remaining.value) - 1n;
const initialEnd = (candidateEnd <= maxCode ? candidateEnd : maxCode).toString();
const endText = ref(initialEnd);
const appliedEnd = ref(initialEnd);
const rangeEnd = computed(() => BigInt(appliedEnd.value));
const rangeLength = computed(() => rangeEnd.value - rangeStart + 1n);
const pageSize = 10n;
const offset = ref(0n);
const excluded = ref(new Set<string>());
const occupied = ref(new Set<string>());
const checked = ref(new Set<string>());
const previewError = ref('');
const loading = ref(false);
const preparing = ref(false);
const refreshing = ref(false);
const closing = ref(false);
const endError = computed(() => {
  const input = normalizeTrackingItemMarkCode(endText.value);
  if (!isValidTrackingItemMarkCode(input)) return invalidTrackingItemMarkCode;
  return BigInt(input) < rangeStart ? '结束号须大于或等于起始号。' : '';
});
const inRange = (code: string) => BigInt(code) >= rangeStart && BigInt(code) <= rangeEnd.value;
const excludedInRange = computed(() => [...excluded.value].filter(inRange));
const selectedCount = computed(() => rangeLength.value - BigInt(excludedInRange.value.length));
const occupiedInSelection = computed(() =>
  [...occupied.value].filter((code) => inRange(code) && !excluded.value.has(code)),
);
const hasUnappliedEnd = computed(
  () => normalizeTrackingItemMarkCode(endText.value) !== appliedEnd.value,
);
const hasPreviousPage = computed(() => offset.value > 0n);
const hasNextPage = computed(() => offset.value + pageSize < rangeLength.value);

function exceedsRequestSize(): boolean {
  let digits = 0n;
  for (let lower = rangeStart, width = props.start.length; lower <= rangeEnd.value; width++) {
    const next = 10n ** BigInt(width);
    const upper = rangeEnd.value < next ? rangeEnd.value : next - 1n;
    digits += (upper - lower + 1n) * BigInt(width);
    lower = next;
  }
  for (const code of excludedInRange.value) digits -= BigInt(code.length);
  const bodyLength = JSON.stringify(createPayload()).length;
  const rowLength = JSON.stringify(newTrackingMarkChange(current.value, '')).length;
  return (
    BigInt(bodyLength) + selectedCount.value * BigInt(rowLength + 1) + digits - 1n >
    20n * 1024n * 1024n
  );
}
const countError = computed(() => {
  if (!canUseTrackingCard(current.value)) return '本卡状态已变化，请重新查询。';
  if (selectedCount.value > BigInt(remaining.value))
    return `已选数量超过本卡待绑量 ${remaining.value} 件，请移除部分刻码或缩短范围。`;
  if (selectedCount.value > 0n && exceedsRequestSize())
    return '本次选择超过接口提交上限，请缩短范围。';
  return '';
});
function codesFrom(start: bigint, end: bigint): string[] {
  const codes: string[] = [];
  for (let value = start; value <= end; value++) codes.push(value.toString());
  return codes;
}
const pageCodes = computed(() => {
  const start = rangeStart + offset.value;
  const max = start + pageSize - 1n;
  return codesFrom(start, max < rangeEnd.value ? max : rangeEnd.value);
});
const previewCodes = computed(() =>
  rangeLength.value <= BigInt(trackingItemMarkAvailabilityBatchSize)
    ? codesFrom(rangeStart, rangeEnd.value)
    : pageCodes.value,
);
const rows = computed(() =>
  pageCodes.value.map((code) => ({
    code,
    excluded: excluded.value.has(code),
    occupied: occupied.value.has(code),
    checked: checked.value.has(code),
  })),
);
const mutation = useTrackingSubmission<
  Awaited<ReturnType<typeof saveProductionTrackingItemMarks>>['data']
>(props.scope, (data) => data.changedCount > 0);
const { failure, unconfirmed, retryable, conflict } = mutation;
const busy = computed(() => preparing.value || refreshing.value || mutation.submitting.value);
const locked = computed(() => busy.value || unconfirmed.value || closing.value);
const canSave = computed(
  () =>
    !locked.value &&
    !conflict.value &&
    !loading.value &&
    !endError.value &&
    !hasUnappliedEnd.value &&
    !countError.value &&
    !occupiedInSelection.value.length &&
    selectedCount.value > 0n,
);
const dirty = computed(() => endText.value !== initialEnd || excluded.value.size > 0);
useTrackingCloseGuard('production-workbench', () =>
  busy.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
);

const previewReads = useLatestReadRequest(() => (loading.value = false));
const prepareReads = useLatestReadRequest(() => (preparing.value = false));
const cardReads = useLatestReadRequest(() => (refreshing.value = false));
function normalizeEnd(): void {
  endText.value = normalizeTrackingItemMarkCode(endText.value);
}
function applyEnd(): void {
  if (locked.value) return;
  normalizeEnd();
  if (endError.value || endText.value === appliedEnd.value) return;
  appliedEnd.value = endText.value;
  offset.value = 0n;
}
function toggle(code: string): void {
  if (locked.value) return;
  if (excluded.value.has(code)) excluded.value.delete(code);
  else excluded.value.add(code);
}
function movePage(direction: -1 | 1): void {
  if (busy.value || (direction === -1 ? !hasPreviousPage.value : !hasNextPage.value)) return;
  offset.value += BigInt(direction) * pageSize;
}
function showOccupiedCode(): void {
  const [code] = occupiedInSelection.value;
  if (!code || busy.value) return;
  offset.value = ((BigInt(code) - rangeStart) / pageSize) * pageSize;
}

async function checkCodes(
  codes: string[],
  read: { signal: AbortSignal; isCurrent: () => boolean },
): Promise<boolean> {
  const { data } = await checkProductionTrackingItemMarkAvailability(
    { markCodes: codes },
    { signal: read.signal, skipErrorHandling: true },
  );
  if (!read.isCurrent()) return false;
  const results = new Map(data.items.map(({ markCode, available }) => [markCode, available]));
  if (results.size !== codes.length || codes.some((code) => !results.has(code)))
    throw new Error('查重结果不完整。');
  for (const code of codes) {
    if (results.get(code)) occupied.value.delete(code);
    else occupied.value.add(code);
    checked.value.add(code);
  }
  return true;
}
async function checkPreview(refreshKnown = false): Promise<void> {
  if (!props.visible || !props.scope.isCurrent() || !previewReads.isActive() || locked.value)
    return;
  const preview = previewCodes.value;
  const read = previewReads.begin(
    () => props.visible && props.scope.isCurrent() && previewCodes.value === preview,
  );
  loading.value = true;
  previewError.value = '';
  try {
    const codes = refreshKnown ? [...new Set([...preview, ...occupiedInSelection.value])] : preview;
    for (const code of codes) checked.value.delete(code);
    for (let index = 0; index < codes.length; index += trackingItemMarkAvailabilityBatchSize) {
      const chunk = codes.slice(index, index + trackingItemMarkAvailabilityBatchSize);
      if (!(await checkCodes(chunk, read))) return;
    }
  } catch (cause) {
    if (read.isCurrent()) {
      previewError.value = '未能核对号码占用情况，可重试。';
      showTrackingReadError(cause, props.scope);
    }
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}
watch(
  [previewCodes, () => props.visible],
  ([, visible]) => {
    if (visible) void checkPreview();
    else {
      previewReads.invalidate();
      prepareReads.invalidate();
      cardReads.invalidate();
    }
  },
  { immediate: true },
);

let pendingLastCode = '';
function createPayload(): SaveTrackingItemMarksDto {
  return { personnelId: props.personnelId, trayId: props.trayId, changes: [] };
}
async function save(): Promise<void> {
  if (!canSave.value || !props.visible || !props.scope.isCurrent() || !prepareReads.isActive())
    return;
  previewReads.invalidate();
  const read = prepareReads.begin(() => props.visible && props.scope.isCurrent());
  preparing.value = true;
  previewError.value = '';
  const payload = createPayload();
  let chunk: string[] = [];
  try {
    for (let value = rangeStart; value <= rangeEnd.value; value++) {
      const code = value.toString();
      if (excluded.value.has(code)) continue;
      payload.changes.push(newTrackingMarkChange(current.value, code));
      pendingLastCode = code;
      chunk.push(code);
      if (chunk.length === trackingItemMarkAvailabilityBatchSize) {
        if (!(await checkCodes(chunk, read)) || occupiedInSelection.value.length) return;
        chunk = [];
      }
    }
    if (chunk.length && !(await checkCodes(chunk, read))) return;
    if (!read.isCurrent() || occupiedInSelection.value.length) return;
  } catch (cause) {
    if (read.isCurrent()) {
      previewError.value = '查重未完成，请重试。';
      showTrackingReadError(cause, props.scope);
    }
    return;
  } finally {
    if (read.isCurrent()) preparing.value = false;
  }
  const taskId = current.value.taskId;
  const result = await mutation.submit((options) =>
    saveProductionTrackingItemMarks(taskId, payload, options),
  );
  if (result) emit('saved', pendingLastCode, result.changedCount);
}

async function retrySave(): Promise<void> {
  const result = await mutation.retry();
  if (result) emit('saved', pendingLastCode, result.changedCount);
}
async function refreshCard(): Promise<void> {
  if (!props.visible || !props.scope.isCurrent() || !cardReads.isActive()) return;
  const read = cardReads.begin(() => props.visible && props.scope.isCurrent());
  refreshing.value = true;
  try {
    const { data } = await getProductionTrackingCard(props.card.id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (!read.isCurrent()) return;
    current.value = data;
    mutation.reset();
  } catch (cause) {
    if (read.isCurrent()) showTrackingReadError(cause, props.scope);
  } finally {
    if (read.isCurrent()) refreshing.value = false;
  }
}
async function requestClose(): Promise<void> {
  if (busy.value || closing.value) return;
  closing.value = true;
  try {
    if (await mutation.confirmDiscard(dirty.value)) emit('close');
  } finally {
    closing.value = false;
  }
}
</script>

<style scoped>
.batch-binding-preview {
  display: grid;
  gap: 12px;
}
.range-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr)) auto;
  gap: 12px;
  align-items: start;
}
.range-form .el-form-item {
  margin-bottom: 0;
}
.range-form .el-button {
  align-self: start;
  margin-top: 30px;
}
.range-summary,
.range-pagination {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.range-summary {
  justify-content: space-between;
}
.range-pagination {
  justify-content: flex-end;
}
.range-pagination .el-button {
  margin-left: 0;
}
</style>
