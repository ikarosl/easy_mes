<template>
  <div class="current-card-block">
    <section
      v-if="card"
      class="current-card"
      aria-live="polite"
      :aria-busy="savingVisit"
    >
      <div class="current-card-heading">
        <div class="current-status">
          <span>当前盘</span>
          <el-tag :type="trackingCardStatus(card).type">{{
            trackingCardStatus(card).label
          }}</el-tag>
        </div>
        <el-button
          link
          :disabled="disabled"
          @click="$emit('clear')"
          >清空当前显示</el-button
        >
      </div>
      <p
        v-if="resultLabel"
        class="scan-result"
      >
        {{ resultLabel }}
      </p>
      <el-alert
        v-if="previousStepPending"
        title="上一道工序尚未完工，请先完成该工序的报工"
        type="warning"
        :closable="false"
        show-icon
      >
        <el-button
          v-if="canOpenPreviousStep"
          type="primary"
          link
          :disabled="disabled"
          @click="$emit('previous-step')"
          >去完成上一道工序</el-button
        >
      </el-alert>
      <el-alert
        v-else-if="canResumeNextStep"
        title="上一道工序已报工，可以继续办理下一道工序"
        type="success"
        :closable="false"
        show-icon
      >
        <el-button
          type="primary"
          link
          :disabled="disabled"
          @click="$emit('resume-next-step')"
          >回到下一道工序</el-button
        >
      </el-alert>
      <el-alert
        v-if="attention"
        :title="attention.message"
        :type="attention.type"
        :closable="false"
        show-icon
      />
      <div class="card-details">
        <div>
          <div class="card-number">{{ card.cardNo }}</div>
          <div class="task-identity">
            {{ card.taskNo }} · {{ card.productCode }} / {{ card.productName }}
          </div>
        </div>
        <div class="card-detail">
          <span>本盘当前工序</span>
          <strong>{{ card.currentStepName || '尚未到站' }}</strong>
        </div>
        <div class="card-facts">
          <div class="card-detail">
            <span>当前剩余盘量</span>
            <strong class="card-quantity"
              >{{ formatQuantity(card.quantity) }}<small>{{ card.unit }}</small></strong
            >
          </div>
          <div class="card-detail">
            <span>随盘异常</span>
            <el-button
              v-if="card.abnormalityCount"
              link
              type="primary"
              @click="$emit('detail')"
            >
              {{ card.abnormalityCount }} 条 · 查看异常
            </el-button>
            <strong v-else>无随盘异常</strong>
          </div>
        </div>
        <div
          v-if="currentVisit"
          class="visit-operator"
        >
          <div class="operator-field">
            <label
              v-if="canEditOperator"
              for="workbench-operator"
              >本工序操作员</label
            >
            <span v-else>本工序操作员</span>
            <TrackingCandidatePicker
              v-if="canEditOperator"
              id="workbench-operator"
              :key="currentVisit.id"
              :model-value="currentVisit.operatorId ?? null"
              kind="personnel"
              :scope="scope"
              :known-label="operatorLabel"
              :clearable="false"
              :disabled="disabled"
              search-placeholder="请选择操作员"
              @update:model-value="chooseOperator"
            />
            <strong v-else>{{ currentVisit.operatorId ? operatorLabel : '未登记' }}</strong>
          </div>
          <div
            v-if="canEditOperator && recentOperators.length"
            class="recent-operators"
          >
            <span>最近使用</span>
            <el-button
              v-for="operator in recentOperators"
              :key="operator.id"
              size="small"
              :disabled="disabled || operator.id === currentVisit.operatorId"
              @click="chooseOperator(operator.id)"
              >{{ operator.name }} · {{ operator.code }}</el-button
            >
          </div>
          <p
            v-if="savingVisit"
            class="visit-summary"
          >
            正在保存本工序记录…
          </p>
          <p class="visit-summary">
            <span>投入量 {{ trackingQuantity(currentVisit.inputQuantity) }}</span>
            <span>报废量 {{ trackingQuantity(currentVisit.scrapQuantity) }}</span>
            <span v-if="currentVisit.adjustmentQuantity"
              >复点增减 {{ trackingQuantity(currentVisit.adjustmentQuantity) }}</span
            >
            <strong v-if="!currentVisit.completedAt"
              >预计报工量 {{ trackingQuantity(card.quantity) }}</strong
            >
          </p>
          <p
            v-if="currentVisit.completedAt"
            class="visit-summary"
          >
            <span v-if="currentVisit.completionKind === 'scrapped'">整盘报废</span>
            <span v-else>报工 {{ trackingQuantity(currentVisit.reportedQuantity) }}</span>
            <span v-if="currentVisit.reportLeaderName"
              >办理组长
              {{
                trackingPersonnelLabel(currentVisit.reportLeaderCode, currentVisit.reportLeaderName)
              }}</span
            >
            <time :datetime="currentVisit.completedAt">{{
              trackingTime(currentVisit.completedAt)
            }}</time>
          </p>
        </div>
      </div>
      <slot name="notice" />
      <div
        class="card-steps"
        aria-label="本盘工序流转"
      >
        <span
          v-for="step in steps.filter((item) => item.enabled || visits.has(item.id))"
          :key="step.id"
          class="card-step"
          :class="stepState(step)"
        >
          {{ step.stepOrder }}. {{ step.stepName }}{{ !step.enabled ? '（不随卡）' : '' }} ·
          {{ stepLabel(step) }}
        </span>
      </div>
      <p
        v-if="flowHint"
        class="flow-hint"
      >
        {{ flowHint }}
      </p>
      <TrackingItemMarkSummary :card="card" />
    </section>
    <section
      v-else
      class="scan-empty"
    >
      <span class="scan-illustration"
        ><el-icon><FullScreen /></el-icon
      ></span>
      <strong>{{ trayMode ? '等待扫描烤盘二维码' : '等待识别条形码标签' }}</strong>
      <p v-if="trayMode">
        扫已绑定的烤盘到站。首道随卡工序勾选「扫空盘自动建卡」后，扫空盘会按本盘数量建卡。
      </p>
      <p v-else>
        选择任务、工作工序与登记组长后扫码到站。现场建卡只能在首道随卡工序办理，后续工序沿用同一个追踪码。
      </p>
    </section>
    <div
      v-if="card"
      class="card-actions"
    >
      <el-button
        v-if="canEditOperator"
        type="primary"
        :disabled="disabled || !currentVisit?.operatorId"
        @click="$emit('complete')"
        >确认本工序报工</el-button
      >
      <el-button
        v-if="canReportAbnormality"
        type="warning"
        plain
        :disabled="disabled"
        @click="$emit('abnormality')"
        >上报异常</el-button
      >
      <el-button @click="$emit('detail')">查看追踪</el-button>
      <el-button
        v-if="canAdjust"
        link
        type="primary"
        :disabled="disabled"
        @click="$emit('adjust')"
      >
        {{ trackingActionLabels.adjust }}
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FullScreen } from '@element-plus/icons-vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { formatQuantity } from '../work-orders/work-order-presentation';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingItemMarkSummary from './TrackingItemMarkSummary.vue';
import {
  trackingActionLabels,
  trackingCardStatus,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingTime,
} from './tracking-presentation';
import type { TrackingCard, TrackingStep } from './tracking-requests';
import type { WorkbenchRecentOperator } from './use-workbench-recent-operators';

