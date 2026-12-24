<template>
  <div class="mark-workspace">
    <form
      class="row-tools"
      @submit.prevent="search"
    >
      <el-input
        v-model="keyword"
        placeholder="搜索实际单件刻码"
        clearable
        aria-label="搜索实际单件刻码"
        @clear="search"
      />
      <el-input
        v-model="cardNo"
        placeholder="筛选追踪卡号"
        clearable
        aria-label="筛选追踪卡号"
        @clear="search"
      />
      <el-select
        v-model="status"
        clearable
        placeholder="全部状态"
        aria-label="状态"
        @change="search"
      >
        <el-option
          v-for="value in editableStatuses"
          :key="value"
          :value="value"
          :label="workspaceStatusLabels[value]"
        />
      </el-select>
      <el-button native-type="submit">查询</el-button>
      <el-button
        :disabled="editLocked || reviewOpen"
        @click="emit('reset')"
        >重置</el-button
      >
      <el-button @click="refreshWorkspace">刷新</el-button>
    </form>
    <el-alert
      v-if="failed"
      type="error"
      title="刻码记录未加载，请刷新重试"
      :closable="false"
      show-icon
    />
    <el-table
      v-loading="loading"
      :data="rows"
      row-key="id"
      border
      empty-text="暂无匹配记录"
    >
      <el-table-column
        label="追踪卡号"
        min-width="165"
      >
        <template #default="{ row }">
          <el-button
            type="primary"
            link
            @click="emit('card', row.cardId)"
            >{{ row.cardNo }}</el-button
          >
          <div
            v-if="!taskId"
            class="secondary"
          >
            {{ row.taskNo }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="编码"
        min-width="150"
      >
        <template #default="{ row }">
          <template v-if="canEditRow(row)">
            <WorkspaceMarkCodeInput
              :id="'grid-' + row.id"
              :model-value="drafts.get(row.id)?.input ?? row.markCode"
              :label="`${row.cardNo} 编码`"
              :disabled="editLocked || Boolean(drafts.get(row.id)?.transfer)"
              :feedback="fields.get(row.id)"
              @update:model-value="edit(row, $event)"
              @blur="normalizeDraft(row)"
              @retry="retry(drafts.get(row.id)?.input ?? '')"
            />
            <el-text
              v-if="drafts.get(row.id)?.transfer"
              size="small"
              >待换绑到 {{ drafts.get(row.id)?.transfer?.cardNo }}</el-text
            >
            <el-text
              v-if="draftIsStale(row)"
              type="warning"
              size="small"
            >
              当前记录为 {{ row.markCode }}，版本已变化。
              <el-button
                v-if="!drafts.get(row.id)?.transfer"
                link
                type="primary"
                :disabled="editLocked"
                @click="rebase(row)"
                >核对并沿用输入</el-button
              >
            </el-text>
          </template>
          <span v-else>{{ row.markCode }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="状态"
        width="85"
        ><template #default="{ row }">
          <el-tag :type="itemMarkStatus(row.status).type">{{
            row.status === 'active'
              ? workspaceStatusLabels.active
              : itemMarkStatus(row.status).label
          }}</el-tag>
        </template></el-table-column
      >
      <el-table-column
        label="绑定登记人"
        min-width="108"
        ><template #default="{ row }">{{ row.personnelName }}</template></el-table-column
      >
      <el-table-column
        label="绑定时间"
        min-width="155"
        ><template #default="{ row }">{{ trackingTime(row.createdAt) }}</template></el-table-column
      >
      <el-table-column
        label="操作"
        min-width="210"
        fixed="right"
      >
        <template #default="{ row }">
          <div class="row-actions">
            <el-button
              v-if="drafts.get(row.id)?.transfer"
              link
              :disabled="editLocked"
              @click="discard(row)"
              >撤回换绑</el-button
            >
            <template v-else-if="row.status === 'scrapped' && row.scrapAbnormalityId">
              <el-button
                link
                type="primary"
                :disabled="editLocked || reviewOpen"
                @click="emit('scrap', row, false)"
                >查看报废登记</el-button
              >
              <el-button
                v-if="canOperate && !row.hasLaterCompletedVisit"
                link
                type="primary"
                :disabled="editLocked || reviewOpen"
                @click="emit('scrap', row, true)"
                >更正报废</el-button
              >
            </template>
            <el-button
              v-else-if="canStageTransfer(row)"
              link
              type="primary"
              :disabled="editLocked || !transferSlots"
              @click="stageTransfer(row)"
              >换绑到当前卡</el-button
            >
            <el-button
              link
              type="primary"
              :disabled="locked || reviewOpen"
              @click="selectedHistoryMark = row"
              >查看变更记录</el-button
            >
          </div>
        </template>
      </el-table-column>
    </el-table>
    <PaginationFooter
      :total="total"
      :current-page="page"
      :page-size="pageSize"
      :disabled="loading"
      compact
      @page-change="changePage"
      @update:page-size="changePageSize"
    />
    <section
      v-if="activeDrafts.length || unconfirmed"
      class="save-bar"
      aria-label="刻码更改"
    >
      <div class="save-bar-main">
        <div
          class="save-summary"
          role="status"
        >
          <strong>待保存 {{ activeDrafts.length }} 处</strong>
          <span
            v-if="issues"
            class="issue-count"
            >{{ issues }} 处需处理</span
          >
          <span v-else-if="checking">正在查重…</span>
        </div>
        <div class="save-actions">
          <el-button
            link
            type="primary"
            :disabled="busy"
            @click="reviewOpen = true"
            >查看更改</el-button
          >
          <label
            v-if="activeDrafts.length"
            class="reason"
          >
            <span>更改原因</span>
            <el-input
              v-model="reason"
              :disabled="editLocked"
              v-bind="textLimit(workOrderMaxLength.reason)"
              aria-label="更改原因"
              aria-required="true"
              placeholder="必填"
            />
          </label>
          <el-button
            type="primary"
            :loading="busy"
            :disabled="!canSave"
            @click="save"
            >保存更改</el-button
          >
        </div>
      </div>
      <div
        v-if="!personnelId && !editLocked"
        class="save-note"
      >
        保存前请<el-button
          link
          type="primary"
          @click="emit('choosePersonnel')"
          >选择登记人员</el-button
        >
      </div>
      <el-text
        v-if="validationError"
        type="danger"
        role="status"
        >{{ validationError }}</el-text
      >
      <TrackingSubmissionNotice
        :message="failure"
        :unconfirmed="unconfirmed"
        :retryable="retryable"
        :conflict="conflict"
        :busy="busy"
        allow-discard
        can-refresh
        @retry="retrySave"
        @discard="discardSubmission"
        @refresh="refreshAfterConflict"
      />
    </section>
    <TrackingItemMarkHistoryDrawer
      v-if="historyMark"
      :mark="historyMark"
      :scope="scope"
      :visible="visible"
      @close="selectedHistoryMark = undefined"
    />
    <RouteDialog
      v-if="reviewOpen"
      :model-value="visible"
      title="待保存的更改"
      width="min(640px, 75vw)"
      @update:model-value="reviewOpen = false"
    >
      <div class="review-list">
        <div
          v-for="draft in activeDrafts"
          :key="draft.original.id"
          class="review-row"
        >
          <div class="review-identity">
            <strong>{{ draft.original.cardNo }}</strong>
            <span>原码 {{ draft.original.markCode }}</span>
            <span v-if="draft.transfer">待换绑到 {{ draft.transfer.cardNo }}</span>
          </div>
          <WorkspaceMarkCodeInput
            :id="'review-' + draft.original.id"
            :label="draft.original.cardNo + ' 待保存编码'"
            :model-value="draft.input"
            :disabled="editLocked || Boolean(draft.transfer)"
            :feedback="fields.get(draft.original.id)"
            @update:model-value="edit(draft.original, $event)"
            @blur="normalizeDraft(draft.original)"
            @retry="retry(draft.input)"
          />
          <el-button
            link
            :disabled="editLocked"
            @click="discard(draft.original)"
            >撤回改动</el-button
          >
        </div>
      </div>
      <template #footer>
        <el-button
          :disabled="editLocked"
          @click="discardDrafts"
          >放弃更改</el-button
        >
        <el-button @click="reviewOpen = false">返回表格</el-button>
      </template>
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { isMarkQueryTooLong, isScanTooLong } from './tracking-scan';
import { textLimit } from '../../../text-limit';
import {
  workOrderMaxLength,
  trackingItemMarkAvailabilityBatchSize,
} from '@mes/contracts/production';
import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowReactive, shallowRef, watch } from 'vue';
import type {
  SaveTrackingItemMarksDto,
  TrackingItemMarkChangeDto,
} from '../../../api/generated/api.schemas';
import {
  checkProductionTrackingItemMarkAvailability,
  listProductionTrackingItemMarks,
  saveProductionTrackingItemMarks,
} from '../../../api/generated/production-tracking';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { RouteMessageBox } from '../../../utils/route-message-box';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingItemMarkHistoryDrawer from './TrackingItemMarkHistoryDrawer.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import WorkspaceMarkCodeInput from './WorkspaceMarkCodeInput.vue';
import {
  isValidTrackingItemMarkCode,
  newTrackingMarkChange,
  normalizeTrackingItemMarkCode,
} from './tracking-item-mark-code';
import { itemMarkStatus, trackingTime } from './tracking-presentation';
import {
  lastTrackingChange,
  showTrackingReadError,
  useTrackingCloseGuard,
  type TrackingCardItem,
  type TrackingItemMark,
} from './tracking-requests';
import { useTrackingRecords } from './use-tracking-records';
import { useTrackingSubmission } from './use-tracking-submission';
import {
  useWorkspaceMarkValidation,
  type WorkspaceMarkDraft,
} from './use-workspace-mark-validation';

const props = defineProps<{
  taskId: string | null;
  personnelId: string | null;
  card: TrackingCardItem | null;
  canOperate: boolean;
  canBind: boolean;
  visible: boolean;
  scope: WorkOrderPageScope;
  locked: boolean;
}>();
const emit = defineEmits<{
  reset: [];
  card: [id: string];
  choosePersonnel: [];
  refreshCard: [];
  scrap: [mark: TrackingItemMark, editable: boolean];
}>();
const editableStatuses = ['active', 'scrapped'] as const;
const workspaceStatusLabels = { active: '正常', scrapped: '已报废' } as const;
const keyword = ref('');
const cardNo = ref('');
const status = ref<'active' | 'scrapped' | ''>('');
const filters = shallowRef({
  keyword: '',
  cardNo: '',
  status: 'occupied' as 'active' | 'scrapped' | 'occupied',
});
const { rows, total, page, pageSize, loading, failed, refresh, changePage, changePageSize } =
  useTrackingRecords({
    scope: props.scope,
    resetOnSourceChange: true,
    visible: () => props.visible,
    sourceKey: () => props.taskId ?? 'all',
    fetchPage: (page, pageSize, signal) =>
      listProductionTrackingItemMarks(
        {
          page,
          pageSize,
          taskId: props.taskId ?? undefined,
          status: filters.value.status,
          keyword: filters.value.keyword || undefined,
          cardNo: filters.value.cardNo || undefined,
        },
        { signal, skipErrorHandling: true },
      ),
  });
const selectedHistoryMark = shallowRef<TrackingItemMark>();
const historyMark = computed(() => {
  const mark = selectedHistoryMark.value;
  return mark && (rows.value.find(({ id }) => id === mark.id) ?? mark);
});
const drafts = shallowReactive(new Map<string, WorkspaceMarkDraft>());
const latest = shallowReactive(new Map<string, TrackingItemMark>());
const activeDrafts = computed(() => [...drafts.values()]);
const reason = ref('');
const validationError = ref('');
const reviewOpen = ref(false);
const sourceReading = ref(false);
const checkReads = useLatestReadRequest(() => (sourceReading.value = false));
const mutation = useTrackingSubmission<
  Awaited<ReturnType<typeof saveProductionTrackingItemMarks>>['data']
>(props.scope, (result) => result.changedCount > 0);
const { failure, unconfirmed, retryable, conflict } = mutation;
const busy = computed(() => mutation.submitting.value || sourceReading.value);
const editLocked = computed(() => props.locked || busy.value || unconfirmed.value);
useTrackingCloseGuard('production-workbench', () =>
  busy.value ? 'saving' : drafts.size || unconfirmed.value ? 'dirty' : 'clean',
);

function search(): void {
  if (isMarkQueryTooLong(keyword.value) || isScanTooLong(cardNo.value)) return;
  cardNo.value = normalizeTrackingCardNo(cardNo.value);
  filters.value = {
    keyword: normalizeTrackingItemMarkCode(keyword.value),
    cardNo: cardNo.value,
    status: status.value || 'occupied',
  };
  changePage(1);
}
function resetFilters(): void {
  keyword.value = '';
  cardNo.value = '';
  status.value = '';
  filters.value = { keyword: '', cardNo: '', status: 'occupied' };
  // 有记录任务时，由父级清空任务触发第一页查询。
  if (!props.taskId) changePage(1);
}
function filterCard(code: string): void {
  if (isScanTooLong(code)) return;
  cardNo.value = normalizeTrackingCardNo(code);
  filters.value = { ...filters.value, cardNo: cardNo.value };
  changePage(1);
}
watch(rows, (items) => {
  for (const item of items) if (drafts.has(item.id)) latest.set(item.id, item);
});
watch(
  () => props.taskId,
  () => {
    selectedHistoryMark.value = undefined;
    drafts.clear();
    latest.clear();
    reason.value = validationError.value = '';
    mutation.reset();
  },
);
watch(
  () => props.visible,
  (visible) => {
    if (!visible) checkReads.invalidate();
  },
);
watch(
  () => drafts.size,
  (count) => {
    if (!count) reviewOpen.value = false;
  },
);

function canEditRow(row: TrackingItemMark): boolean {
  return (
    props.canOperate &&
    Boolean(props.taskId && row.taskId === props.taskId) &&
    row.status !== 'cancelled'
  );
}
function draftIsStale(row: TrackingItemMark): boolean {
  const original = drafts.get(row.id)?.original;
  return Boolean(
    original &&
    (original.version !== row.version ||
      original.cardVersion !== row.cardVersion ||
      original.markCode !== row.markCode ||
      original.canClear !== row.canClear),
  );
}
function discard(row: TrackingItemMark): void {
  if (editLocked.value) return;
  drafts.delete(row.id);
  latest.delete(row.id);
  if (!drafts.size) reason.value = '';
  validationError.value = '';
}
function edit(row: TrackingItemMark, input: string): void {
  if (editLocked.value || !canEditRow(row)) return;
  const existing = drafts.get(row.id);
  if (existing?.transfer) return;
  const original = existing?.original ?? row;
  const basis = latest.get(row.id) ?? row;
  if (input === original.markCode && !draftIsStale(basis)) {
    discard(row);
    return;
  }
  if (!existing) latest.set(row.id, row);
  drafts.set(row.id, { original, input });
  validationError.value = '';
}
function normalizeDraft(row: TrackingItemMark): void {
  const draft = drafts.get(row.id);
  if (draft && !draft.transfer) edit(row, normalizeTrackingItemMarkCode(draft.input));
}
function rebase(row: TrackingItemMark): void {
  const draft = drafts.get(row.id);
  if (!draft || draft.transfer || editLocked.value || !canEditRow(row)) return;
  latest.set(row.id, row);
  if (normalizeTrackingItemMarkCode(draft.input) === row.markCode) discard(row);
  else drafts.set(row.id, { ...draft, original: row });
  validationError.value = '';
}
const transferSlots = computed(() => {
  const card = props.card;
  if (!card) return 0;
  const count = activeDrafts.value.filter(({ transfer }) => transfer?.id === card.id).length;
  return Math.max(0, card.quantity - card.activeItemMarkCount - count);
});
function canStageTransfer(row: TrackingItemMark): boolean {
  return Boolean(
    props.card &&
    props.canBind &&
    canEditRow(row) &&
    row.canClear &&
    isValidTrackingItemMarkCode(row.markCode) &&
    !drafts.has(row.id) &&
    row.cardId !== props.card.id,
  );
}
function stageTransfer(row: TrackingItemMark): void {
  const target = props.card;
  if (!target || editLocked.value || !canStageTransfer(row) || !transferSlots.value) return;
  latest.set(row.id, row);
  drafts.set(row.id, { original: row, input: row.markCode, transfer: target });
  validationError.value = '';
}

function draftIssue({ original, input, transfer }: WorkspaceMarkDraft): string {
  const row = latest.get(original.id);
  if (row && draftIsStale(row)) return '当前记录已变化，请核对后再保存。';
  if (
    transfer &&
    props.card?.id === transfer.id &&
    (!props.canBind || props.card.version !== transfer.version)
  )
    return '目标卡已变化，请撤回后重新选择。';
  if (!transfer && normalizeTrackingItemMarkCode(input) === original.markCode)
    return '刻码未变化。';
  return '';
}
const {
  fields,
  issues,
  checking,
  retry,
  refresh: refreshChecks,
} = useWorkspaceMarkValidation(
  activeDrafts,
  () => props.visible && props.scope.isCurrent(),
  draftIssue,
);
const canSave = computed(
  () =>
    Boolean(props.taskId && props.personnelId && reason.value.trim()) &&
    activeDrafts.value.length > 0 &&
    !editLocked.value &&
    !loading.value &&
    !reviewOpen.value &&
    !conflict.value &&
    !issues.value &&
    !checking.value,
);
function refreshWorkspace(): void {
  refreshChecks();
  void refresh();
}
watch(lastTrackingChange, (change) => {
  if (change && (!props.taskId || props.taskId === change.taskId)) refreshWorkspace();
});

async function confirmDiscardDrafts(): Promise<boolean> {
  if (busy.value || unconfirmed.value) return false;
  if (!drafts.size) return true;
  const canDiscard = await RouteMessageBox.confirm('继续会放弃未保存的刻码更改。', '放弃刻码更改', {
    type: 'warning',
    confirmButtonText: '放弃',
    cancelButtonText: '保留',
  }).then(
    () => true,
    () => false,
  );
  return canDiscard && props.scope.isCurrent() && props.visible && !busy.value;
}
async function discardDrafts(): Promise<void> {
  if (editLocked.value || !(await confirmDiscardDrafts())) return;
  drafts.clear();
  latest.clear();
  reason.value = validationError.value = '';
  mutation.reset();
}
async function discardSubmission(): Promise<void> {
  if (!(await mutation.confirmDiscard(false))) return;
  mutation.reset();
  refreshWorkspace();
}
function refreshAfterConflict(): void {
  mutation.reset();
  refreshWorkspace();
  if (props.card) emit('refreshCard');
}

function payloadChanges(): TrackingItemMarkChangeDto[] {
  const changes: TrackingItemMarkChangeDto[] = [];
  for (const { original, input, transfer } of drafts.values()) {
    changes.push({
      cardId: original.cardId,
      cardVersion: original.cardVersion,
      markId: original.id,
      previousMarkCode: original.markCode,
      version: original.version,
      markCode: transfer ? null : normalizeTrackingItemMarkCode(input) || null,
    });
    if (transfer) changes.push(newTrackingMarkChange(transfer, original.markCode));
  }
  return changes;
}

async function save(): Promise<void> {
  const { taskId, personnelId } = props;
  if (
    !taskId ||
    !personnelId ||
    !canSave.value ||
    !props.visible ||
    !props.scope.isCurrent() ||
    !checkReads.isActive()
  )
    return;
  validationError.value = '';
  const payload: SaveTrackingItemMarksDto = {
    personnelId,
    reason: reason.value.trim(),
    changes: payloadChanges(),
  };
  const releasing = new Set(payload.changes.map(({ previousMarkCode }) => previousMarkCode));
  const check = payload.changes.flatMap(({ markCode }) =>
    markCode && !releasing.has(markCode) ? [markCode] : [],
  );
  const read = checkReads.begin(() => props.scope.isCurrent() && props.visible);
  sourceReading.value = true;
  try {
    for (let start = 0; start < check.length; start += trackingItemMarkAvailabilityBatchSize) {
      const markCodes = check.slice(start, start + trackingItemMarkAvailabilityBatchSize);
      const { data } = await checkProductionTrackingItemMarkAvailability(
        { markCodes },
        { signal: read.signal, skipErrorHandling: true },
      );
      if (!read.isCurrent()) return;
      const occupied = data.items.find(({ available }) => !available);
      if (occupied) {
        validationError.value = `刻码 ${occupied.markCode} 已占用。`;
        refreshChecks();
        return;
      }
    }
  } catch (cause) {
    if (read.isCurrent()) {
      validationError.value = '刻码查重未完成，请重试。';
      showTrackingReadError(cause, props.scope);
    }
    return;
  } finally {
    if (read.isCurrent()) sourceReading.value = false;
  }
  if (!read.isCurrent()) return;
  accept(
    await mutation.submit((options) => saveProductionTrackingItemMarks(taskId, payload, options)),
    taskId,
  );
}
function accept(result: { changedCount: number } | undefined, id: string): void {
  if (!result) return;
  const count = drafts.size;
  drafts.clear();
  latest.clear();
  reason.value = '';
  reviewOpen.value = false;
  if (props.visible) ElMessage.success(`已保存 ${count} 处更改`);
  lastTrackingChange.value = { taskId: id };
}
async function retrySave(): Promise<void> {
  const { taskId } = props;
  if (taskId) accept(await mutation.retry(), taskId);
}
defineExpose({
  confirmDiscardDrafts,
  resetFilters,
  filterCard,
  isEditing: computed(() => reviewOpen.value || busy.value || unconfirmed.value),
  reload: refreshWorkspace,
});
</script>

<style scoped>
.mark-workspace {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.row-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.row-tools .el-input {
  width: 210px;
}
.row-tools .el-select {
  width: 128px;
}
.row-tools .el-button + .el-button {
  margin-left: 0;
}
.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
}
.row-actions .el-button + .el-button {
  margin-left: 0;
}
.save-bar {
  position: sticky;
  bottom: 8px;
  z-index: 5;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
}
.save-bar-main,
.save-summary,
.save-actions,
.reason,
.save-note {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.save-bar-main {
  justify-content: space-between;
}
.save-summary,
.save-note,
.reason,
.review-identity span {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.save-summary strong {
  font-size: 14px;
  color: var(--el-text-color-primary);
}
.issue-count {
  color: var(--el-color-danger);
}
.save-actions {
  margin-inline-start: auto;
}
.reason .el-input {
  width: clamp(95px, 12vw, 160px);
}
.save-note {
  margin-block-start: 5px;
  gap: 2px;
}
.save-bar :deep(.el-button + .el-button) {
  margin-left: 0;
}
.review-row {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) minmax(130px, 1fr) auto;
  align-items: start;
  gap: 12px;
  padding: 10px 0;
}
.review-row + .review-row {
  border-top: 1px solid var(--el-border-color-lighter);
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.review-identity {
  display: grid;
  gap: 4px;
  overflow-wrap: anywhere;
}
@media (max-width: 800px) {
  .review-row {
    grid-template-columns: 1fr auto;
  }
  .review-identity {
    grid-column: 1/-1;
  }
}
</style>
