<template>
  <RouteDialog
    :model-value="visible"
    title="追踪卡详情"
    width="min(1000px, 75vw)"
    :before-close="requestClose"
  >
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    />
    <el-skeleton
      v-if="loading && !card"
      :rows="6"
      animated
    />
    <div
      v-else-if="card"
      v-loading="loading"
      class="card-evidence"
    >
      <div class="evidence-heading">
        <div class="identity">
          <strong class="card-number">{{ card.cardNo }}</strong>
          <p class="identity-subtitle">
            {{ card.productCode }} · {{ card.productName }} · 任务 {{ card.taskNo }} · 当前剩余
            <strong>{{ trackingQuantity(card.quantity, card.unit) }}</strong>
          </p>
        </div>
        <div class="status-tags">
          <el-tag :type="trackingCardStatus(card).type">{{
            trackingCardStatus(card).label
          }}</el-tag>
          <el-tag
            type="info"
            effect="plain"
            >{{ card.currentStepName || '尚未到站' }}</el-tag
          >
          <el-tag
            v-if="card.abnormalityCount"
            type="warning"
            effect="plain"
            >异常 {{ card.abnormalityCount }} 条</el-tag
          >
        </div>
      </div>
      <el-alert
        v-if="card.status === 'voided'"
        :title="`作废原因 ${card.voidReason || '—'}`"
        type="info"
        :closable="false"
        show-icon
      />
      <el-alert
        v-else-if="card.status === 'scrapped'"
        title="本盘已整盘报废，可查看下方异常与报废实物码。"
        type="error"
        :closable="false"
        show-icon
      />
      <el-descriptions
        :column="2"
        border
      >
        <el-descriptions-item label="已确认产出"
          ><strong>{{ trackingOutputText(card) }}</strong></el-descriptions-item
        >
        <el-descriptions-item label="工单">{{ card.workOrderNo || '—' }}</el-descriptions-item>
        <el-descriptions-item label="建卡组长">{{
          trackingPersonnelLabel(card.personnelCode, card.personnelName)
        }}</el-descriptions-item>
        <el-descriptions-item label="建卡时间">{{
          trackingTime(card.createdAt)
        }}</el-descriptions-item>
        <el-descriptions-item
          v-if="card.voidedAt"
          label="作废时间"
          :span="2"
          >{{ trackingTime(card.voidedAt) }}</el-descriptions-item
        >
        <el-descriptions-item
          v-if="card.remark"
          label="备注"
          :span="2"
          ><span class="description">{{ card.remark }}</span></el-descriptions-item
        >
      </el-descriptions>
      <el-space
        v-if="canManage || canConfirmOutput"
        wrap
      >
        <el-button
          v-if="canConfirmOutput"
          type="primary"
          :disabled="childOpen"
          @click="outputOpen = true"
          >登记产出</el-button
        >
        <el-button
          v-if="canManage"
          :disabled="!ready"
          @click="openAction('adjust')"
          >调整盘量</el-button
        >
        <el-button
          v-if="canManage"
          :disabled="!canVoid"
          type="danger"
          plain
          @click="openAction('void')"
          >作废追踪卡</el-button
        >
        <InlineHint
          v-if="
            canManage &&
            card.voidBlockedReason &&
            card.status !== 'voided' &&
            card.status !== 'scrapped'
          "
          tone="warning"
          role="status"
          >{{ card.voidBlockedReason }}</InlineHint
        >
      </el-space>
      <TrackingCardRecords
        ref="records"
        :card="card"
        :scope="scope"
        :visible="visible"
        :steps="steps"
        :can-report="canOperate"
        :can-correct-scrap="scrapAllowed"
        :actions-disabled="!ready"
        @report="openAction('abnormality')"
        @scrap="openScrap"
      />
    </div>
    <template #footer>
      <el-button
        :disabled="childOpen"
        @click="requestClose"
        >关闭</el-button
      >
      <el-button
        :disabled="!card || childOpen"
        @click="labelsOpen = true"
        >条码 / 打印</el-button
      >
      <el-button
        :disabled="childOpen"
        :loading="loading"
        @click="refresh"
        >刷新详情</el-button
      >
    </template>
  </RouteDialog>
  <ProductionOutputDialog
    v-if="outputOpen && card"
    :task-id="card.taskId"
    :initial-card-no="card.cardNo"
    :scope="scope"
    :visible="visible"
    :route-name="routeName"
    @close="outputOpen = false"
  />
  <TrackingCardActionDialog
    v-if="action && card"
    :action="action"
    :card="card"
    :scope="scope"
    :visible="visible"
    :route-name="routeName"
    :fixed-personnel-id="fixedPersonnelId"
    :fixed-personnel-label="fixedPersonnelLabel"
    :load-card="action === 'void' ? loadCard : undefined"
    @close="actionClosed"
    @saved="actionSaved"
  />
  <TrackingLabelDialog
    v-if="labelsOpen && card"
    :visible="visible"
    :card="card"
    :route-name="routeName"
    @update:visible="labelsOpen = $event"
    @settings="$emit('settings')"
  />
  <TrackingScrapCorrectionDialog
    v-if="scrapTarget"
    :target="scrapTarget"
    :can-operate="canCorrectScrap"
    :scope="scope"
    :visible="visible"
    :route-name="routeName"
    :fixed-personnel-id="fixedPersonnelId"
    :fixed-personnel-label="fixedPersonnelLabel"
    @close="scrapTarget = undefined"
  />
