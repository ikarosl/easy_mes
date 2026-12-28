<template>
  <div class="workbench-page">
    <section
      class="context-bar"
      :aria-busy="contextLoading"
    >
      <div class="context-field">
        <label
          class="field-label"
          for="workbench-task"
          >当前任务</label
        >
        <TrackingCandidatePicker
          id="workbench-task"
          :model-value="taskId"
          kind="task"
          :scope="scope"
          :disabled="setupLocked"
          :known-label="taskLabel"
          active-tasks-only
          @update:model-value="changeTask"
        />
      </div>
      <div class="context-field">
        <div class="field-label step-heading">
          <label for="workbench-step">当前工作工序</label>
          <WorkbenchStepSopPreview
            v-if="taskReady && taskId && selectedStep?.sopFiles.length"
            :key="selectedStep.id"
            :task-id="taskId"
            :step-id="selectedStep.id"
            :files="selectedStep.sopFiles"
            :scope="scope"
          />
        </div>
        <el-select
          id="workbench-step"
          v-model="stepId"
          @change="clearTaskLink"
          :disabled="!context || contextLoading || setupLocked"
          :placeholder="context ? '选择任务工序' : '请先选择任务'"
        >
          <el-option
            v-for="step in selectableSteps"
            :key="step.id"
            :label="step.stepOrder + '. ' + step.stepName + (step.enabled ? '' : '（仅限已到站）')"
            :value="step.id"
          />
        </el-select>
      </div>
      <div class="context-plan">
        <div>
          <span>订单数量</span>
          <strong>{{
            context ? trackingQuantity(context.task.plannedQuantity, context.task.unit) : '—'
          }}</strong>
          <el-tag
            v-if="context"
            size="small"
            :type="taskStatusMeta(context.task.status).type"
            >{{ taskStatusMeta(context.task.status).label }}</el-tag
          >
        </div>
        <el-button
          :icon="Refresh"
          :loading="contextLoading"
          :disabled="creating || scanning || savingVisit || refreshingVisit || !taskId"
          :type="contextError ? 'danger' : undefined"
          text
          circle
          aria-label="刷新任务和工序信息"
          :title="contextError || '刷新任务和工序信息'"
          @click="refreshSetup"
        />
      </div>
    </section>
    <el-alert
      v-if="context?.task.status === 'draft'"
      title="任务草稿尚未下达，请在生产任务中下达并开工。"
      type="info"
      :closable="false"
    />
    <el-alert
      v-else-if="context?.task.taskType === 'research'"
      title="研发任务不使用工序追踪卡，请在生产任务中办理。"
      type="info"
      :closable="false"
    />
    <el-alert
      v-else-if="context && context.task.status !== 'doing'"
      title="当前任务尚未开工或已经结束，请先在生产任务中核对状态。"
      type="warning"
      show-icon
      :closable="false"
    />

    <div class="work-grid">
      <section
        class="scan-card"
        aria-label="扫码到站"
      >
        <div class="scan-body">
          <form
            class="scan-form"
            @submit.prevent="scan()"
          >
            <div class="scan-field">
              <label
                class="field-label"
                for="workbench-leader"
                >登记组长</label
              >
              <TrackingCandidatePicker
                id="workbench-leader"
                :model-value="leaderId"
                kind="personnel"
                category="leader"
                size="large"
                :title="leaderLabel || undefined"
                :scope="scope"
                :known-label="leaderLabel"
                search-placeholder="请选择组长"
                :disabled="setupLocked || (!canOperate && !canManage)"
                @selected="leader = $event?.person ?? null"
              />
            </div>
            <div class="scan-field">
              <div class="scan-mode">
                <label
                  class="field-label"
                  for="workbench-code"
                  >{{ trayMode ? '烤盘编号' : '工序追踪卡编号' }}</label
                >
                <!-- 暂时隐藏扫烤盘，保留追踪卡操作。
                <el-checkbox
                  v-model="trayMode"
                  size="small"
                  :disabled="setupLocked"
                  @change="
                    scanText = '';
                    cardInputChanged();
                  "
                  >扫烤盘</el-checkbox
                >
                -->
              </div>
              <div class="input-group">
                <el-input
                  id="workbench-code"
                  ref="scanInput"
                  v-model="scanText"
                  size="large"
                  :disabled="!canScan || setupLocked"
                  :placeholder="trayMode ? '扫描烤盘二维码或输入 p-序号' : '扫描追踪卡或输入追踪码'"
                  clearable
                  @input="cardInputChanged"
                  @compositionstart="composing = true"
                  @compositionend="composing = false"
                  @blur="normalizeScanText"
                >
                  <template #prefix
                    ><el-icon><FullScreen /></el-icon
                  ></template>
                </el-input>
                <el-popover
                  v-if="active && (scanUnknown || scanConflict)"
                  trigger="click"
                  placement="top"
                  :width="300"
                >
                  <template #reference>
                    <el-button
                      size="large"
                      type="primary"
                      >核对扫码</el-button
                    >
                  </template>
                  <TrackingSubmissionNotice
                    :message="scanFailure"
                    :unconfirmed="scanUnknown"
                    :retryable="scanRetryable"
                    :conflict="scanConflict"
                    :busy="scanning"
                    allow-discard
                    can-refresh
                    @retry="recoverScan"
                    @discard="discardScan"
                    @refresh="refreshScan"
                  />
                </el-popover>
                <el-button
                  v-else
                  native-type="submit"
                  size="large"
                  type="primary"
                  :loading="scanning"
                  :disabled="!canScan || setupLocked || !scanText.trim()"
                >
                  扫码到站
                </el-button>
              </div>
            </div>
          </form>
          <el-text
            v-if="scanFailure && !scanUnknown && !scanConflict"
            type="danger"
            role="alert"
            >{{ scanFailure }}</el-text
          >
          <div class="batch-tools">
            <div
              v-if="
                canManage &&
                canOperate &&
                (stepReady || createUnknown || createConflict || printRecovery)
              "
              class="create-card-bar"
            >
              <form
                class="create-controls"
                @submit.prevent="createOne(true)"
              >
                <!--
                <el-checkbox
                  v-if="trayMode && firstStepSelected"
                  v-model="createIfEmpty"
                  :disabled="setupLocked || !canCreate"
                  >扫空盘自动建卡</el-checkbox
                >
                -->
                <label for="workbench-create-quantity">本盘数量</label>
                <ProductionQuantityInput
                  id="workbench-create-quantity"
                  v-model="createQuantity"
                  :disabled="setupLocked || !canCreate || (trayMode && !createIfEmpty)"
                />
                <el-popover
                  v-if="active && (createUnknown || createConflict || printRecovery)"
                  trigger="click"
                  placement="top"
                  :width="320"
                >
                  <template #reference>
                    <el-button
                      class="create-card-action"
                      type="primary"
                      plain
                      >{{ printRecovery ? '核对打印' : '核对建卡' }}</el-button
                    >
                  </template>
                  <template v-if="printRecovery && lastCreated">
                    <p class="print-recovery-message">
                      {{ lastCreated.cardNo }} 已生成并到站。{{ printNotice }}
                    </p>
                    <div class="print-actions">
                      <el-button
                        link
                        type="primary"
                        :disabled="creating || printer.busy.value"
                        @click="reprintOriginal"
                        >补打原标签</el-button
                      >
                      <el-button
                        link
                        :disabled="creating"
                        @click="printNotice = ''"
                        >已核对，继续下一盘</el-button
                      >
                    </div>
                  </template>
                  <TrackingSubmissionNotice
                    v-else
                    :message="createFailure"
                    :unconfirmed="createUnknown"
                    :retryable="createRetryable"
                    :conflict="createConflict"
                    :busy="creating"
                    allow-discard
                    can-refresh
                    @retry="recoverCreate"
                    @discard="discardCreate"
                    @refresh="refreshCreate"
                  />
                </el-popover>
                <el-button
                  v-else-if="!trayMode"
                  class="create-card-action"
                  native-type="submit"
                  type="primary"
                  plain
                  :loading="creating"
                  :disabled="trayMode || setupLocked || printer.busy.value || !canCreate"
                >
                  生成并到站
                </el-button>
                <el-tooltip
                  v-if="development && !trayMode"
                  content="仅跳过打印，仍会登记首道随卡工序到站"
                >
                  <el-button
                    :loading="creating"
                    :disabled="setupLocked || !canCreate"
                    @click="createOne(false)"
                    >仅生成追踪卡（开发）</el-button
                  >
                </el-tooltip>
              </form>
              <el-text
                v-if="createError"
                type="danger"
                size="small"
                >{{ createError }}</el-text
              >
            </div>
            <el-button
              v-if="canManage && !trayMode && (!stepId || firstStepSelected)"
              :disabled="!taskReady || !leaderId || setupLocked"
              @click="bulkOpen = true"
              >批量预生成</el-button
            >
            <el-button
              v-if="context && canOpenTracking"
              link
              type="primary"
              @click="openTracking()"
              >查看全部追踪卡 <el-icon><ArrowRight /></el-icon
            ></el-button>
          </div>
          <WorkbenchCurrentCard
            :tray-mode="trayMode"
            :card="currentCard ?? null"
            :steps="context?.steps ?? []"
            :scope="scope"
            :recent-operators="recentOperators"
            :result-label="scanResult"
            :read-only-reason="cardReadOnlyReason"
            :disabled="setupLocked || visitConflict"
            :can-edit-operator="canEditOperator"
            :saving-visit="savingVisit"
            :previous-step-pending="showPreviousStepPending"
            :can-open-previous-step="canScan"
            :can-resume-next-step="canResumeNextStep"
            :can-report-abnormality="canOperate && cardCanWork && Boolean(currentVisit?.operatorId)"
            :can-adjust="canAdjustFromWorkbench && cardCanWork"
            @clear="clearCard"
            @detail="currentCard && openCardDetail(currentCard.id)"
            @operator="saveCurrentVisit"
            @complete="saveCurrentVisit()"
            @previous-step="openPreviousStep"
            @resume-next-step="resumeNextStep"
            @abnormality="openAbnormality"
            @adjust="openQuantityAdjustment"
          >
            <template #notice>
              <TrackingSubmissionNotice
                :message="visitFailure"
                :unconfirmed="visitUnknown"
                :retryable="visitRetryable && canOperate"
                :conflict="visitConflict"
                :busy="savingVisit || refreshingVisit"
                allow-discard
                can-refresh
                @retry="recoverVisit"
                @discard="discardVisit"
                @refresh="refreshVisit"
              />
            </template>
          </WorkbenchCurrentCard>
        </div>
      </section>
      <WorkbenchRouteProgress
        :context="context"
        :step-id="stepId"
        :loading="contextLoading"
        :can-open-tracking="canOpenTracking"
        @history="openTracking('history')"
      />
    </div>

    <WorkbenchRecentReports
      :task-no="context?.task.taskNo || ''"
      :task-selected="Boolean(taskId)"
      :items="reports.rows.value.filter((row) => row.reportType === 'tracking')"
      :loading="reports.loading.value"
      :error="reports.failed.value ? '最近报工未加载，请刷新重试。' : ''"
      :total="reports.total.value ?? null"
      :page="reports.page.value"
      :page-size="reports.pageSize.value"
      :can-open-tracking="canOpenTracking"
      :can-correct="canOperate"
      :correction-disabled="setupLocked"
      @refresh="reports.refresh"
      @page="reports.changePage"
      @history="openTracking('history')"
      @card="openCardDetail($event.cardId)"
      @correct="openReportCorrection"
    />

    <TrackingCardDetailDialog
      v-if="detailId"
      :key="detailId"
      :card-id="detailId"
      :visible="active"
      :scope="scope"
      :workbench="context"
      :can-correct-scrap="canOperate"
      route-name="production-workbench"
      @close="detailId = undefined"
      @settings="printerSettings = true"
    />
    <WorkbenchBulkCreateDialog
      v-if="bulkOpen && context && leaderId"
      :task="context.task"
      :leader-id="leaderId"
      :leader-label="leaderLabel"
      :visible="active"
      :scope="scope"
      @close="bulkOpen = false"
      @settings="printerSettings = true"
    />
    <TrackingCardActionDialog
      v-if="action && actionCard && leaderId"
      :action="action"
      :card="actionCard"
      :visible="active"
      :scope="scope"
      route-name="production-workbench"
      :fixed-personnel-id="leaderId"
      :fixed-personnel-label="leaderLabel"
      :expected-step-id="stepId"
      @close="action = undefined"
      @saved="action = undefined"
    />
    <ReportCorrectionDialog
      v-if="reportToCorrect"
      :report="reportToCorrect"
      :visible="active"
      :scope="scope"
      :fixed-personnel-id="leaderId ?? undefined"
      :fixed-personnel-label="leaderLabel"
      @close="reportToCorrect = undefined"
    />
    <LabelPrinterSettingsDialog
      :visible="active && printerSettings"
      @update:visible="printerSettings = $event"
    />
  </div>
