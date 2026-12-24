<template>
  <div class="code-binding-panel">
    <section class="binding-section">
      <div class="setup-fields">
        <div class="field">
          <label for="binding-task">当前任务</label>
          <TrackingCandidatePicker
            id="binding-task"
            ref="taskSelect"
            :model-value="taskId"
            kind="task"
            :scope="scope"
            :known-label="taskLabel"
            :disabled="locked"
            active-tasks-only
            @update:model-value="changeTask"
          />
        </div>
        <div
          ref="personnelField"
          class="field"
        >
          <label for="binding-personnel">登记人员</label>
          <TrackingCandidatePicker
            id="binding-personnel"
            ref="personnelSelect"
            v-model="personnelId"
            kind="personnel"
            :scope="scope"
            :disabled="locked || !canOperate"
            search-placeholder="请选择现场人员"
            @selected="personnelLabel = $event?.label ?? ''"
          />
        </div>
        <el-button
          :loading="
            locationLoading || contextLoading || taskSelect?.loading || personnelSelect?.loading
          "
          :disabled="locked"
          @click="refreshSetup"
          >刷新任务与人员</el-button
        >
      </div>
      <el-alert
        v-if="locationError || contextError"
        :title="locationError || contextError"
        type="error"
        :closable="false"
        show-icon
      />
      <el-alert
        v-if="personnelSelect?.failed"
        title="登记人员加载失败，请刷新重试"
        type="error"
        :closable="false"
        show-icon
      />
      <div
        v-if="context"
        class="task-summary"
      >
        <strong>{{ context.task.taskNo }}</strong>
        <span>{{
          [context.task.productCode, context.task.productName].filter(Boolean).join(' / ')
        }}</span>
        <el-tag :type="taskStatusMeta(context.task.status).type">{{
          taskStatusMeta(context.task.status).label
        }}</el-tag>
      </div>
      <InlineHint
        v-if="bindingHint"
        tone="warning"
        >{{ bindingHint }}</InlineHint
      >
      <form
        class="binding-fields"
        @submit.prevent="lookupCard()"
      >
        <div class="field card-input-field">
          <div class="lookup-label">
            <label for="binding-card">{{ trayMode ? '烤盘编号' : '追踪卡号' }}</label>
            <!-- 暂时隐藏扫烤盘，保留追踪卡操作。
            <el-checkbox
              v-model="trayMode"
              :disabled="locked || locationPending"
              @change="clearLookup"
              >扫烤盘</el-checkbox
            >
            -->
          </div>
          <div class="input-actions">
            <el-input
              id="binding-card"
              ref="cardInput"
              v-model="cardNo"
              :disabled="locked || locationPending || !taskId"
              :placeholder="
                trayMode ? '扫描烤盘二维码或输入 p-序号' : '输入完整追踪卡号或短码，仅查卡'
              "
              clearable
              @input="cardInputChanged"
              @compositionstart="composing = true"
              @compositionend="composing = false"
              @blur="normalizeCardNo"
            />
            <el-button
              native-type="submit"
              :loading="cardLoading"
              :disabled="locked || locationPending || !taskId || !cardNo.trim()"
              >查询卡</el-button
            >
          </div>
        </div>
        <div class="field mark-code-field">
          <label for="binding-mark-code">单件刻码起始号</label>
          <el-input
            id="binding-mark-code"
            ref="markInput"
            v-model="markCode"
            :disabled="locked || locationPending || !canOperate"
            :aria-invalid="Boolean(markCodeIssue) || codeAvailable === false"
            aria-describedby="binding-mark-code-feedback"
            aria-required="true"
            placeholder="绑定后自动递增，可修改，整页刷新留空"
            inputmode="numeric"
            @blur="normalizeMarkCode"
            @keydown.enter.prevent="bind()"
          />
          <div
            id="binding-mark-code-feedback"
            class="mark-code-feedback"
          >
            <el-text
              role="status"
              size="small"
              :type="availabilityTone"
              >{{ markCodeIssue || availabilityMessage }}</el-text
            >
            <el-button
              v-if="availabilityFailed"
              link
              type="primary"
              size="small"
              :disabled="locked"
              @click="retryCodeCheck"
              >重新查重</el-button
            >
          </div>
        </div>
        <div
          v-if="canOperate"
          class="binding-actions"
        >
          <el-button
            type="primary"
            :loading="submitting"
            :disabled="
              !canBind || locked || cardLoading || !validCode || codeAvailable === false || conflict
            "
            @click="bind()"
            >绑定单件刻码</el-button
          >
          <el-button
            type="primary"
            plain
            :disabled="!canBind || locked || cardLoading || !validCode || conflict"
            @click="openBatch"
            >批量预览</el-button
          >
        </div>
      </form>
      <div class="code-preview">
        <span>完整追溯码预览</span><strong>{{ fullCode }}</strong>
      </div>
      <TrackingSubmissionNotice
        :message="failure"
        :unconfirmed="unconfirmed"
        :retryable="retryable"
        :conflict="conflict"
        :busy="submitting"
        allow-discard
        can-refresh
        @retry="bind(true)"
        @discard="discardBinding"
        @refresh="refreshBinding"
      />
      <p
        v-if="unconfirmed"
        class="binding-note"
      >
        原提交刻码 <strong>{{ normalizedCode }}</strong
        >。重试沿用原卡、刻码、登记人员和请求，确认成功后再递增。
      </p>
      <InlineHint
        v-if="batchTarget && !batchVisible"
        tone="warning"
      >
        批量绑定结果待核对，已保留本次提交。
        <el-button
          link
          type="primary"
          :disabled="Boolean(detailId) || printerSettings"
          @click="batchVisible = true"
          >返回批量绑定</el-button
        >
      </InlineHint>
      <el-text
        v-if="resultLabel"
        type="success"
        role="status"
        >{{ resultLabel }}</el-text
      >
      <el-alert
        v-if="cardError"
        :title="cardError"
        type="error"
        :closable="false"
        show-icon
      />
      <template v-if="currentCard">
        <el-descriptions
          :column="4"
          border
        >
          <el-descriptions-item
            label="当前卡"
            :span="2"
          >
            <el-space wrap>
              <el-button
                link
                type="primary"
                :disabled="bindingBusy || batchVisible || Boolean(detailId)"
                @click="openDetail(currentCard.id)"
                >{{ currentCard.cardNo }}</el-button
              >
              <el-button
                v-if="canAdjust && taskReady && canUseTrackingCard(currentCard)"
                link
                type="primary"
                :disabled="locked || cardLoading || Boolean(cardError)"
                @click="openQuantityAdjustment"
                >调整盘量</el-button
              >
            </el-space>
          </el-descriptions-item>
          <el-descriptions-item
            label="卡状态"
            :span="2"
            ><el-tag :type="trackingCardStatus(currentCard).type">{{
              trackingCardStatus(currentCard).label
            }}</el-tag></el-descriptions-item
          >
          <el-descriptions-item label="卡剩余量"
            ><strong>{{
              trackingQuantity(currentCard.quantity, currentCard.unit)
            }}</strong></el-descriptions-item
          >
          <el-descriptions-item label="有效绑定量"
            ><strong>{{ currentCard.activeItemMarkCount }}</strong></el-descriptions-item
          >
          <el-descriptions-item label="待绑量">
            <strong :class="{ 'pending-quantity': remaining > 0 }">
              {{ remaining }}
            </strong>
          </el-descriptions-item>
          <el-descriptions-item label="已报废编码">{{
            currentCard.scrappedItemMarkCount
          }}</el-descriptions-item>
          <el-descriptions-item
            label="当前站点"
            :span="4"
            >{{ currentCard.currentStepName || '尚未到站' }}</el-descriptions-item
          >
        </el-descriptions>
        <InlineHint
          v-if="cardBlockedReason"
          tone="warning"
          >{{ cardBlockedReason }}</InlineHint
        >
      </template>
      <p class="binding-note">
        {{
          trayMode
            ? '扫盘查询当前绑定的追踪卡，核对后绑定刻码。'
            : '扫码或手填追踪卡号，核对后绑定。'
        }}
      </p>
    </section>
    <section class="binding-section">
      <h2>单件刻码记录</h2>
      <p class="binding-note">
        选择记录任务可查询该任务的刻码。清空记录任务后，可用实际刻码查询全部任务。
      </p>
      <div class="field record-task-field">
        <label for="binding-record-task">记录任务</label>
        <TrackingCandidatePicker
          id="binding-record-task"
          :model-value="recordTaskId"
          kind="task"
          :scope="scope"
          :known-label="recordTaskLabel"
          :disabled="locationLoading || Boolean(scrapTarget) || workspace?.isEditing"
          @update:model-value="changeRecordTask"
        />
      </div>
      <TrackingItemMarkWorkspace
        ref="workspace"
        :task-id="recordTaskId"
        :personnel-id="personnelId"
        :card="recordTaskId === taskId ? (currentCard ?? null) : null"
        :can-operate="canOperate"
        :can-bind="eligibleBindingCard"
        :visible="active"
        :scope="scope"
        :locked="locationPending || bindingBusy || Boolean(batchTarget || detailId || scrapTarget)"
        @card="openDetail"
        @reset="resetRecordFilters"
        @choose-personnel="choosePersonnel"
        @refresh-card="refreshCard"
        @scrap="openScrap"
      />
    </section>
    <TrackingBatchItemMarkDialog
      v-if="batchTarget"
      :card="batchTarget.card"
      :task-no="context?.task.taskNo ?? ''"
      :start="batchTarget.start"
      :scope="scope"
      :visible="active && batchVisible"
      :personnel-id="batchTarget.personnelId"
      :tray-id="batchTarget.trayId"
      :personnel-label="personnelLabel"
      @close="closeBatchPreview"
      @saved="batchSaved"
      @inspect-records="inspectBatchRecords"
    />
    <TrackingCardDetailDialog
      v-if="detailId"
      :key="detailId"
      :card-id="detailId"
      :scope="scope"
      :visible="active"
      :workbench="context"
      :can-correct-scrap="canOperate"
      route-name="production-workbench"
      @close="detailId = undefined"
      @settings="printerSettings = true"
    />
    <TrackingScrapCorrectionDialog
      v-if="scrapTarget"
      :target="scrapTarget"
      :can-operate="canOperate"
      :scope="scope"
      :visible="active"
      route-name="production-workbench"
      @close="scrapTarget = undefined"
    />
    <LabelPrinterSettingsDialog
      :visible="active && printerSettings"
      @update:visible="printerSettings = $event"
    />
  </div>
