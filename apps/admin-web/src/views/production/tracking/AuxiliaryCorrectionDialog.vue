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
          <el-descriptions-item label="生产任务">{{ report.taskNo }}</el-descriptions-item>
          <el-descriptions-item label="报工时间">{{
            trackingTime(report.completedAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="登记组长">{{
            trackingPersonnelLabel(report.reportLeaderCode, report.reportLeaderName)
          }}</el-descriptions-item>
          <el-descriptions-item label="投入量">{{
            trackingQuantity(report.inputQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="报废量">{{
            trackingQuantity(report.scrapQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="报工量">{{
            trackingQuantity(report.reportedQuantity)
          }}</el-descriptions-item>
          <el-descriptions-item label="工序">{{ reportStepLabel(report) }}</el-descriptions-item>
          <el-descriptions-item label="操作员">{{ originalOperator }}</el-descriptions-item>
        </el-descriptions>
        <el-alert
          v-if="expired"
          title="该笔报工已满 48 小时，可查看更正记录。"
          type="info"
          :closable="false"
          show-icon
        />
        <TrackingSubmissionNotice
          :message="failure"
          :unconfirmed="unconfirmed"
          :retryable="retryable && canOperate"
          :conflict="conflict"
          :busy="submitting"
          allow-discard
          can-refresh
          @retry="retry"
          @discard="discard"
          @refresh="refreshAndClose"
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
              required
            >
              <TrackingCandidatePicker
                v-model="leaderId"
                kind="personnel"
                category="leader"
                :scope="scope"
                :disabled="locked"
                search-placeholder="请选择组长"
              />
            </el-form-item>
            <el-form-item
              label="操作员"
              required
            >
              <TrackingCandidatePicker
                v-model="operatorId"
                kind="personnel"
                :known-label="originalOperator"
                :scope="scope"
                :disabled="locked"
                search-placeholder="请选择操作员"
              />
            </el-form-item>
            <el-form-item
              label="工序"
              required
            >
              <AuxiliaryStepSelect
                v-model="stepId"
                :task-id="report.taskId"
                :scope="scope"
                :disabled="locked"
                :report="report"
              />
            </el-form-item>
            <el-form-item
              label="投入量"
              required
            >
              <ProductionQuantityInput
                v-model="quantity"
                :disabled="locked"
                placeholder="输入数量"
              />
            </el-form-item>
            <el-form-item
              label="报废量"
              required
            >
              <ProductionQuantityInput
                v-model="scrap"
                :minimum="0"
                :disabled="locked"
              />
            </el-form-item>
            <el-form-item label="报工量"
              ><strong>{{ expectedWorkQuantity(quantity, scrap) ?? '—' }}</strong></el-form-item
            >
          </div>
          <el-form-item
            label="更正原因"
            required
          >
            <el-input
              v-model="reason"
              type="textarea"
              :rows="2"
              :maxlength="taskTextLimit"
              show-word-limit
            />
          </el-form-item>
          <el-alert
            v-if="validationError"
            :title="validationError"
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
import { taskTextLimit, workbenchPermissions } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, useId, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  correctAuxiliaryReport,
  listAuxiliaryCorrections,
} from '../../../api/generated/production-tracking';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useChangeHistory } from '../../../composables/use-change-history';
import { useAuthStore } from '../../../stores/auth';
import { changeHistoryEntryMeta } from '../../../utils/change-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import {
  parseProductionQuantity,
  invalidProductionQuantityMessage,
  expectedWorkQuantity,
} from '../production-quantity';
import AuxiliaryStepSelect from './AuxiliaryStepSelect.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  reportStepLabel,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingTime,
} from './tracking-presentation';
import {
  lastTrackingChange,
  useTrackingCloseGuard,
  useAuxiliaryCorrectionWindow,
  type AuxiliaryReport,
} from './tracking-requests';
import { useTrackingSubmission } from './use-tracking-submission';

const props = defineProps<{
  report: AuxiliaryReport;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const formId = useId();
const auth = useAuthStore();
const original = props.report;
const originalOperator = trackingPersonnelLabel(original.operatorCode, original.operatorName);
const originalStepId = original.stepId ?? original.processStepId;
const leaderId = ref<string | null>(null);
const operatorId = ref<string | null>(original.operatorId);
const stepId = ref(originalStepId);
const quantity = ref(String(original.inputQuantity));
const scrap = ref(String(original.scrapQuantity));
const reason = ref('');
const validationError = ref('');
watch([leaderId, operatorId, stepId, quantity, scrap, reason], () => (validationError.value = ''));
const canCorrectAuxiliary = useAuxiliaryCorrectionWindow(() => [original]);
const expired = computed(() => !canCorrectAuxiliary(original));
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const canEdit = computed(() => canOperate.value && !expired.value);
const changed = computed(
  () =>
    operatorId.value !== original.operatorId ||
    stepId.value !== originalStepId ||
    parseProductionQuantity(quantity.value) !== original.inputQuantity ||
    parseProductionQuantity(scrap.value, 0) !== original.scrapQuantity,
);
const dirty = computed(
  () => canEdit.value && Boolean(leaderId.value || reason.value.trim() || changed.value),
);
const submission = useTrackingSubmission<{ id: string }>(
  props.scope,
  (data) => data.id === original.id,
);
const { submitting, failure, unconfirmed, retryable, conflict } = submission;
const locked = computed(() => submitting.value || unconfirmed.value || conflict.value);
useTrackingCloseGuard(
  useRoute().name === 'production-workbench' ? 'production-workbench' : 'production-tracking',
  () => (submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean'),
);

const history = useChangeHistory(
  computed(() => original.id),
  { isCurrent: props.scope.isCurrent, isActive: () => props.visible && props.scope.isActive() },
  async (id, pagination, signal) =>
    (await listAuxiliaryCorrections(id, pagination, { signal, skipErrorHandling: true })).data,
  (row) => ({
    ...changeHistoryEntryMeta({
      id: row.id,
      actorId: row.createdBy,
      actorName: null,
      createdAt: row.createdAt,
    }),
    title: '更正辅助报工',
    fields: [
      { label: '操作员', before: row.previousOperator, after: row.operator },
      { label: '工序', before: row.previousStep, after: row.step },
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
        label: '报工量',
        before: trackingQuantity(row.previousQuantity),
        after: trackingQuantity(row.quantity),
      },
      {
        label: '更正组长',
        before: undefined,
        after: trackingPersonnelLabel(row.personnelCode, row.personnelName),
      },
    ].filter((field) => field.before !== field.after),
    reason: row.reason,
  }),
);

async function requestClose() {
  if (await submission.confirmDiscard(dirty.value)) emit('close');
}
function refreshAndClose() {
  lastTrackingChange.value = { taskId: original.taskId };
  emit('close');
}
async function discard() {
  if (await submission.confirmDiscard(false)) refreshAndClose();
}
function accept(result: { id: string } | undefined) {
  if (!result) return;
  if (props.visible) ElMessage.success('辅助报工已更正');
  refreshAndClose();
}
async function retry() {
  if (props.visible && canOperate.value) accept(await submission.retry());
}
async function save() {
  if (!props.visible || !canEdit.value || locked.value) return;
  const amount = parseProductionQuantity(quantity.value);
  const personnelId = leaderId.value;
  const operator = operatorId.value;
  if (!personnelId || !operator || !stepId.value) {
    validationError.value = '请选择更正组长、操作员和工序';
    return;
  }
  if (amount === null) {
    validationError.value = invalidProductionQuantityMessage;
    return;
  }
  const scrapQuantity = parseProductionQuantity(scrap.value, 0);
  if (scrapQuantity === null || scrapQuantity > amount) {
    validationError.value = '报废量须为 0 至投入量之间的整数。';
    return;
  }
  if (!changed.value || !reason.value.trim()) {
    validationError.value = changed.value ? '请填写更正原因' : '请修改操作员、工序、投入量或报废量';
    return;
  }
  const body = {
    personnelId,
    operatorId: operator,
    ...(original.stepId === null ? { processStepId: stepId.value } : { stepId: stepId.value }),
    inputQuantity: amount,
    scrapQuantity,
    reason: reason.value.trim(),
    latestCorrectionId: original.latestCorrectionId,
  };
  accept(await submission.submit((options) => correctAuxiliaryReport(original.id, body, options)));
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
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  column-gap: 16px;
}
.fields :deep(.el-input-number) {
  width: 100%;
}
</style>