</template>

<script setup lang="ts">
import { isScanTooLong } from './tracking-scan';
import { ArrowRight, FullScreen, Refresh } from '@element-plus/icons-vue';
import { trackingPermissions, workbenchPermissions } from '@mes/contracts/production';
import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  assignProductionTrackingOperator,
  completeProductionTrackingVisit,
  createProductionTrackingCard,
  getProductionTrackingCard,
  listProductionTrackingReports,
  scanProductionTrackingCard,
} from '../../../api/generated/production-tracking';
import { ElMessage } from 'element-plus';
import { printBarcodeLabels } from '../../../devices/label-printer';
import { useLabelPrinter } from '../../../devices/label-printer/use-label-printer';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import LabelPrinterSettingsDialog from '../../../devices/label-printer/LabelPrinterSettingsDialog.vue';
import { useActivePageSerialScan } from '../../../devices/serial-scanner/use-active-page-serial-scan';
import { useAuthStore } from '../../../stores/auth';
import { RouteMessageBox } from '../../../utils/route-message-box';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import { taskStatusMeta } from '../tasks/task-presentation';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingCardActionDialog from './TrackingCardActionDialog.vue';
import TrackingCardDetailDialog from './TrackingCardDetailDialog.vue';
import ReportCorrectionDialog from './ReportCorrectionDialog.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import WorkbenchBulkCreateDialog from './WorkbenchBulkCreateDialog.vue';
import WorkbenchCurrentCard from './WorkbenchCurrentCard.vue';
import {
  confirmTrackingLabelReprint,
  trackingBarcodeLabels,
  trackingPrintFailure,
} from './tracking-label-printing';
import WorkbenchRecentReports from './WorkbenchRecentReports.vue';
import WorkbenchRouteProgress from './WorkbenchRouteProgress.vue';
import WorkbenchStepSopPreview from './WorkbenchStepSopPreview.vue';
import {
  canUseTrackingCard,
  trackingQuantity,
  type TrackingCardAction,
} from './tracking-presentation';
import {
  lastTrackingChange,
  trackingIdPattern,
  useTrackingCloseGuard,
  useTrackingPageScope,
  type TrackingCard,
  type TrackingReport,
} from './tracking-requests';
import { useCreateTrackingCards } from './use-create-tracking-cards';
import { useTrackingRecords } from './use-tracking-records';
import { useTrackingSubmission } from './use-tracking-submission';
import { useTrackingWorkbench } from './use-tracking-workbench';
import { findEnabledPerson, useWorkbenchRecentOperators } from './use-workbench-recent-operators';
import { useWorkbenchSetupStore } from './workbench-setup-store';