</template>

<script setup lang="ts">
import { isScanTooLong } from './tracking-scan';
import { trackingPermissions, workbenchPermissions } from '@mes/contracts/production';
import {
  isCanonicalTrackingCardNo,
  normalizeTrackingCardNo,
} from '@mes/utils/tracking-card-barcode';
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { listBakingTrays } from '../../../api/generated/production-baking-trays';
import {
  checkProductionTrackingItemMarkAvailability,
  getProductionTrackingCard,
  getProductionTrackingWorkbench,
  listProductionTrackingCards,
  saveProductionTrackingItemMarks,
} from '../../../api/generated/production-tracking';
import InlineHint from '../../../components/InlineHint.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import LabelPrinterSettingsDialog from '../../../devices/label-printer/LabelPrinterSettingsDialog.vue';
import { useActivePageSerialScan } from '../../../devices/serial-scanner/use-active-page-serial-scan';
import { useAuthStore } from '../../../stores/auth';
import { taskStatusMeta } from '../tasks/task-presentation';
import TrackingBatchItemMarkDialog from './TrackingBatchItemMarkDialog.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingCardDetailDialog from './TrackingCardDetailDialog.vue';
import TrackingItemMarkWorkspace from './TrackingItemMarkWorkspace.vue';
import TrackingScrapCorrectionDialog from './TrackingScrapCorrectionDialog.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  invalidTrackingItemMarkCode,
  isValidTrackingItemMarkCode,
  newTrackingMarkChange,
  nextTrackingItemMarkCode,
  normalizeTrackingItemMarkCode,
} from './tracking-item-mark-code';
import {
  canUseTrackingCard,
  trackingCardStatus,
  trackingQuantity,
  trackingTaskLabel,
} from './tracking-presentation';
import {
  lastTrackingChange,
  trackingIdPattern,
  useTrackingCloseGuard,
  useTrackingPageScope,
  type TrackingCardItem,
  type TrackingItemMark,
  type TrackingWorkbench,
} from './tracking-requests';
import type { TrackingScrapTarget } from './use-tracking-scrap-correction';
import { useTrackingSubmission } from './use-tracking-submission';
import { useTrackingWorkbench } from './use-tracking-workbench';

