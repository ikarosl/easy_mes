<template>
  <RouteDialog
    :model-value="visible"
    :title="canEdit ? '更正报工' : '查看更正记录'"
    width="min(1000px, calc(100% - 32px))"
    body-class="detail-aside-dialog-body"
    :before-close="requestClose"
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
  >
    <DetailAsideLayout
      :main-min-width="420"
      :aside-min-width="280"
    >
      <div class="report-detail">
        <el-descriptions
          :column="2"
          border
        >
          <el-descriptions-item label="生产任务">{{ current.taskNo }}</el-descriptions-item>
          <el-descriptions-item label="报工时间">
            {{ trackingTime(current.completedAt) }}
          </el-descriptions-item>
          <template v-if="current.reportType === 'tracking'">
            <el-descriptions-item label="追踪卡">{{ current.cardNo }}</el-descriptions-item>
            <el-descriptions-item label="报工结果">
              {{ trackingCompletionLabel(current.completionKind) }}
            </el-descriptions-item>
          </template>
          <el-descriptions-item label="工序">
            {{
              current.reportType === 'tracking'
                ? `${current.stepOrder}. ${current.stepName}`
                : reportStepLabel(current)
            }}
          </el-descriptions-item>
          <el-descriptions-item :label="canEdit ? '原操作员' : '操作员'">
            {{ originalOperator }}
          </el-descriptions-item>
          <el-descriptions-item
            :label="current.reportType === 'tracking' ? '报工组长' : '登记组长'"
          >
            {{ trackingPersonnelLabel(current.reportLeaderCode, current.reportLeaderName) }}
          </el-descriptions-item>
          <el-descriptions-item label="投入量">{{
            trackingQuantity(current.inputQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="报废量">{{
            trackingQuantity(current.scrapQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="报工量">{{
            trackingQuantity(current.reportedQuantity)
          }}</el-descriptions-item>
        </el-descriptions>
        <el-alert
          v-if="canEdit && current.reportType === 'tracking'"
          :title="
            scrapped
              ? '整盘报废后只能更正操作员。报废量有误，请到卡详情核对原报废记录。'
              : '更正数量只影响本工序报工和汇总。盘量、随盘异常的报废量及已登记产出保持不变。'
          "
          type="info"
          :closable="false"
          show-icon
        />
        <el-alert
          v-else-if="expired"
          :title="`该笔报工已满 ${trackingReportCorrectionHours} 小时，可查看更正记录。`"
          type="info"
          :closable="false"
          show-icon
        />
        <el-alert
          v-if="readError"
          :title="readError"
          type="error"
          :closable="false"
        >
          <el-button
            type="primary"
            link
            @click="reloadReport"
            >重试</el-button
          >
        </el-alert>
        <TrackingSubmissionNotice
          :message="failure"
          :unconfirmed="unconfirmed"
          :retryable="retryable && canOperate"
          :conflict="conflict"
          :busy="submitting || refreshing"
          allow-discard
          can-refresh
          @retry="retryCommand"
          @discard="discardSubmission"
          @refresh="reloadReport"
        />
        <el-form
          v-if="canEdit"
          :id="formId"
          label-position="top"
          :disabled="locked"
          @submit.prevent="save"
        >
          <div class="fields">
            <el-form-item
              label="本次更正组长"
              :error="personnelError"
              required
            >
              <span v-if="fixedPersonnelId">{{ fixedPersonnelLabel || fixedPersonnelId }}</span>
              <TrackingCandidatePicker
                v-else
                v-model="personnelId"
                kind="personnel"
                category="leader"
                :scope="scope"
                :disabled="locked"
                search-placeholder="请选择组长"
                @selected="personnelError = ''"
              />
            </el-form-item>
            <el-form-item
              label="更正后操作员"
              :error="operatorError"
              required
            >
              <TrackingCandidatePicker
                v-model="operatorId"
                kind="personnel"
                :known-label="originalOperator"
                :scope="scope"
                :disabled="locked"
                search-placeholder="请选择操作员"
                @selected="operatorError = ''"
              />
            </el-form-item>
            <el-form-item
              v-if="current.reportType === 'auxiliary'"
              label="工序"
              :error="stepError"
              required
            >
              <AuxiliaryStepSelect
                v-model="stepId"
                :task-id="current.taskId"
                :scope="scope"
                :disabled="locked"
                :report="current"
                @change="stepError = ''"
              />
            </el-form-item>
          </div>
          <div
            v-if="!scrapped"
            class="fields"
          >
            <el-form-item
              label="投入量"
              :error="input === null ? invalidProductionQuantityMessage : ''"
              required
            >
              <ProductionQuantityInput v-model="inputText" />
            </el-form-item>
            <el-form-item
              label="报废量"
              :error="scrapError"
              required
            >
              <ProductionQuantityInput
                v-model="scrapText"
                :minimum="0"
              />
            </el-form-item>
            <el-form-item label="报工量">
              <strong>{{ trackingQuantity(reported) }}</strong>
            </el-form-item>
          </div>
          <el-form-item
            label="更正原因"
            :error="reasonError"
            required
          >
            <el-input
              v-model="reason"
              type="textarea"
              :rows="2"
              v-bind="textLimit(workOrderMaxLength.reason)"
              show-word-limit
              @input="reasonError = ''"
            />
          </el-form-item>
          <el-alert
            v-if="unchangedError"
            :title="unchangedError"
            type="error"
            :closable="false"
          />
        </el-form>
      </div>
      <template #aside>
        <ChangeHistoryTimeline
          :state="history.state.value"
          @load-earlier="history.loadEarlier"
          @retry="history.retry"
        />
      </template>
    </DetailAsideLayout>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
        >{{ canEdit ? '取消' : '关闭' }}</el-button
      >
      <el-button
        v-if="unconfirmed"
        :disabled="submitting"
        @click="history.refresh"
        >刷新更正记录</el-button
      >
      <el-button
        v-if="canEdit"
        type="primary"
        native-type="submit"
        :form="formId"
        :disabled="locked"
        :loading="submitting"
        >确认更正</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import {
  workOrderMaxLength,
  trackingReportCorrectionHours,
  workbenchPermissions,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, useId, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  correctAuxiliaryReport,
  correctProductionTrackingReport,
  getProductionTrackingCard,
} from '../../../api/generated/production-tracking';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import {
  expectedWorkQuantity,
  invalidProductionQuantityMessage,
  parseProductionQuantity,
} from '../production-quantity';
import AuxiliaryStepSelect from './AuxiliaryStepSelect.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  reportStepLabel,
  trackingCompletionLabel,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingTime,
} from './tracking-presentation';
import {
  lastTrackingChange,
  useReportCorrectionWindow,
  useTrackingCloseGuard,
  type ProductionReport,
} from './tracking-requests';
import { useReportCorrectionHistory } from './use-report-correction-history';
import { useTrackingSubmission } from './use-tracking-submission';

type CorrectionResult = Awaited<
  ReturnType<typeof correctProductionTrackingReport | typeof correctAuxiliaryReport>
>['data'];

const props = defineProps<{
  report: ProductionReport;
  scope: WorkOrderPageScope;
  visible: boolean;
  fixedPersonnelId?: string | null;
  fixedPersonnelLabel?: string;
}>();
const emit = defineEmits<{ close: [] }>();
const formId = useId();
const auth = useAuthStore();
const current = shallowRef(props.report);
const originalOperator = computed(() =>
  trackingPersonnelLabel(current.value.operatorCode, current.value.operatorName),
);
const originalStepId = props.report.stepId ?? props.report.processStepId;
const stepId = ref(originalStepId);
const personnelId = ref<string | null>(null);
const operatorId = ref(props.report.operatorId);
const inputText = ref(String(props.report.inputQuantity));
const scrapText = ref(String(props.report.scrapQuantity));
const scrapped = computed(
  () => current.value.reportType === 'tracking' && current.value.completionKind === 'scrapped',
);
const input = computed(() => parseProductionQuantity(inputText.value));
const scrap = computed(() => parseProductionQuantity(scrapText.value, 0));
const reported = computed(() => expectedWorkQuantity(inputText.value, scrapText.value));
const scrapError = computed(() =>
  scrap.value === null || (input.value !== null && scrap.value > input.value)
    ? '报废量须为 0 至投入量之间的整数。'
    : '',
);
const stepError = ref('');
const reason = ref('');
const personnelError = ref('');
const operatorError = ref('');
const reasonError = ref('');
const unchangedError = ref('');
watch([operatorId, stepId, inputText, scrapText], () => (unchangedError.value = ''));
const readError = ref('');
const refreshing = ref(false);
const canCorrect = useReportCorrectionWindow(() => [current.value]);
const expired = computed(() => !canCorrect(current.value));
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const canEdit = computed(() => canOperate.value && !expired.value);
const changed = computed(
  () =>
    operatorId.value !== current.value.operatorId ||
    input.value !== current.value.inputQuantity ||
    scrap.value !== current.value.scrapQuantity ||
    stepId.value !== originalStepId,
);
const dirty = computed(() =>
  Boolean(canEdit.value && (personnelId.value || changed.value || reason.value.trim())),
);
const reads = useLatestReadRequest(() => (refreshing.value = false));
const mutation = useTrackingSubmission<CorrectionResult>(props.scope, (result) => {
  const report = current.value;
  if (report.reportType === 'auxiliary') return 'id' in result && result.id === report.id;
  return (
    'visitId' in result &&
    result.cardId === report.cardId &&
    result.cardVersion === report.cardVersion + 1 &&
    result.visitId === report.visitId &&
    result.operatorId === operatorId.value &&
    result.inputQuantity === input.value &&
    result.scrapQuantity === scrap.value
  );
});
const { submitting, unconfirmed, retryable, conflict, failure } = mutation;
const locked = computed(
  () =>
    submitting.value ||
    unconfirmed.value ||
    conflict.value ||
    refreshing.value ||
    Boolean(readError.value),
);
useTrackingCloseGuard(
  useRoute().name === 'production-workbench' ? 'production-workbench' : 'production-tracking',
  () => (submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean'),
);

const history = useReportCorrectionHistory(props.report, props.scope, () => props.visible);

function refreshAndClose(): void {
  const report = current.value;
  lastTrackingChange.value =
    report.reportType === 'tracking'
      ? { taskId: report.taskId, cardId: report.cardId }
      : { taskId: report.taskId };
  emit('close');
}

async function reloadReport(): Promise<void> {
  if (!props.visible || !props.scope.isCurrent() || !reads.isActive() || submitting.value) return;
  const report = current.value;
  if (report.reportType === 'auxiliary') return refreshAndClose();
  const read = reads.begin(
    () => props.visible && props.scope.isCurrent() && props.report.id === report.id,
  );
  refreshing.value = true;
  readError.value = '';
  history.refresh();
  try {
    const { data: card } = await getProductionTrackingCard(report.cardId, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (!read.isCurrent()) return;
    const visit = card.visits.find((item) => item.id === report.visitId);
    if (
      !visit?.completedAt ||
      visit.completedAt !== report.completedAt ||
      visit.reportedQuantity === null
    ) {
      readError.value = '未查到这笔报工，请刷新报工历史。';
      return;
    }
    // 只刷新尚未改动的字段，保留组长正在核对的草稿。
    if (operatorId.value === report.operatorId) operatorId.value = visit.operatorId;
    if (input.value === report.inputQuantity) inputText.value = String(visit.inputQuantity);
    if (scrap.value === report.scrapQuantity) scrapText.value = String(visit.scrapQuantity);
    current.value = {
      ...report,
      cardVersion: card.version,
      inputQuantity: visit.inputQuantity,
      scrapQuantity: visit.scrapQuantity,
      reportedQuantity: visit.reportedQuantity,
      operatorId: visit.operatorId,
      operatorCode: visit.operatorCode,
      operatorName: visit.operatorName,
    };
    mutation.reset();
  } catch {
    if (read.isCurrent()) readError.value = '报工资料未刷新，请重试。';
  } finally {
    if (read.isCurrent()) refreshing.value = false;
  }
}
watch(
  () => props.visible,
  (visible) => {
    if (!visible) reads.invalidate();
  },
);

async function discardSubmission(): Promise<void> {
  if (!(await mutation.confirmDiscard(false))) return;
  mutation.reset();
  await reloadReport();
}
async function requestClose(): Promise<void> {
  if (await mutation.confirmDiscard(dirty.value)) emit('close');
}

function accept(result: CorrectionResult | undefined): void {
  if (!result) return;
  if (props.visible)
    ElMessage.success(current.value.reportType === 'tracking' ? '报工已更正' : '辅助报工已更正');
  refreshAndClose();
}
async function retryCommand(): Promise<void> {
  if (props.visible && canOperate.value) accept(await mutation.retry());
}
async function save(): Promise<void> {
  if (!props.visible || !canEdit.value || locked.value) return;
  const report = current.value;
  const leader = props.fixedPersonnelId ?? personnelId.value;
  const operator = operatorId.value;
  const comment = reason.value.trim();
  personnelError.value = leader ? '' : '请选择本次更正组长。';
  operatorError.value = operator ? '' : '请选择更正后操作员。';
  stepError.value = report.reportType === 'auxiliary' && !stepId.value ? '请选择工序。' : '';
  reasonError.value = comment ? '' : '请填写更正原因。';
  if (
    !leader ||
    !operator ||
    !comment ||
    input.value === null ||
    scrap.value === null ||
    stepError.value ||
    scrapError.value
  )
    return;
  if (!changed.value) {
    unchangedError.value = scrapped.value
      ? '请选择与原操作员不同的人员。'
      : report.reportType === 'auxiliary'
        ? '请修改操作员、工序、投入量或报废量。'
        : '请修改操作员、投入量或报废量。';
    return;
  }
  const body = {
    personnelId: leader,
    operatorId: operator,
    inputQuantity: input.value,
    scrapQuantity: scrap.value,
    reason: comment,
  };
  if (report.reportType === 'tracking') {
    const request = { ...body, version: report.cardVersion };
    accept(
      await mutation.submit((options) =>
        correctProductionTrackingReport(report.visitId, request, options),
      ),
    );
  } else {
    const request = {
      ...body,
      ...(report.stepId === null ? { processStepId: stepId.value } : { stepId: stepId.value }),
      latestCorrectionId: report.latestCorrectionId,
    };
    accept(await mutation.submit((options) => correctAuxiliaryReport(report.id, request, options)));
  }
}
</script>

<style scoped>
.report-detail {
  display: grid;
  gap: 16px;
  overflow-wrap: anywhere;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  column-gap: 16px;
}
.fields :deep(.el-form-item) {
  min-width: 0;
}
.fields :deep(.el-input-number) {
  width: 100%;
}
.fields :deep(.el-form-item__error) {
  position: static;
  line-height: 1.4;
}
</style>