const props = defineProps<{
  trayMode: boolean;
  card: TrackingCard | null;
  steps: TrackingStep[];
  scope: WorkOrderPageScope;
  recentOperators: WorkbenchRecentOperator[];
  resultLabel: string;
  readOnlyReason: string;
  disabled: boolean;
  canEditOperator: boolean;
  savingVisit: boolean;
  previousStepPending: boolean;
  canOpenPreviousStep: boolean;
  canResumeNextStep: boolean;
  canReportAbnormality: boolean;
  canAdjust: boolean;
}>();
const emit = defineEmits<{
  clear: [];
  detail: [];
  operator: [id: string];
  complete: [];
  'previous-step': [];
  'resume-next-step': [];
  abnormality: [];
  adjust: [];
}>();
const visits = computed(() => new Map(props.card?.visits.map((visit) => [visit.stepId, visit])));
const currentVisit = computed(() => visits.value.get(props.card?.currentStepId ?? ''));
const operatorLabel = computed(() =>
  trackingPersonnelLabel(currentVisit.value?.operatorCode, currentVisit.value?.operatorName),
);
function chooseOperator(id: string | null): void {
  if (id && !props.disabled && id !== currentVisit.value?.operatorId) emit('operator', id);
}
const attention = computed<{ type: 'error' | 'info'; message: string } | null>(() => {
  const card = props.card;
  if (!card) return null;
  if (card.status === 'voided')
    return { type: 'info', message: `本盘已人工作废：${card.voidReason || '—'}` };
  if (card.status === 'scrapped')
    return { type: 'error', message: '本盘已整盘报废，可查看随盘异常记录。' };
  return null;
});
const flowHint = computed(() => {
  const card = props.card;
  if (!card || props.previousStepPending || props.canResumeNextStep) return '';
  if (props.readOnlyReason) return props.readOnlyReason;
  if (card.status === 'voided' || card.status === 'scrapped' || card.status === 'completed')
    return '可打开追踪详情查看到站、报工与异常记录。';
  if (card.status === 'unused') return '追踪卡已生成，实物进入首道随卡工序时扫码到站。';
  if (currentVisit.value?.completedAt)
    return card.requiredStepsCompleted
      ? '核对整盘合格后，由生产人员在「生产任务 → 产出记录 → 登记产出」扫追踪卡号或从列表选卡。'
      : '本工序已报工，可以流转至下一道工序。';
  if (!currentVisit.value?.operatorId) return '请选择操作员，再核对盘量并确认报工。';
  return '请核对当前剩余盘量并确认报工。本盘随卡工序全部报工后，系统会自动解绑烤盘。';
});
function stepState(step: TrackingStep): 'is-scrapped' | 'is-completed' | 'is-current' | '' {
  const visit = visits.value.get(step.id);
  if (visit?.completionKind === 'scrapped') return 'is-scrapped';
  if (visit?.completedAt) return 'is-completed';
  return visit ? 'is-current' : '';
}
function stepLabel(step: TrackingStep): string {
  const state = stepState(step);
  if (state === 'is-scrapped') return '整盘报废';
  if (state === 'is-completed') return '已报工';
  return state === 'is-current' ? '待报工' : '待到站';
}
</script>