defineOptions({ name: 'ProductionCodeBindingPanel' });
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { scope, active } = useTrackingPageScope('production-workbench', workbenchPermissions.view);
const onBindingRoute = computed(
  () => route.name === 'production-workbench' && route.params.panel === 'code-binding',
);
const locationTaskId = computed(() => {
  const id = route.query.taskId ?? route.query.batchId;
  return typeof id === 'string' && trackingIdPattern.test(id) ? id : null;
});
const locationCardNo = computed(() =>
  typeof route.query.cardNo === 'string' ? route.query.cardNo : '',
);
const locationKey = computed(() => JSON.stringify([locationTaskId.value, locationCardNo.value]));
const handledLocation = ref('');
const locationLoading = ref(false);
const locationError = ref('');
const locationAttempt = ref(0);
const locationReads = useLatestReadRequest(() => (locationLoading.value = false));
const locationPending = computed(
  () =>
    onBindingRoute.value &&
    Boolean(locationTaskId.value) &&
    locationKey.value !== handledLocation.value,
);
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const canAdjust = computed(
  () =>
    auth.hasPermission(trackingPermissions.manage) && auth.hasPermission(trackingPermissions.view),
);
const taskId = ref<string | null>(null);
const recordTaskId = ref<string | null>(null);
const linkedTask = shallowRef<{ id: string; label: string }>();
const personnelId = ref<string | null>(null);
const personnelLabel = ref('');
const {
  context,
  loading: contextLoading,
  error: contextError,
  refresh: refreshContext,
  taskLabel,
  applyContext,
} = useTrackingWorkbench(taskId, scope);
const recordTaskLabel = computed(() => {
  if (recordTaskId.value === taskId.value && taskLabel.value) return taskLabel.value;
  if (linkedTask.value?.id === recordTaskId.value) return linkedTask.value.label;
  return undefined;
});
function isActiveBatchTask(task: TrackingWorkbench['task']): boolean {
  return task.taskType === 'mass_production' && task.status === 'doing';
}
const bindingHint = computed(() => {
  const task = context.value?.task;
  if (!task || task.id !== taskId.value || contextLoading.value || contextError.value) return '';
  return isActiveBatchTask(task)
    ? ''
    : '请选择执行中的批量任务继续绑定。已有刻码可在下方按任务查询。';
});
const taskReady = computed(() =>
  Boolean(
    context.value &&
    !locationPending.value &&
    !contextLoading.value &&
    !contextError.value &&
    context.value.task.id === taskId.value &&
    isActiveBatchTask(context.value.task),
  ),
);
const cardNo = ref('');
const trayMode = ref(false);
const matchedTrayId = ref<string>();
const cardLoading = ref(false);
const cardError = ref('');
const composing = ref(false);
const manualCardDraft = ref(false);
const cardInput = useTemplateRef<{ focus: () => void }>('cardInput');
const markInput = useTemplateRef<{ focus: () => void }>('markInput');
const personnelField = useTemplateRef<HTMLElement>('personnelField');
const taskSelect = useTemplateRef<InstanceType<typeof TrackingCandidatePicker>>('taskSelect');
const personnelSelect =
  useTemplateRef<InstanceType<typeof TrackingCandidatePicker>>('personnelSelect');