defineOptions({ name: 'ProductionWorkbenchOperationsPanel' });
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const printer = useLabelPrinter();
const { scope, active } = useTrackingPageScope('production-workbench', workbenchPermissions.view);
const canManage = computed(() => auth.hasPermission(trackingPermissions.manage));
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const canOpenTracking = computed(() => auth.hasPermission(trackingPermissions.view));
const canAdjustFromWorkbench = computed(() => canOpenTracking.value && canManage.value);
const development = import.meta.env.DEV;
const setup = useWorkbenchSetupStore();
const account = auth.user?.id;
if (account) setup.restore(account);
const { taskId, stepId, leader, trayMode, createQuantity, createBaseline } = storeToRefs(setup);
let restoredTaskId = taskId.value;
const leaderId = computed(() => (leader.value?.name ? leader.value.id : null));
const leaderLabel = computed(() =>
  leader.value?.name ? `${leader.value.code} / ${leader.value.name}` : '',
);
const leaderReads = useLatestReadRequest(() => undefined);
watch(
  [active, () => canOperate.value || canManage.value, leader],
  async ([visible, allowed, person]) => {
    leaderReads.invalidate();
    if (!allowed) {
      leader.value = null;
      return;
    }
    if (!visible || !person || person.name || !scope.isCurrent()) return;
    const read = leaderReads.begin(() => scope.isCurrent() && leader.value === person);
    const match = await findEnabledPerson(person, read.signal, 'leader');
    if (!read.isCurrent()) return;
    leader.value = match ?? null;
    if (!match) ElMessage.warning('未能核对上次选择的登记组长，请重新选择。');
  },
  { immediate: true },
);
let warnedAboutStorage = false;
setup.$subscribe(() => {
  if (!account || !scope.isCurrent()) return;
  const saved = setup.save(account);
  if (!saved && !warnedAboutStorage)
    ElMessage.warning('浏览器未能保存工序作业设置，刷新后请重新填写。');
  warnedAboutStorage = !saved;
});
onScopeDispose(() => setup.$reset());
const { recentOperators, rememberOperator, refreshRecentOperators } = useWorkbenchRecentOperators(
  () => auth.user?.id,
  () => active.value && scope.isCurrent() && canOperate.value && Boolean(leaderId.value),
);
const {
  context,
  loading: contextLoading,
  error: contextError,
  refresh: refreshContext,
  taskLabel,
} = useTrackingWorkbench(taskId, scope, {
  statistics: 'steps',
  includeSops: true,
  onTaskMissing(id) {
    if (id === restoredTaskId) setTask(null);
  },
});
const reports = useTrackingRecords({
  scope,
  resetOnSourceChange: true,
  visible: () => active.value,
  sourceKey: () => taskId.value ?? undefined,
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingReports(
      { taskId: taskId.value ?? undefined, reportType: 'tracking', page, pageSize },
      { signal, skipErrorHandling: true },
    ),
});
reports.pageSize.value = 5;
const taskReady = computed(() =>
  Boolean(
    context.value &&
    !contextLoading.value &&
    !contextError.value &&
    context.value.task.id === taskId.value &&
    context.value.task.taskType === 'mass_production' &&
    context.value.task.status === 'doing',
  ),
);
const selectableSteps = computed(
  () =>
    context.value?.steps.filter(
      (step) =>
        step.enabled ||
        (step.currentCardCount ?? 0) > 0 ||
        step.id === currentCard.value?.currentStepId,
    ) ?? [],
);
const selectedStep = computed(() => selectableSteps.value.find((step) => step.id === stepId.value));
const stepReady = computed(() => Boolean(selectedStep.value));
const canScan = computed(
  () => canOperate.value && taskReady.value && stepReady.value && Boolean(leaderId.value),
);
const firstStepSelected = computed(
  () => context.value?.steps.find((step) => step.enabled)?.id === stepId.value,
);
const canCreate = computed(() => canScan.value && canManage.value && firstStepSelected.value);

