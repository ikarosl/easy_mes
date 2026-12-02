<template>
  <div class="current-card-block">
    <section
      v-if="card"
      class="current-card"
      aria-live="polite"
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
        v-if="attention"
        :title="attention.message"
        :type="attention.type"
        :closable="false"
        show-icon
      />
      <div class="card-number">{{ card.cardNo }}</div>
      <div class="task-identity">
        {{ card.taskNo }} · {{ card.productCode }} / {{ card.productName }}
      </div>
      <div class="card-details">
        <div class="card-detail">
          <span>本盘当前位置</span>
          <strong>{{ location }}</strong>
        </div>
        <div class="card-detail">
          <span>当前工作工序 / 登记人</span>
          <strong
            >{{ selectedStep?.stepName || '未选择工序' }} /
            {{ personnelName || '未选择人员' }}</strong
          >
        </div>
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
        class="card-steps"
        aria-label="本盘工序流转"
      >
        <span
          v-for="step in steps"
          :key="step.id"
          class="card-step"
          :class="stepState(step)"
        >
          {{ step.stepOrder }}. {{ step.stepName }} · {{ stepLabel(step) }}
        </span>
      </div>
      <p class="flow-hint">{{ flowHint }}</p>
      <TrackingItemMarkSummary :card="card" />
    </section>
    <section
      v-else
      class="scan-empty"
    >
      <span class="scan-illustration"
        ><el-icon><FullScreen /></el-icon
      ></span>
      <strong>等待识别条形码标签</strong>
      <p>选择任务、当前工序与登记人后扫码到站。<br />首工序可先建卡，后续工序沿用同一个追踪码。</p>
    </section>
    <div
      v-if="card"
      class="card-actions"
    >
      <el-button
        v-if="canReportAbnormality && card.isAtLastStep && card.status === 'in_progress'"
        type="primary"
        disabled
        title="本盘停在末站，接入终检产出后可确认。"
        >终检确认产出</el-button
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
import { formatQuantity } from '../work-orders/work-order-presentation';
import TrackingItemMarkSummary from './TrackingItemMarkSummary.vue';
import { trackingActionLabels, trackingCardStatus } from './tracking-presentation';
import type { TrackingCard, TrackingStep } from './tracking-requests';

const props = defineProps<{
  card: TrackingCard | null;
  steps: TrackingStep[];
  stepId: string;
  personnelName: string;
  resultLabel: string;
  readOnlyReason: string;
  disabled: boolean;
  canReportAbnormality: boolean;
  canAdjust: boolean;
}>();
defineEmits<{ clear: []; detail: []; abnormality: []; adjust: [] }>();
const selectedStep = computed(() => props.steps.find((step) => step.id === props.stepId));
const location = computed(() => {
  const card = props.card;
  if (!card) return '—';
  if (card.status === 'completed') return '已完成';
  if (card.status === 'scrapped') return '已整盘报废';
  if (card.status === 'voided') return '已人工作废';
  return card.currentStepName || '等待首站到站';
});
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
  if (!card) return '';
  if (props.readOnlyReason) return props.readOnlyReason;
  if (card.status === 'voided' || card.status === 'scrapped' || card.status === 'completed')
    return '可打开追踪详情查看到站、报工与异常记录。';
  if (card.status === 'unused') return '追踪卡已生成，实物进入首工序时扫码到站。';
  if (card.isAtLastStep) return '本盘已到达末站，等待确认。';
  return '本盘已到站。流转至下一工序后，由下一站扫码完成本站交接。';
});
function stepState(step: TrackingStep): 'is-completed' | 'is-current' | '' {
  const visit = props.card?.visits.find((item) => item.stepId === step.id);
  if (visit?.completedAt) return 'is-completed';
  return visit ? 'is-current' : '';
}
function stepLabel(step: TrackingStep): string {
  const state = stepState(step);
  if (state === 'is-completed') return '已交接';
  if (
    state === 'is-current' &&
    props.card?.isAtLastStep &&
    props.card.currentStepId === step.id &&
    props.card.status === 'in_progress'
  )
    return '待确认';
  return state === 'is-current' ? '已到站' : '待到站';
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
  margin-top: 14px;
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
  margin-top: 20px;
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