const currentCard = shallowRef<TrackingCardItem>();
const markCode = ref('');
const markBaseline = ref('');
const resultLabel = ref('');
const normalizedCode = computed(() => normalizeTrackingItemMarkCode(markCode.value));
const validCode = computed(() => isValidTrackingItemMarkCode(normalizedCode.value));
const markCodeIssue = computed(() =>
  normalizedCode.value && !validCode.value ? invalidTrackingItemMarkCode : '',
);
const fullCode = computed(() => {
  const code =
    currentCard.value?.cardNo || (trayMode.value ? '' : normalizeTrackingCardNo(cardNo.value));
  return code && validCode.value ? `${code}-${normalizedCode.value}` : '—';
});
const remaining = computed(() =>
  currentCard.value
    ? Math.max(0, currentCard.value.quantity - currentCard.value.activeItemMarkCount)
    : 0,
);
const eligibleBindingCard = computed(() =>
  Boolean(
    canOperate.value &&
    taskReady.value &&
    !cardLoading.value &&
    !cardError.value &&
    currentCard.value &&
    currentCard.value.taskId === taskId.value &&
    (trayMode.value
      ? cardNo.value === `p-${matchedTrayId.value}`
      : currentCard.value.cardNo === normalizeTrackingCardNo(cardNo.value)) &&
    canUseTrackingCard(currentCard.value) &&
    remaining.value,
  ),
);
const canBind = computed(() => eligibleBindingCard.value && Boolean(personnelId.value));
const cardBlockedReason = computed(() => {
  if (!currentCard.value) return '';
  if (!canUseTrackingCard(currentCard.value)) return '本卡已停止办理，不能绑定单件刻码。';
  if (!remaining.value) return '本卡已绑满，请输入下一张追踪卡。';
  return '';
});
const batchTarget = shallowRef<{
  card: TrackingCardItem;
  start: string;
  personnelId: string;
  trayId?: string;
}>();
const batchVisible = ref(false);
const detailId = ref<string>();
const scrapTarget = shallowRef<TrackingScrapTarget>();
const printerSettings = ref(false);
const workspace = useTemplateRef<InstanceType<typeof TrackingItemMarkWorkspace>>('workspace');
const mutation = useTrackingSubmission<
  Awaited<ReturnType<typeof saveProductionTrackingItemMarks>>['data']