type ScanResult = Awaited<ReturnType<typeof scanProductionTrackingCard>>['data'];
type ScanRequest = Parameters<typeof scanProductionTrackingCard>[0];
interface PendingArrival {
  cardId: string;
  previousStepId: string;
  nextStepId: string;
  code: string;
}
const {
  submitting: scanning,
  failure: scanFailure,
  unconfirmed: scanUnknown,
  retryable: scanRetryable,
  conflict: scanConflict,
  submit: submitScan,
  retry: retryScan,
  confirmDiscard: confirmDiscardScan,
  reset: resetScan,
} = useTrackingSubmission<ScanResult>(
  scope,
  (result) => !!result.card?.id && Array.isArray(result.card.visits),
  'transport',
);
const createIfEmpty = ref(false);
watch(
  [taskId, stepId, trayMode, () => context.value?.steps.find((step) => step.enabled)?.id],
  () => {
    createIfEmpty.value = false;
    createError.value = '';
  },
  { flush: 'sync' },
);
const scanText = ref('');
const scanResult = ref('');
const scanInput = useTemplateRef<{ focus: () => void }>('scanInput');
const composing = ref(false);
const currentCard = shallowRef<TrackingCard>();
let appliedCardChange: typeof lastTrackingChange.value;
const pendingArrival = shallowRef<PendingArrival>();
let lastScanRequest: ScanRequest | undefined;
const currentRead = useLatestReadRequest(() => undefined);
const lastCreated = shallowRef<TrackingCard>();
const detailId = ref<string>();
const action = ref<TrackingCardAction>();
const actionCard = shallowRef<TrackingCard>();
const reportToCorrect = shallowRef<TrackingReport>();
const bulkOpen = ref(false);
const reprinting = ref(false);
const printerSettings = ref(false);
const createError = ref('');
const refreshingVisit = ref(false);
const {
  submitting: savingVisit,
  failure: visitFailure,
  unconfirmed: visitUnknown,
  retryable: visitRetryable,
  conflict: visitConflict,
  rejectionCode: visitRejectionCode,
  submit: submitVisit,
  retry: retryVisit,
  confirmDiscard: confirmDiscardVisit,
  reset: resetVisit,
} = useTrackingSubmission<TrackingCard>(
  scope,
  (card) => !!card.id && Array.isArray(card.visits),
  'transport',
);
const {
  printing,
  submitting: savingCard,
  failure: createFailure,
  conflict: createConflict,
  unconfirmed: createUnknown,
  retryable: createRetryable,
  perform: create,
  retryCreate,
  reset: resetCreate,
  confirmDiscard: confirmDiscardCreate,
  printFailed,
  printNotice,
  printUnknown,
} = useCreateTrackingCards<TrackingCard>(
  scope,
  (card) => (Array.isArray(card.visits) ? [card] : []),
  'global',
);
const creating = computed(() => printing.value || savingCard.value || reprinting.value);
const printRecovery = computed(() =>
  Boolean(lastCreated.value && printFailed.value && printNotice.value),
);
const setupLocked = computed(
  () =>
    scanning.value ||
    scanUnknown.value ||
    savingVisit.value ||
    visitUnknown.value ||
    refreshingVisit.value ||
    creating.value ||
    createUnknown.value ||
    printRecovery.value ||
    bulkOpen.value ||
    Boolean(action.value || detailId.value || reportToCorrect.value) ||
    printerSettings.value,
);
const cardCanWork = computed(
  () =>
    taskReady.value &&
    stepReady.value &&
    Boolean(
      leaderId.value &&
      currentCard.value &&
      currentCard.value.currentStepId === stepId.value &&
      currentCard.value.taskId === taskId.value &&
      canUseTrackingCard(currentCard.value),
    ),
);
const currentVisit = computed(() =>
  currentCard.value?.visits.find((visit) => visit.stepId === currentCard.value?.currentStepId),
);
const canEditOperator = computed(
  () =>
    canOperate.value &&
    cardCanWork.value &&
    Boolean(currentVisit.value && !currentVisit.value.completedAt),
);
const awaitingArrival = computed(() =>
  currentCard.value?.status === 'in_progress' &&
  currentCard.value?.id === pendingArrival.value?.cardId &&
  currentCard.value?.currentStepId === pendingArrival.value?.previousStepId
    ? pendingArrival.value
    : undefined,
);
const showPreviousStepPending = computed(() =>
  Boolean(
    awaitingArrival.value &&
    stepId.value !== awaitingArrival.value.previousStepId &&
    !currentVisit.value?.completedAt,
  ),
);
const canResumeNextStep = computed(() =>
  Boolean(
    awaitingArrival.value &&
    canScan.value &&
    currentVisit.value?.completedAt &&
    !currentCard.value?.requiredStepsCompleted,
  ),
);