</template>

<script setup lang="ts">
import { productionOutputPermissions } from '@mes/contracts/production';
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { getProductionTrackingCard } from '../../../api/generated/production-tracking';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import ProductionOutputDialog from '../output/ProductionOutputDialog.vue';
import { lastTaskChange } from '../tasks/task-changes';
import TrackingCardActionDialog from './TrackingCardActionDialog.vue';
import TrackingCardRecords from './TrackingCardRecords.vue';
import TrackingLabelDialog from './TrackingLabelDialog.vue';
import TrackingScrapCorrectionDialog from './TrackingScrapCorrectionDialog.vue';
import {
  canCorrectTrackingScrap,
  canUseTrackingCard,
  trackingCardStatus,
  trackingOutputText,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingTime,
  type TrackingCardAction,
} from './tracking-presentation';
import {
  lastTrackingChange,
  type TrackingAbnormality,
  type TrackingCard,
  type TrackingWorkbench,
  type useTrackingPageScope,
} from './tracking-requests';
import type { TrackingScrapTarget } from './use-tracking-scrap-correction';
import { useTrackingWorkbench } from './use-tracking-workbench';

const props = defineProps<{
  cardId: string;
  visible: boolean;
  scope: ReturnType<typeof useTrackingPageScope>['scope'];
  routeName: 'production-tracking' | 'production-workbench';
  workbench?: TrackingWorkbench | null;
  canManage?: boolean;
  canOperate?: boolean;
  canCorrectScrap: boolean;
  fixedPersonnelId?: string | null;
  fixedPersonnelLabel?: string;
  initialAction?: TrackingCardAction;
}>();
const emit = defineEmits<{ close: []; settings: [] }>();
const auth = useAuthStore();
const card = shallowRef<TrackingCard>();
const loading = ref(false);
const error = ref('');
const action = ref<TrackingCardAction>();
const labelsOpen = ref(false);
const outputOpen = ref(false);
const scrapTarget = shallowRef<TrackingScrapTarget>();
const childOpen = computed(() =>
  Boolean(action.value || labelsOpen.value || scrapTarget.value || outputOpen.value),
);
const records = useTemplateRef<{ refresh: () => void }>('records');
let needsRefresh = false;
const reads = useLatestReadRequest(() => {
  if (loading.value) needsRefresh = true;
  loading.value = false;
});
let initialAction = props.initialAction;