>(scope, (result) => result.changedCount === 1);
const { submitting, failure, unconfirmed, retryable, conflict } = mutation;
const bindingBusy = computed(() => submitting.value || unconfirmed.value);
const locked = computed(
  () =>
    bindingBusy.value ||
    Boolean(
      batchTarget.value || detailId.value || scrapTarget.value || workspace.value?.isEditing,
    ) ||
    printerSettings.value,
);
useTrackingCloseGuard('production-workbench', () =>
  submitting.value
    ? 'saving'
    : unconfirmed.value ||
        markCode.value !== markBaseline.value ||
        (!currentCard.value && cardNo.value.trim())
      ? 'dirty'
      : 'clean',
);

const reads = useLatestReadRequest(() => (cardLoading.value = false));
function normalizeCardNo(): void {
  if (!bindingBusy.value)
    cardNo.value = trayMode.value ? cardNo.value.trim() : normalizeTrackingCardNo(cardNo.value);
}
function normalizeMarkCode(): void {
  if (!bindingBusy.value) markCode.value = normalizedCode.value;
}
function cardInputChanged(): void {
  matchedTrayId.value = undefined;
  manualCardDraft.value = Boolean(cardNo.value.trim());
  reads.invalidate();
  currentCard.value = undefined;
  cardError.value = '';
  resultLabel.value = '';
  mutation.reset();
}

function clearLookup(): void {
  cardNo.value = '';
  cardInputChanged();
}
function setTask(id: string | null): void {
  taskId.value = id;
  clearLookup();
}
async function confirmRecordTaskChange(id: string | null): Promise<boolean> {
  const previous = recordTaskId.value;
  if (!active.value || workspace.value?.isEditing) return false;
  if (id !== previous && workspace.value && !(await workspace.value.confirmDiscardDrafts()))
    return false;
  return (
    active.value &&
    scope.isCurrent() &&
    !workspace.value?.isEditing &&
    recordTaskId.value === previous
  );
}
async function changeTask(id: string | null): Promise<void> {
  if (id === taskId.value || locked.value || !active.value) return;
  if (!(await confirmRecordTaskChange(id)) || locked.value) return;
  handledLocation.value = locationKey.value;
  locationError.value = '';
  locationReads.invalidate();
  setTask(id);
  recordTaskId.value = id;
}
async function changeRecordTask(id: string | null): Promise<void> {
  if (scrapTarget.value || id === recordTaskId.value || !(await confirmRecordTaskChange(id)))
    return;
  recordTaskId.value = id;
}

async function resetRecordFilters(): Promise<void> {
  if (locationPending.value || scrapTarget.value || !(await confirmRecordTaskChange(null))) return;
  workspace.value?.resetFilters();
  recordTaskId.value = null;
}

async function lookupCard(scanned?: string): Promise<void> {
  const id = taskId.value;
  if (
    !id ||
    !active.value ||
    !scope.isCurrent() ||
    locationPending.value ||
    locked.value ||
    composing.value ||
    !reads.isActive()
  )
    return;
  const input = scanned ?? cardNo.value;
  if (isScanTooLong(input)) {
    if (scanned) clearLookup();
    return;
  }
  const code = trayMode.value ? input.trim() : normalizeTrackingCardNo(input);
  if (!code) return;
  manualCardDraft.value = false;
  cardNo.value = code;
  currentCard.value = undefined;
  matchedTrayId.value = undefined;
  cardError.value = '';
  resultLabel.value = '';
  if (!trayMode.value && !isCanonicalTrackingCardNo(code)) {
    reads.invalidate();
    cardError.value = '请输入完整追踪卡号或短码。';
    return;
  }
  const read = reads.begin(() => scope.isCurrent() && taskId.value === id && cardNo.value === code);
  cardLoading.value = true;
  try {
    const options = { signal: read.signal, skipErrorHandling: true };
    let targetCardNo = code;
    let trayId: string | undefined;
    if (trayMode.value) {
      if (!/^p-[1-9][0-9]{0,19}$/.test(code)) {
        cardError.value = '请输入烤盘标签上的完整盘号，如 p-1。';
        return;
      }
      const { data } = await listBakingTrays({ keyword: code, page: 1, pageSize: 1 }, options);
      if (!read.isCurrent()) return;
      const tray = data.items[0];
      if (tray?.trayNo !== code) {
        cardError.value = '该烤盘未登记。';
        return;
      }
      if (!tray.cardNo) {
        cardError.value = '该烤盘当前未绑定追踪卡。';
        return;
      }
      trayId = tray.id;
      targetCardNo = tray.cardNo;
    }
    const { data } = await listProductionTrackingCards(
      { taskId: id, cardNo: targetCardNo, page: 1, pageSize: 1 },
      options,
    );
    if (!read.isCurrent()) return;
    const card = data.items.find((item) => item.cardNo === targetCardNo);
    if (!card) {
      cardError.value = trayMode.value
        ? '该烤盘绑定的追踪卡不属于当前任务。'
        : '当前任务没有这张追踪卡，请核对完整卡号。';
      return;
    }
    currentCard.value = card;
    matchedTrayId.value = trayId;
    if (canOperate.value && canUseTrackingCard(card)) void nextTick(() => markInput.value?.focus());
  } catch (cause) {
    if (!read.isCurrent()) return;
    cardError.value = '追踪卡未加载，请重新查询。';
    scope.showReadError(cause);
  } finally {
    if (read.isCurrent()) cardLoading.value = false;
  }
}