useTrackingCloseGuard('production-workbench', () =>
  scanning.value || creating.value || savingVisit.value
    ? 'saving'
    : printRecovery.value ||
        scanUnknown.value ||
        createUnknown.value ||
        visitUnknown.value ||
        scanText.value.trim() ||
        createQuantity.value !== createBaseline.value
      ? 'dirty'
      : 'clean',
);

function refreshSetup(): void {
  void refreshContext();
  void reports.refresh();
  void refreshCurrent();
}
function notifyCardChange(card: TrackingCard, retried: boolean): void {
  const change = { taskId: card.taskId, cardId: card.id };
  // 只跳过本窗口已回填的这次通知。重试可能取回首次提交的旧结果，仍要核对当前盘。
  appliedCardChange = retried ? undefined : change;
  lastTrackingChange.value = change;
}
const cardReadOnlyReason = computed(() => {
  const card = currentCard.value;
  if (!card || card.status !== 'in_progress') return '';
  if (!taskReady.value) return '当前任务不可办理，请刷新任务状态。';
  if (card.currentStepId !== stepId.value)
    return `本盘当前在 ${card.currentStepName || '其他工序'}，可在对应工序办理。`;
  if (!leaderId.value && canOperate.value && !currentVisit.value?.completedAt)
    return '请先选择登记组长。';
  return '';
});
function openCardDetail(cardId: string): void {
  if (
    !scanning.value &&
    !creating.value &&
    !savingVisit.value &&
    !bulkOpen.value &&
    !action.value &&
    !detailId.value &&
    !reportToCorrect.value &&
    !printerSettings.value
  )
    detailId.value = cardId;
}
function openAbnormality(): void {
  if (!setupLocked.value && canOperate.value && cardCanWork.value && currentVisit.value?.operatorId)
    action.value = 'abnormality';
}
function openReportCorrection(report: TrackingReport): void {
  if (!active.value || setupLocked.value || report.taskId !== taskId.value) return;
  reportToCorrect.value = report;
}
function openQuantityAdjustment(): void {
  const card = currentCard.value;
  if (card && !setupLocked.value && cardCanWork.value && canAdjustFromWorkbench.value) {
    void router.push({
      name: 'production-tracking',
      query: { taskId: card.taskId, cardId: card.id, action: 'adjust' },
    });
  }
}
async function reprintOriginal(): Promise<void> {
  const card = lastCreated.value;
  if (!card || !active.value || creating.value || bulkOpen.value || printer.busy.value) return;
  reprinting.value = true;
  try {
    if (
      !(await confirmTrackingLabelReprint(printUnknown.value)) ||
      !scope.isCurrent() ||
      !active.value
    )
      return;
    await printer.runOperation((settings) =>
      printBarcodeLabels(trackingBarcodeLabels([card]), settings),
    );
    printNotice.value = '';
    printUnknown.value = false;
    printFailed.value = false;
    if (active.value) ElMessage.success('标签已提交打印服务，请核对实际出纸。');
  } catch (cause) {
    if (!scope.isCurrent()) return;
    const failure = trackingPrintFailure(cause);
    printNotice.value = failure.message;
    printUnknown.value = failure.unknown;
    if (active.value) ElMessage.error({ message: failure.message, grouping: true });
  } finally {
    reprinting.value = false;
  }
}
function clearCard(): void {
  if (savingVisit.value || visitUnknown.value || refreshingVisit.value) return;
  currentRead.invalidate();
  currentCard.value = undefined;
  pendingArrival.value = undefined;
  resetVisit();
  scanResult.value = '';
}
function cardInputChanged(): void {
  clearCard();
  if (!scanning.value && !scanUnknown.value) resetScan();
}
function normalizeScanText(): void {
  if (!scanning.value && !scanUnknown.value)
    scanText.value = normalizeTrackingCardNo(scanText.value);
}
const taskDraft = () =>
  Boolean(scanText.value.trim() || createQuantity.value !== createBaseline.value);

