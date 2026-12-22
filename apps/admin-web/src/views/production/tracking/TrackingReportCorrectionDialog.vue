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
          <el-descriptions-item label="追踪卡">{{ current.cardNo }}</el-descriptions-item>
          <el-descriptions-item label="工序">
            {{ current.stepOrder }}. {{ current.stepName }}
          </el-descriptions-item>
          <el-descriptions-item label="报工结果">
            {{ trackingCompletionLabel(current.completionKind) }}
          </el-descriptions-item>
          <el-descriptions-item label="完成时间">
            {{ trackingTime(current.completedAt) }}
          </el-descriptions-item>
          <el-descriptions-item label="报工组长">
            {{ trackingPersonnelLabel(current.reportLeaderCode, current.reportLeaderName) }}
          </el-descriptions-item>
          <el-descriptions-item :label="canEdit ? '原操作员' : '操作员'">
            {{ trackingPersonnelLabel(current.operatorCode, current.operatorName) }}
          </el-descriptions-item>
          <el-descriptions-item label="投入量">{{
            trackingQuantity(current.inputQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="报废量">{{
            trackingQuantity(current.scrapQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="复点增减">{{
            trackingQuantity(current.adjustmentQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="报工量">{{
            trackingQuantity(current.reportedQuantity)
          }}</el-descriptions-item>
        </el-descriptions>
        <el-alert
          v-if="canEdit"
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
          :title="`该工序已完成满 ${trackingReportCorrectionHours} 小时，可查看更正记录。`"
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
                :known-label="trackingPersonnelLabel(current.operatorCode, current.operatorName)"
                :scope="scope"
                :disabled="locked"
                search-placeholder="请选择操作员"
                @selected="operatorError = ''"
              />
            </el-form-item>
            <template v-if="!scrapped">
              <el-form-item
                label="投入量"
                :error="input === null ? invalidProductionQuantityMessage : ''"
                required
              >
                <ProductionQuantityInput v-model="inputText" />
              </el-form-item>
              <el-form-item
                label="报废量"
                :error="scrap === null ? `请输入 0 至 ${quantityLimit} 的整数。` : ''"
                required
              >
                <ProductionQuantityInput
                  v-model="scrapText"
                  :minimum="0"
                />
              </el-form-item>
              <el-form-item
                label="复点增减"
                :error="
                  adjustment === null ? `请输入 -${quantityLimit} 至 ${quantityLimit} 的整数。` : ''
                "
                required
              >
                <el-input
                  v-model="adjustmentText"
                  placeholder="增加填正数，减少填负数"
                />
              </el-form-item>
              <el-form-item
                label="报工量"
                :error="reportedError"
              >
                <strong>{{ trackingQuantity(reported) }}</strong>
              </el-form-item>
            </template>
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
              :maxlength="taskTextLimit"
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
import {
  taskTextLimit,
  trackingReportCorrectionHours,
  workbenchPermissions,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, useId, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  correctProductionTrackingReport,
  getProductionTrackingCard,
  listProductionTrackingReportCorrections,
} from '../../../api/generated/production-tracking';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useChangeHistory } from '../../../composables/use-change-history';
import { useAuthStore } from '../../../stores/auth';
import { changeHistoryEntryMeta } from '../../../utils/change-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  trackingCompletionLabel,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingTime,
} from './tracking-presentation';
import {
  lastTrackingChange,
  useReportCorrectionWindow,
  useTrackingCloseGuard,
  type TrackingCard,
  type TrackingReport,
} from './tracking-requests';
import { useTrackingSubmission } from './use-tracking-submission';

const props = defineProps<{
  report: TrackingReport;
  scope: WorkOrderPageScope;
  visible: boolean;
  fixedPersonnelId?: string | null;
  fixedPersonnelLabel?: string;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();
const formId = useId();
const auth = useAuthStore();
const current = shallowRef(props.report);
const personnelId = ref<string | null>(null);
const operatorId = ref(props.report.operatorId);
const inputText = ref(String(props.report.inputQuantity));
const scrapText = ref(String(props.report.scrapQuantity));
const adjustmentText = ref(String(props.report.adjustmentQuantity));
const quantityLimit = workOrderQuantityMax.toLocaleString('zh-CN');
const scrapped = computed(() => current.value.completionKind === 'scrapped');
const input = computed(() => parseProductionQuantity(inputText.value));
const scrap = computed(() => parseProductionQuantity(scrapText.value, 0));
const adjustment = computed(() => {
  const text = adjustmentText.value.trim();
  const value = Number(text);
  return /^[+-]?\d+$/u.test(text) && Math.abs(value) <= workOrderQuantityMax ? value : null;
});
const reported = computed(() =>
  input.value === null || scrap.value === null || adjustment.value === null
    ? null
    : input.value + adjustment.value - scrap.value,
);
const reportedError = computed(() =>
  reported.value !== null && (reported.value < 0 || reported.value > workOrderQuantityMax)
    ? `投入量加复点增减再减报废量须在 0 至 ${quantityLimit} 之间。`
    : '',
);
const reason = ref('');
const personnelError = ref('');
const operatorError = ref('');
const reasonError = ref('');
const unchangedError = ref('');
watch([operatorId, inputText, scrapText, adjustmentText], () => (unchangedError.value = ''));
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
    adjustment.value !== current.value.adjustmentQuantity,
);
const dirty = computed(() =>
  Boolean(canEdit.value && (personnelId.value || changed.value || reason.value.trim())),
);
const reads = useLatestReadRequest(() => (refreshing.value = false));
const mutation = useTrackingSubmission<TrackingCard>(props.scope, (card) =>
  Boolean(
    card.id === current.value.cardId &&
    card.version > current.value.cardVersion &&
    card.visits?.some(
      (visit) =>
        visit.id === current.value.visitId &&
        visit.operatorId === operatorId.value &&
        visit.inputQuantity === input.value &&
        visit.scrapQuantity === scrap.value &&
        visit.adjustmentQuantity === adjustment.value,
    ),
  ),
);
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

const history = useChangeHistory(
  computed(() => props.report.visitId),
  { isCurrent: props.scope.isCurrent, isActive: () => props.visible && props.scope.isActive() },
  async (id, pagination, signal) =>
    (
      await listProductionTrackingReportCorrections(id, pagination, {
        signal,
        skipErrorHandling: true,
      })
    ).data,
  (row) => ({
    ...changeHistoryEntryMeta({
      id: row.id,
      actorId: row.createdBy,
      actorName: null,
      createdAt: row.createdAt,
    }),
    title: '更正报工',
    fields: [
      {
        label: '操作员',
        before: trackingPersonnelLabel(row.previousOperatorCode, row.previousOperatorName),
        after: trackingPersonnelLabel(row.operatorCode, row.operatorName),
      },
      {
        label: '投入量',
        before: trackingQuantity(row.previousInputQuantity),
        after: trackingQuantity(row.inputQuantity),
      },
      {
        label: '报废量',
        before: trackingQuantity(row.previousScrapQuantity),
        after: trackingQuantity(row.scrapQuantity),
      },
      {
        label: '复点增减',
        before: trackingQuantity(row.previousAdjustmentQuantity),
        after: trackingQuantity(row.adjustmentQuantity),
      },
      {
        label: '报工量',
        before: trackingQuantity(row.previousReportedQuantity),
        after: trackingQuantity(row.reportedQuantity),
      },
      { label: '更正组长', after: trackingPersonnelLabel(row.personnelCode, row.personnelName) },
    ].filter((field) => field.before !== field.after),
    reason: row.reason,
  }),
);

async function reloadReport(): Promise<void> {
  if (!props.visible || !props.scope.isCurrent() || !reads.isActive() || submitting.value) return;
  const report = current.value;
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
    if (adjustment.value === report.adjustmentQuantity)
      adjustmentText.value = String(visit.adjustmentQuantity);
    current.value = {
      ...report,
      cardVersion: card.version,
      inputQuantity: visit.inputQuantity,
      scrapQuantity: visit.scrapQuantity,
      adjustmentQuantity: visit.adjustmentQuantity,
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

function accept(card: TrackingCard | undefined): void {
  if (!card) return;
  lastTrackingChange.value = { taskId: card.taskId, cardId: card.id };
  if (props.visible) ElMessage.success('报工已更正');
  emit('saved');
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
  reasonError.value = comment ? '' : '请填写更正原因。';
  if (
    !leader ||
    !operator ||
    !comment ||
    input.value === null ||
    scrap.value === null ||
    adjustment.value === null ||
    reportedError.value
  )
    return;
  if (!changed.value) {
    unchangedError.value = scrapped.value
      ? '请选择与原操作员不同的人员。'
      : '请修改操作员、投入量、报废量或复点增减。';
    return;
  }
  const body = {
    version: report.cardVersion,
    personnelId: leader,
    operatorId: operator,
    inputQuantity: input.value,
    scrapQuantity: scrap.value,
    adjustmentQuantity: adjustment.value,
    reason: comment,
  };
  accept(
    await mutation.submit((options) =>
      correctProductionTrackingReport(report.visitId, body, options),
    ),
  );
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
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  column-gap: 16px;
}
.fields :deep(.el-input-number) {
  width: 100%;
}
.fields :deep(.el-form-item__error) {
  position: static;
  line-height: 1.4;
}
</style>