<style scoped>
.current-card,
.scan-empty {
  min-height: 250px;
  margin-top: 20px;
  padding: 20px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.current-card {
  container-type: inline-size;
  border: 1px solid var(--el-color-primary-light-5);
  background: var(--el-bg-color);
}
.current-card-heading,
.current-status {
  display: flex;
  align-items: center;
  gap: 8px;
}
.current-card-heading {
  justify-content: space-between;
  gap: 12px;
}
.current-status > span {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.current-card .el-alert {
  margin-top: 12px;
}
.scan-result {
  margin: 12px 0 0;
  color: var(--el-color-success);
  font-size: 14px;
  line-height: 1.6;
}
.card-number {
  color: var(--el-text-color-primary);
  font-size: 24px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.task-identity {
  margin-top: 6px;
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.card-details {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px 24px;
  margin-top: 14px;
}
@container (max-width: 420px) {
  .card-details {
    grid-template-columns: minmax(0, 1fr);
  }
}
.card-facts {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px 28px;
}
.card-detail {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
  min-width: 0;
  font-size: 14px;
  line-height: 1.6;
}
.card-detail > span {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.card-detail strong {
  color: var(--el-text-color-primary);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.card-detail .el-button {
  height: auto;
  font-size: 14px;
  white-space: normal;
}
.card-detail .card-quantity {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}
.card-quantity small {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
}
.visit-operator {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.operator-field {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  width: 100%;
}
.operator-field .remote-search-select {
  flex: 1 1 128px;
  min-width: 0;
  max-width: 200px;
}
.operator-field strong {
  font-size: 14px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.operator-field > label,
.operator-field > span,
.recent-operators > span,
.visit-summary {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.recent-operators,
.visit-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
.recent-operators .el-button {
  max-width: 100%;
  height: auto;
  margin: 0;
  white-space: normal;
}
.recent-operators .el-button :deep(span) {
  overflow-wrap: anywhere;
}
.visit-summary {
  margin: 0;
  line-height: 1.6;
}
.card-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 20px;
}
.card-step {
  padding: 5px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.6;
}
.card-step.is-current {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.card-step.is-completed {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
}
.card-step.is-scrapped {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}
.flow-hint {
  margin: 14px 0 0;
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.7;
}
.scan-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.scan-illustration {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  margin-bottom: 16px;
  border-radius: 16px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 32px;
}
.scan-empty > strong {
  color: var(--el-text-color-regular);
  font-size: 16px;
  font-weight: 500;
}
.scan-empty > p {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.8;
}
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.card-actions .el-button + .el-button {
  margin-left: 0;
}
</style>