function setTask(id: string | null): void {
  restoredTaskId = null;
  trayMode.value = false;
  taskId.value = id;
  stepId.value = '';
  scanText.value = '';
  clearCard();
  resetScan();
  resetCreate();
  createQuantity.value = createBaseline.value = '1';
  createError.value = '';
  lastCreated.value = undefined;
  printNotice.value = '';
}

function clearTaskLink(): void {
  const { taskId, batchId, stepId, stepRecordId, ...query } = route.query;
  if (taskId || batchId || stepId || stepRecordId) void router.replace({ query });
}

async function changeTask(id: string | null): Promise<void> {
  if (id === taskId.value || setupLocked.value || !active.value) return;
  if (taskDraft()) {
    const confirmed = await RouteMessageBox.confirm(
      '切换任务会清除当前卡号和未保存的建卡数量。继续切换？',
      '切换任务',
      { type: 'warning', confirmButtonText: '切换任务', cancelButtonText: '保留' },
    ).then(
      () => true,
      () => false,
    );
    if (!confirmed || !scope.isCurrent() || !active.value || setupLocked.value) return;
  }
  setTask(id);
  clearTaskLink();
}

async function scan(code?: string): Promise<void> {
  if (!active.value || !scope.isCurrent() || !canScan.value || setupLocked.value || composing.value)
    return;
  const id = taskId.value;
  const person = leaderId.value;
  if (!id || !person) return;
  const text = (code ?? scanText.value).trim();
  if (isScanTooLong(text)) {
    if (code) clearCard();
    return;
  }
  const cardNo = trayMode.value ? text : normalizeTrackingCardNo(text);
  if (!cardNo) return;
  scanText.value = cardNo;
  const allowCreation = trayMode.value && canCreate.value && createIfEmpty.value;
  const quantity = allowCreation ? parseProductionQuantity(createQuantity.value) : undefined;
  if (quantity === null) {
    createError.value = invalidProductionQuantityMessage;
    return;
  }
  createError.value = '';
  const payload: ScanRequest = {
    taskId: id,
    stepId: stepId.value,
    personnelId: person,
    cardNo,
    ...(trayMode.value
      ? { scanMode: 'tray', ...(allowCreation ? { createIfEmpty: true, quantity } : {}) }
      : {}),
  };
  lastScanRequest = payload;
  acceptScan(await submitScan((options) => scanProductionTrackingCard(payload, options)), payload);
}
async function recoverScan(): Promise<void> {
  const payload = lastScanRequest;
  if (active.value && payload) acceptScan(await retryScan(), payload, true);
}
function acceptScan(result: ScanResult | undefined, payload: ScanRequest, retried = false): void {
  if (!result) {
    if (!scanUnknown.value && !scanConflict.value && scanFailure.value) {
      clearCard();
      scanText.value = '';
      if (active.value) void nextTick(() => scanInput.value?.focus());
    }
    return;
  }
  currentRead.invalidate();
  resetVisit();
  currentCard.value = result.card;
  scanText.value = '';
  pendingArrival.value = undefined;
  if (result.previousStepPending && result.card.currentStepId) {
    pendingArrival.value = {
      cardId: result.card.id,
      previousStepId: result.card.currentStepId,
      nextStepId: payload.stepId,
      code: payload.cardNo,
    };
    scanResult.value = '';
    return;
  }
  if (result.createdCard)
    createQuantity.value = createBaseline.value = String(result.card.quantity);
  scanResult.value = result.duplicate
    ? result.card.currentStepId === payload.stepId
      ? '本卡在当前工序已有到站记录。'
      : '本卡曾在所选工序到站。'
    : '已登记到站。';
  if (payload.scanMode === 'tray') {
    scanResult.value = `${payload.cardNo} · ${result.card.cardNo}　${scanResult.value}`;
  }
  if (!result.duplicate) notifyCardChange(result.card, retried);
  if (active.value) void nextTick(() => scanInput.value?.focus());
}
function openPreviousStep(): void {
  const arrival = awaitingArrival.value;
  if (!arrival || !showPreviousStepPending.value || !canScan.value || setupLocked.value) return;
  stepId.value = arrival.previousStepId;
}
function resumeNextStep(): void {
  const arrival = awaitingArrival.value;
  if (!arrival || !canResumeNextStep.value || setupLocked.value) return;
  stepId.value = arrival.nextStepId;
  scanText.value = arrival.code;
  pendingArrival.value = undefined;
  resetScan();
  scanResult.value = '已回到下一道工序，请核对当前盘后扫码到站。';
  void nextTick(() => scanInput.value?.focus());
}
async function discardScan(): Promise<void> {
  if (await confirmDiscardScan(false)) {
    resetScan();
    scanText.value = '';
  }
}
function refreshScan(): void {
  resetScan();
  refreshSetup();
}