const selectedTaskId = computed(() =>
  card.value && props.workbench?.task.id !== card.value.taskId ? card.value.taskId : null,
);
const {
  context: ownContext,
  loading: contextLoading,
  error: contextError,
  refresh: refreshContext,
} = useTrackingWorkbench(selectedTaskId, props.scope);
const context = computed(() =>
  props.workbench?.task.id === card.value?.taskId ? props.workbench : ownContext.value,
);
const steps = computed(() => context.value?.steps ?? []);
const ready = computed(() =>
  Boolean(
    card.value &&
    !loading.value &&
    !error.value &&
    !contextLoading.value &&
    !contextError.value &&
    context.value?.task.status === 'doing' &&
    canUseTrackingCard(card.value),
  ),
);
const canConfirmOutput = computed(
  () =>
    auth.hasPermission(productionOutputPermissions.confirm) &&
    context.value?.task.taskType === 'mass_production' &&
    ready.value &&
    card.value?.requiredStepsCompleted &&
    card.value.status === 'in_progress',
);
const canVoid = computed(
  () => Boolean(props.canManage) && ready.value && card.value?.voidBlockedReason === null,
);
const scrapAllowed = computed(
  () =>
    Boolean(card.value && canCorrectTrackingScrap(card.value)) &&
    props.canCorrectScrap &&
    !loading.value &&
    !error.value,
);

async function loadCard(): Promise<TrackingCard | undefined> {
  if (!props.scope.isCurrent()) return;
  if (!props.visible || !reads.isActive()) {
    needsRefresh = true;
    return;
  }
  const id = props.cardId;
  const read = reads.begin(() => props.scope.isCurrent() && props.visible && props.cardId === id);
  loading.value = true;
  error.value = '';
  needsRefresh = false;
  try {
    const { data } = await getProductionTrackingCard(id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (read.isCurrent()) {
      const sameVersion = card.value?.version === data.version;
      card.value = data;
      if (sameVersion) records.value?.refresh();
      return data;
    }
  } catch (cause) {
    if (!read.isCurrent()) return;
    error.value = '追踪卡详情未加载，请刷新重试。';
    props.scope.showReadError(cause);
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

function refresh(): void {
  void loadCard();
  void refreshContext();
}
function openAction(target: TrackingCardAction): void {
  if (!ready.value || childOpen.value) return;
  if (target === 'abnormality' ? !props.canOperate : !props.canManage) return;
  if (target === 'void' && !canVoid.value) return;
  action.value = target;
}
function openScrap(record: TrackingAbnormality, editable: boolean): void {
  const current = card.value;
  if (
    !current ||
    childOpen.value ||
    record.cardId !== current.id ||
    record.resolution !== 'scrap' ||
    (editable && !scrapAllowed.value)
  )
    return;
  scrapTarget.value = {
    cardId: current.id,
    cardNo: current.cardNo,
    abnormalityId: record.id,
    editable,
  };
}
function requestClose(): void {
  if (!childOpen.value) emit('close');
}
function actionClosed(refreshNeeded: boolean): void {
  action.value = undefined;
  if (refreshNeeded) void loadCard();
}
function actionSaved(): void {
  action.value = undefined;
}

watch(ready, (allowed) => {
  if (!allowed || !initialAction) return;
  openAction(initialAction);
  initialAction = undefined;
});
watch(lastTrackingChange, (change) => {
  if (change?.cardId === props.cardId || (!change?.cardId && change?.taskId === card.value?.taskId))
    void loadCard();
});
watch(lastTaskChange, (change) => {
  if (card.value && change?.taskId === card.value.taskId) void loadCard();
});
watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      if (needsRefresh || (!card.value && !loading.value && !error.value)) void loadCard();
    } else {
      if (loading.value) needsRefresh = true;
      reads.invalidate();
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.card-evidence {
  display: grid;
  gap: 16px;
  min-height: 120px;
}
.evidence-heading,
.status-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.evidence-heading {
  justify-content: space-between;
}
.evidence-heading {
  align-items: flex-start;
}
.identity {
  flex: 1 1 440px;
  min-width: 0;
}
.card-number {
  color: var(--el-text-color-primary);
  font-size: 18px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.identity-subtitle {
  margin: 8px 0 0;
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.identity-subtitle strong {
  color: var(--el-text-color-primary);
}
.status-tags {
  justify-content: flex-end;
  max-width: 100%;
}
.status-tags :deep(.el-tag) {
  max-width: 100%;
  height: auto;
  min-height: 24px;
  white-space: normal;
  line-height: 1.6;
}
.description {
  margin: 8px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
</style>