async function refreshCard(): Promise<TrackingCardItem | undefined> {
  const card = currentCard.value;
  if (!card || !active.value || !scope.isCurrent() || !reads.isActive()) return;
  const read = reads.begin(
    () => scope.isCurrent() && currentCard.value?.id === card.id && taskId.value === card.taskId,
  );
  cardLoading.value = true;
  cardError.value = '';
  try {
    const { data } = await getProductionTrackingCard(card.id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (read.isCurrent()) {
      currentCard.value = data;
      return data;
    }
  } catch (cause) {
    if (read.isCurrent()) {
      cardError.value = '追踪卡未刷新，请重新查询核对。';
      scope.showReadError(cause);
    }
  } finally {
    if (read.isCurrent()) cardLoading.value = false;
  }
}
function refreshSetup(): void {
  void taskSelect.value?.refresh();
  void personnelSelect.value?.refresh();
  if (locationPending.value) {
    locationAttempt.value += 1;
    return;
  }
  void refreshContext();
  if (trayMode.value && cardNo.value.trim()) void lookupCard();
  else void refreshCard();
}
function choosePersonnel(): void {
  personnelSelect.value?.focus();
  personnelField.value?.scrollIntoView({ block: 'center' });
}

const codeAvailable = ref<boolean>();
const availabilityLoading = ref(false);
const availabilityFailed = ref(false);
const availabilityReads = useLatestReadRequest(() => (availabilityLoading.value = false));
const availabilityMessage = computed(() => {
  if (availabilityLoading.value) return '正在核对占用情况…';
  if (availabilityFailed.value) return '查重未完成，提交时会再次核对。';
  if (codeAvailable.value === false) return '该刻码已占用。';
  if (codeAvailable.value === true) return '当前未占用。';
  return '';
});
const availabilityTone = computed(() => {
  if (markCodeIssue.value || codeAvailable.value === false) return 'danger';
  if (availabilityFailed.value) return 'warning';
  if (codeAvailable.value) return 'success';
  return 'info';
});
function retryCodeCheck(): void {
  markInput.value?.focus();
  void checkAvailability();
}
async function checkAvailability(): Promise<void> {
  if (
    !validCode.value ||
    !active.value ||
    !scope.isCurrent() ||
    locked.value ||
    !availabilityReads.isActive()
  )
    return;
  const code = normalizedCode.value;
  const read = availabilityReads.begin(
    () => active.value && scope.isCurrent() && normalizedCode.value === code,
  );
  availabilityLoading.value = true;
  availabilityFailed.value = false;
  try {
    const { data } = await checkProductionTrackingItemMarkAvailability(
      { markCodes: [code] },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    const result = data.items.find((item) => item.markCode === code);
    if (result) codeAvailable.value = result.available;
    else availabilityFailed.value = true;
  } catch {
    if (read.isCurrent()) availabilityFailed.value = true;
  } finally {
    if (read.isCurrent()) availabilityLoading.value = false;
  }
}
watch([normalizedCode, active, locked], ([, isActive, isLocked], _previous, onCleanup) => {
  availabilityReads.invalidate();
  codeAvailable.value = undefined;
  availabilityFailed.value = false;
  if (!isActive || isLocked || !validCode.value) return;
  const timer = window.setTimeout(() => void checkAvailability(), 250);
  onCleanup(() => window.clearTimeout(timer));
});

let boundCode = '';
async function bind(retrying = false): Promise<void> {
  if (
    !active.value ||
    !scope.isCurrent() ||
    cardLoading.value ||
    (!retrying &&
      (locked.value || !canBind.value || !validCode.value || codeAvailable.value === false))
  )
    return;
  const id = taskId.value;
  const person = personnelId.value;
  const card = currentCard.value;
  if (!id || !person || !card) return;
  if (!retrying) boundCode = normalizedCode.value;
  const payload = {
    personnelId: person,
    trayId: matchedTrayId.value,
    changes: [newTrackingMarkChange(card, boundCode)],
  };
  const result = retrying
    ? await mutation.retry()
    : await mutation.submit((options) => saveProductionTrackingItemMarks(id, payload, options));
  if (result) acceptBinding(boundCode, result.changedCount, card);
}

function acceptBinding(lastCode: string, count: number, card: TrackingCardItem): void {
  markCode.value = nextTrackingItemMarkCode(lastCode);
  markBaseline.value = markCode.value;
  resultLabel.value = `${card.cardNo} 已绑定 ${count} 件。`;
  const estimated =
    currentCard.value?.id === card.id &&
    currentCard.value.activeItemMarkCount + count >= currentCard.value.quantity;
  if (estimated) {
    reads.invalidate();
    currentCard.value = undefined;
    cardNo.value = '';
    matchedTrayId.value = undefined;
    if (active.value) void nextTick(() => cardInput.value?.focus());
  } else if (active.value) {
    void nextTick(() => markInput.value?.focus());
  }
  lastTrackingChange.value = { taskId: card.taskId, cardId: card.id };
}
async function discardBinding(): Promise<void> {
  if (await mutation.confirmDiscard(false)) {
    mutation.reset();
    void refreshCard();
  }
}
async function refreshBinding(): Promise<void> {
  if (await refreshCard()) mutation.reset();
}

function openBatch(): void {
  if (
    !canBind.value ||
    locked.value ||
    !currentCard.value ||
    !personnelId.value ||
    !validCode.value
  )
    return;
  normalizeMarkCode();
  batchTarget.value = {
    trayId: matchedTrayId.value,
    card: currentCard.value,
    start: normalizedCode.value,
    personnelId: personnelId.value,
  };
  batchVisible.value = true;
}
function closeBatchPreview(): void {
  batchVisible.value = false;
  batchTarget.value = undefined;
}
async function inspectBatchRecords(): Promise<void> {
  batchVisible.value = false;
  const id = batchTarget.value?.card.taskId;
  if (id && id !== recordTaskId.value) await changeRecordTask(id);
  else workspace.value?.reload();
}
function batchSaved(code: string, count: number): void {
  const card = batchTarget.value?.card;
  closeBatchPreview();
  if (card) acceptBinding(code, count, card);
}
function openDetail(id: string): void {
  if (
    !bindingBusy.value &&
    !batchVisible.value &&
    !detailId.value &&
    !scrapTarget.value &&
    !printerSettings.value
  )
    detailId.value = id;
}
function openScrap(mark: TrackingItemMark, editable: boolean): void {
  if (
    locked.value ||
    !active.value ||
    !scope.isCurrent() ||
    mark.status !== 'scrapped' ||
    !mark.scrapAbnormalityId ||
    (editable && !canOperate.value)
  )
    return;
  scrapTarget.value = {
    cardId: mark.cardId,
    cardNo: mark.cardNo,
    abnormalityId: mark.scrapAbnormalityId,
    itemMarkId: mark.id,
    editable,
  };
}
function openQuantityAdjustment(): void {
  if (!currentCard.value || !canAdjust.value) return;
  void router.push({
    name: 'production-tracking',
    query: { taskId: currentCard.value.taskId, cardId: currentCard.value.id, action: 'adjust' },
  });
}

watch(
  [active, onBindingRoute, locationKey, locked, locationAttempt],
  async (_target, _previous, onCleanup) => {
    locationError.value = '';
    if (!active.value || !onBindingRoute.value || !scope.isCurrent() || locked.value) return;
    const id = locationTaskId.value;
    const code = locationCardNo.value;
    const target = locationKey.value;
    if (target === handledLocation.value) return;
    if (!id) {
      handledLocation.value = target;
      if (code) {
        trayMode.value = false;
        void lookupCard(code);
      }
      return;
    }

    const read = locationReads.begin(
      () =>
        active.value &&
        onBindingRoute.value &&
        scope.isCurrent() &&
        !locked.value &&
        locationKey.value === target,
    );
    onCleanup(locationReads.invalidate);
    locationLoading.value = true;
    let loaded: TrackingWorkbench;
    try {
      const { data } = await getProductionTrackingWorkbench(
        id,
        { includeSummary: false },
        { signal: read.signal, skipErrorHandling: true },
      );
      loaded = data;
    } catch (cause) {
      if (read.isCurrent()) {
        locationError.value = '链接中的任务未加载，请刷新任务与人员重试，或重新选择当前任务。';
        scope.showReadError(cause);
      }
      return;
    } finally {
      if (read.isCurrent()) locationLoading.value = false;
    }
    if (!read.isCurrent()) return;

    const confirmed = await confirmRecordTaskChange(id);
    if (!read.isCurrent()) return;
    handledLocation.value = target;
    if (!confirmed) return;
    recordTaskId.value = id;
    linkedTask.value = { id, label: trackingTaskLabel(loaded.task) };
    if (isActiveBatchTask(loaded.task)) {
      if (id !== taskId.value) setTask(id);
      applyContext(loaded);
      if (code) {
        trayMode.value = false;
        void lookupCard(code);
      }
    } else {
      if (taskId.value !== null) setTask(null);
      if (code) {
        await nextTick();
        if (read.isCurrent()) workspace.value?.filterCard(code);
      }
    }
  },
  { immediate: true },
);
let needsRefresh = false;
watch(lastTrackingChange, (change) => {
  if (
    !change ||
    change.taskId !== taskId.value ||
    (change.cardId && change.cardId !== currentCard.value?.id)
  )
    return;
  if (active.value) void refreshCard();
  else needsRefresh = true;
});
watch(active, (value) => {
  if (value && needsRefresh) {
    needsRefresh = false;
    void refreshCard();
  } else if (!value && cardLoading.value && currentCard.value) needsRefresh = true;
});
useActivePageSerialScan(
  () =>
    active.value &&
    onBindingRoute.value &&
    scope.isCurrent() &&
    Boolean(taskId.value) &&
    !locationPending.value &&
    !locked.value &&
    !cardLoading.value &&
    !composing.value &&
    !manualCardDraft.value,
  [taskId, personnelId, trayMode],
  (code) => lookupCard(code),
);
</script>

<style scoped>
.code-binding-panel {
  display: grid;
  gap: 16px;
}
.binding-section {
  display: grid;
  gap: 16px;
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
  container-type: inline-size;
}
.binding-section h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.setup-fields,
.binding-fields {
  display: grid;
  grid-template-columns: minmax(300px, 1.5fr) minmax(200px, 1fr) auto;
  align-items: end;
  gap: 16px;
}
.binding-fields {
  align-items: stretch;
  row-gap: 0;
}
.binding-fields > .field {
  display: grid;
  grid-template-rows: subgrid;
  grid-row: 1 / span 2;
}
.binding-fields > .mark-code-field {
  grid-row: 1 / span 3;
}
.binding-actions {
  display: flex;
  gap: 8px;
  grid-row: 2;
  align-self: start;
}
.binding-actions .el-button {
  margin-left: 0;
}
.field {
  min-width: 0;
}
.field > label {
  display: block;
  margin-bottom: 8px;
  font-size: 14px;
  color: var(--el-text-color-regular);
}
.lookup-label {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  font-size: 14px;
  color: var(--el-text-color-regular);
}
.lookup-label .el-checkbox {
  height: auto;
}
.field .el-select {
  width: 100%;
}
.record-task-field {
  max-width: 420px;
}
.input-actions {
  display: flex;
  gap: 8px;
}
.input-actions .el-input {
  min-width: 0;
}
.mark-code-feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
}
.mark-code-feedback .el-text:not(:empty) {
  margin-top: 4px;
}
.task-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.pending-quantity {
  color: var(--el-color-warning-dark-2);
}
.code-preview {
  display: grid;
  gap: 8px;
}
.code-preview > span,
.binding-note {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.code-preview > strong {
  color: var(--el-text-color-primary);
  font-size: 18px;
  overflow-wrap: anywhere;
}
.binding-note {
  margin: 0;
  line-height: 1.7;
}
.setup-fields > .el-button {
  justify-self: start;
}
@container (max-width: 760px) {
  .setup-fields,
  .binding-fields {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 12px;
  }
  .binding-fields > .field {
    display: block;
    grid-row: auto;
  }
  .binding-actions {
    grid-row: auto;
    flex-wrap: wrap;
  }
}
</style>