function acceptCreated(card: TrackingCard | undefined, retried = false): void {
  if (!card) return;
  currentRead.invalidate();
  pendingArrival.value = undefined;
  resetVisit();
  currentCard.value = lastCreated.value = card;
  createBaseline.value = String(card.quantity);
  createQuantity.value = createBaseline.value;
  scanText.value = '';
  scanResult.value = `${card.cardNo} 已生成并到站。`;
  if (active.value && printNotice.value) {
    if (printFailed.value)
      ElMessage.warning({
        message: `${card.cardNo} 已生成并到站。${printNotice.value}`,
        grouping: true,
      });
    else ElMessage.success(printNotice.value);
  }
  notifyCardChange(card, retried);
}
async function createOne(print: boolean): Promise<void> {
  if (
    (print && trayMode.value) ||
    !canCreate.value ||
    setupLocked.value ||
    !taskId.value ||
    !leaderId.value ||
    !active.value
  )
    return;
  const quantity = parseProductionQuantity(createQuantity.value);
  createError.value = quantity === null ? invalidProductionQuantityMessage : '';
  if (quantity === null) return;
  const id = taskId.value;
  const payload = { quantity, stepId: stepId.value, personnelId: leaderId.value };
  lastCreated.value = undefined;
  acceptCreated(
    await create((options) => createProductionTrackingCard(id, payload, options), print),
  );
}
async function recoverCreate(): Promise<void> {
  acceptCreated(await retryCreate(), true);
}
async function discardCreate(): Promise<void> {
  if (await confirmDiscardCreate(false)) resetCreate();
}
function refreshCreate(): void {
  resetCreate();
  refreshSetup();
}

