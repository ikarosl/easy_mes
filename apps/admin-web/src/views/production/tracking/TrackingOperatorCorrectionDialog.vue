<template>
  <RouteDialog
    :model-value="visible"
    :title="canEdit ? '更正操作工' : '查看操作工更正记录'"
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
          <el-descriptions-item label="追踪卡">{{ report.cardNo }}</el-descriptions-item>
          <el-descriptions-item label="工序">
            {{ report.stepOrder }}. {{ report.stepName }}
          </el-descriptions-item>
          <el-descriptions-item label="报工结果">
            {{ trackingCompletionLabel(report.completionKind) }}
          </el-descriptions-item>
          <el-descriptions-item label="报工量">
            {{ trackingQuantity(report.reportedQuantity, report.unit) }}
          </el-descriptions-item>
          <el-descriptions-item label="报工组长">
            {{ trackingPersonnelLabel(report.reportLeaderCode, report.reportLeaderName) }}
          </el-descriptions-item>
          <el-descriptions-item label="完成时间">
            {{ trackingTime(report.completedAt) }}
          </el-descriptions-item>
          <el-descriptions-item
            :label="canEdit ? '原操作工' : '操作工'"
            :span="2"
          >
            {{ trackingPersonnelLabel(current.operatorCode, current.operatorName) }}
          </el-descriptions-item>
        </el-descriptions>
        <el-alert
          v-if="expired"
          title="该工序已完成满 48 小时，可查看更正记录。"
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
            label="更正后操作工"
            :error="operatorError"
            required
          >
            <TrackingCandidatePicker
              v-model="operatorId"
              kind="personnel"
              category="operator"
              :scope="scope"
              :disabled="locked"
              search-placeholder="请选择操作工"
              @selected="operatorError = ''"
            />
          </el-form-item>
          <el-form-item
            label="更正原因"
            :error="reasonError"
            required
          >
            <el-input
              v-model="reason"
              type="textarea"
              :rows="3"
              :maxlength="taskTextLimit"
              show-word-limit
              @input="reasonError = ''"
            />
          </el-form-item>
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
import { taskTextLimit, workbenchPermissions } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, useId, watch, watchEffect } from 'vue';
import { useRoute } from 'vue-router';
import {
  correctProductionTrackingOperator,
  getProductionTrackingCard,
  listProductionTrackingOperatorCorrections,
} from '../../../api/generated/production-tracking';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useChangeHistory } from '../../../composables/use-change-history';
import { useAuthStore } from '../../../stores/auth';
import { changeHistoryEntryMeta } from '../../../utils/change-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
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
const operatorId = ref<string | null>(null);
const reason = ref('');
const personnelError = ref('');
const operatorError = ref('');
const reasonError = ref('');
const readError = ref('');
const refreshing = ref(false);
const expired = ref(false);
const correctionWindowMs = 48 * 60 * 60 * 1000;
watchEffect((onCleanup) => {
  const remaining = Date.parse(props.report.completedAt) + correctionWindowMs - Date.now();
  expired.value = remaining <= 0;
  if (remaining > 0 && props.report.canCorrectOperator) {
    const timer = setTimeout(() => (expired.value = true), remaining);
    onCleanup(() => clearTimeout(timer));
  }
});
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const canEdit = computed(
  () => canOperate.value && props.report.canCorrectOperator && !expired.value,
);
const dirty = computed(() =>
  Boolean(canEdit.value && (personnelId.value || operatorId.value || reason.value.trim())),
);
const reads = useLatestReadRequest(() => (refreshing.value = false));
const mutation = useTrackingSubmission<TrackingCard>(props.scope, (card) =>
  Boolean(
    card.id === current.value.cardId &&
    card.version > current.value.cardVersion &&
    card.visits?.some(
      (visit) => visit.id === current.value.id && visit.operatorId === operatorId.value,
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
  computed(() => props.report.id),
  { isCurrent: props.scope.isCurrent, isActive: () => props.visible && props.scope.isActive() },
  async (id, pagination, signal) =>
    (
      await listProductionTrackingOperatorCorrections(id, pagination, {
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
    title: '更正操作工',
    fields: [
      {
        label: '操作工',
        before: trackingPersonnelLabel(row.previousOperatorCode, row.previousOperatorName),
        after: trackingPersonnelLabel(row.operatorCode, row.operatorName),
      },
      { label: '更正组长', after: trackingPersonnelLabel(row.personnelCode, row.personnelName) },
    ],
    reason: row.reason,
  }),
);

async function reloadReport(): Promise<void> {
  if (!props.visible || !props.scope.isCurrent() || !reads.isActive() || submitting.value) return;
  const report = props.report;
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
    const visit = card.visits.find((item) => item.id === report.id);
    if (!visit?.completedAt) {
      readError.value = '未查到这笔报工，请刷新报工历史。';
      return;
    }
    current.value = {
      ...report,
      cardVersion: card.version,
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
  if (props.visible) ElMessage.success('操作工已更正');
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
  operatorError.value = !operator
    ? '请选择更正后操作工。'
    : operator === report.operatorId
      ? '请选择与原操作工不同的人员。'
      : '';
  reasonError.value = comment ? '' : '请填写更正原因。';
  if (!leader || !operator || operatorError.value || !comment) return;
  const body = {
    version: report.cardVersion,
    personnelId: leader,
    operatorId: operator,
    reason: comment,
  };
  accept(
    await mutation.submit((options) => correctProductionTrackingOperator(report.id, body, options)),
  );
}
</script>

<style scoped>
.report-detail {
  display: grid;
  gap: 16px;
  overflow-wrap: anywhere;
}
</style>