async function refreshCurrent(): Promise<boolean> {
  const id = currentCard.value?.id;
  if (!id || !active.value || !scope.isCurrent() || !currentRead.isActive()) return false;
  const read = currentRead.begin(() => scope.isCurrent() && currentCard.value?.id === id);
  try {
    const { data } = await getProductionTrackingCard(id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (!read.isCurrent()) return false;
    currentCard.value = data;
    return true;
  } catch (cause) {
    if (read.isCurrent()) scope.showReadError(cause);
    return false;
  }
}

function acceptVisit(card: TrackingCard | undefined, retried = false): void {
  if (!card || card.id !== currentCard.value?.id || !scope.isCurrent()) return;
  currentRead.invalidate();
  currentCard.value = card;
  const visit = currentVisit.value;
  if (visit?.completedAt) {
    scanResult.value = card.requiredStepsCompleted
      ? '本盘随卡工序已全部报工，追踪卡不再占用烤盘。'
      : '已确认本工序报工。';
  } else if (visit?.operatorId && visit.operatorCode && visit.operatorName) {
    rememberOperator({ id: visit.operatorId, code: visit.operatorCode, name: visit.operatorName });
  }
  notifyCardChange(card, retried);
}
async function saveCurrentVisit(operatorId?: string): Promise<void> {
  const card = currentCard.value;
  const visit = currentVisit.value;
  const personnelId = leaderId.value;
  if (
    !card ||
    !visit ||
    !personnelId ||
    !active.value ||
    !canEditOperator.value ||
    setupLocked.value ||
    visitConflict.value
  )
    return;
  if (operatorId ? operatorId === visit.operatorId : !visit.operatorId) return;
  currentRead.invalidate();
  const payload = { version: card.version, personnelId };
  acceptVisit(
    await submitVisit((options) =>
      operatorId
        ? assignProductionTrackingOperator(visit.id, { ...payload, operatorId }, options)
        : completeProductionTrackingVisit(visit.id, payload, options),
    ),
  );
  if (visitRejectionCode.value === 'PERSONNEL_UNAVAILABLE') void refreshRecentOperators();
}
async function recoverVisit(): Promise<void> {
  if (active.value && canOperate.value) acceptVisit(await retryVisit(), true);
}
async function refreshVisit(): Promise<void> {
  if (refreshingVisit.value || savingVisit.value) return;
  refreshingVisit.value = true;
  try {
    if (await refreshCurrent()) resetVisit();
  } finally {
    refreshingVisit.value = false;
  }
}
async function discardVisit(): Promise<void> {
  if (await confirmDiscardVisit(false)) await refreshVisit();
}

function openTracking(view?: 'history'): void {
  if (canOpenTracking.value && taskId.value)
    void router.push({
      name: 'production-tracking',
      query: { taskId: taskId.value, view, reportType: view ? 'tracking' : undefined },
    });
}

watch(context, (loaded) => {
  if (!loaded || restoredTaskId !== loaded.task.id) return;
  restoredTaskId = null;
  if (loaded.task.taskType !== 'mass_production' || loaded.task.status !== 'doing') {
    setTask(null);
    ElMessage.warning('上次选择的任务已不可办理，请重新选择当前任务。');
  } else if (stepId.value && !stepReady.value) {
    stepId.value = '';
    createQuantity.value = createBaseline.value = '1';
    ElMessage.warning('上次选择的工序已不可办理，请重新选择当前工作工序。');
  }
});
let location = '';
watch(
  [active, () => route.name, () => route.params.panel, () => route.query, setupLocked],
  () => {
    if (
      !active.value ||
      setupLocked.value ||
      route.name !== 'production-workbench' ||
      route.params.panel === 'code-binding' ||
      route.params.panel === 'auxiliary'
    )
      return;
    const id = route.query.taskId ?? route.query.batchId;
    const step = route.query.stepId ?? route.query.stepRecordId;
    const target = JSON.stringify([id, step]);
    if (target === location) return;
    const initialLink = !location;
    location = target;
    if (typeof id !== 'string' || !trackingIdPattern.test(id)) return;
    if (id !== taskId.value && (initialLink || !taskDraft())) setTask(id);
    if (id === taskId.value && typeof step === 'string' && trackingIdPattern.test(step))
      stepId.value = step;
  },
  { immediate: true },
);
watch(
  action,
  (value) => {
    actionCard.value = value ? currentCard.value : undefined;
  },
  { flush: 'sync' },
);
watch(lastTrackingChange, (change) => {
  if (change && change.taskId === taskId.value) {
    void refreshContext();
    void reports.refresh();
    if (change === appliedCardChange) return;
    if (currentCard.value && (!change.cardId || change.cardId === currentCard.value.id)) {
      if (active.value) void refreshCurrent();
      else reloadCurrent = true;
    }
  }
});
let reloadCurrent = false;
watch(active, (value) => {
  if (value && reloadCurrent) {
    reloadCurrent = false;
    void refreshCurrent();
  }
});
useActivePageSerialScan(
  () =>
    active.value &&
    scope.isCurrent() &&
    canScan.value &&
    !setupLocked.value &&
    !scanText.value.trim() &&
    !composing.value,
  [taskId, stepId, leaderId, trayMode, createIfEmpty],
  (code) => scan(code),
);
</script>

<style scoped>
.workbench-page {
  display: grid;
  gap: 16px;
}
.context-bar {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr) minmax(0, 0.9fr);
  align-items: end;
  gap: 24px;
  padding: 18px 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.context-field {
  min-width: 0;
}
.field-label {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  color: var(--el-text-color-regular);
  font-size: 12px;
  font-weight: 500;
  line-height: 24px;
}
.context-field .el-select {
  width: 100%;
}
.step-heading {
  flex-wrap: wrap;
  justify-content: space-between;
}
.context-plan {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 64px;
  padding-left: 24px;
  border-left: 1px solid var(--el-border-color-lighter);
}
.context-plan > div {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
.context-plan > div > span:first-child {
  width: 100%;
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.context-plan strong {
  color: var(--el-text-color-primary);
  font-size: 22px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.context-plan > .el-button {
  flex-shrink: 0;
}
.work-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  align-items: stretch;
  gap: 20px;
}
.scan-card {
  container-type: inline-size;
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.scan-body {
  padding: 20px;
}
.scan-form {
  display: grid;
  grid-template-columns: clamp(200px, 30%, 260px) minmax(0, 1fr);
  align-items: end;
  gap: 10px 16px;
}
@container (max-width: 560px) {
  .scan-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
.scan-mode {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
  margin-bottom: 8px;
}
.scan-mode .field-label {
  margin: 0;
}
.scan-field {
  min-width: 0;
}
.input-group {
  display: flex;
  align-items: stretch;
  gap: 8px;
}
.input-group .el-input {
  flex: 1;
  min-width: 0;
}
.input-group .el-button {
  flex-shrink: 0;
}
.batch-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 16px;
}
.batch-tools .el-button + .el-button {
  margin-left: 0;
}
@media (max-width: 1100px) {
  .context-bar {
    gap: 16px;
  }
  .context-plan {
    padding-left: 16px;
  }
  .work-grid {
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 16px;
  }
}
@media (max-width: 840px) {
  .work-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .work-grid > :last-child {
    min-height: 320px;
  }
}
@media (max-width: 560px) {
  .context-bar {
    grid-template-columns: minmax(0, 1fr);
  }
  .context-plan {
    padding-left: 0;
    border-left: 0;
  }
}
.create-card-bar {
  display: grid;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.create-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.create-controls label {
  color: var(--el-text-color-regular);
  font-size: 14px;
}
.create-controls .el-input-number {
  width: 156px;
}
.create-controls .el-button {
  margin-left: 0;
}
.create-card-action {
  min-width: calc(5em + 32px);
}
.print-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.print-recovery-message {
  margin: 0 0 8px;
}
.print-actions .el-button {
  margin-left: 0;
}
.context-field :deep(.remote-search-select) {
  width: 100%;
}
</style>
