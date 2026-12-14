<template>
  <RouteDialog
    :model-value="visible"
    :title="trackingActionLabels[action]"
    :width="marksVisible ? 'min(1000px, 75vw)' : 'min(640px, 75vw)'"
    :before-close="requestClose"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
  >
    <el-descriptions
      :column="2"
      border
      class="target-summary"
    >
      <el-descriptions-item label="追踪卡">{{ current.cardNo }}</el-descriptions-item>
      <el-descriptions-item label="当前剩余盘量">{{
        trackingQuantity(current.quantity, current.unit)
      }}</el-descriptions-item>
      <el-descriptions-item
        label="任务"
        :span="2"
        >{{ current.taskNo }} · {{ current.productName }}</el-descriptions-item
      >
    </el-descriptions>
    <TrackingSubmissionNotice
      :message="failure"
      :unconfirmed="unconfirmed"
      :retryable="retryable"
      :conflict="refreshNeeded"
      :busy="submitting || refreshing"
      can-refresh
      @retry="retryCommand"
      @refresh="refreshCard"
    />
    <el-alert
      v-if="!eligible"
      :title="blockedReason || '本卡的当前状态或工序已变化，请核对详情。'"
      type="warning"
      :closable="false"
      show-icon
    />
    <InlineHint
      v-if="action === 'void' && eligible"
      tone="warning"
      class="action-hint"
    >
      作废后本卡停止流转，正常实物码解除绑定，号码可重新使用。建卡与到站记录仍可查询，作废后无法恢复。
    </InlineHint>
    <InlineHint
      v-else-if="action === 'adjust'"
      tone="warning"
      class="action-hint"
    >
      请填写复点后的实际盘量。报废量填错了，请先更正报废。确认调整盘量后，即使调回原数，也不能再改此前登记的报废量。已确认的报工量保持不变。实物损坏请登记报废。
    </InlineHint>
    <el-form
      id="tracking-card-action"
      label-width="116px"
      :disabled="locked"
      @submit.prevent="save"
    >
      <el-form-item
        v-if="action !== 'void'"
        label="登记组长"
        :error="personnelError"
        required
      >
        <span v-if="fixedPersonnelId">{{ fixedPersonnelLabel || fixedPersonnelId }}</span>
        <TrackingCandidatePicker
          v-else
          v-model="personnelId"
          kind="personnel"
          :scope="scope"
          category="leader"
          :disabled="locked"
          search-placeholder="请选择组长"
        />
      </el-form-item>
      <template v-if="action === 'abnormality'">
        <el-form-item label="发现工序">{{ current.currentStepName || '尚未到站' }}</el-form-item>
        <el-form-item label="发现工序操作员">
          {{ trackingPersonnelLabel(discoveryVisit?.operatorCode, discoveryVisit?.operatorName) }}
        </el-form-item>
        <el-form-item label="关联工序">
          <el-select
            v-model="stepId"
            clearable
            placeholder="不确定时可留空"
          >
            <el-option
              v-for="visit in current.visits"
              :key="visit.stepId"
              :value="visit.stepId"
              :label="`${visit.stepOrder}. ${visit.stepName}`"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          label="异常数量"
          :error="quantityError"
          required
        >
          <div class="quantity-field">
            <ProductionQuantityInput v-model="quantityText" /> <span>{{ current.unit }}</span>
          </div>
        </el-form-item>
        <el-form-item
          label="异常描述"
          :error="labelsError"
          required
        >
          <TrackingAbnormalityLabels
            v-model="labels"
            :input-value="labelInput"
            :options="labelOptions"
            :loading="labelSearch.loading.value"
            :error="labelSearch.failed.value"
            :has-loaded="labelsLoaded"
            :has-more="labelSearch.hasMore.value"
            @search="searchLabels"
            @refresh="labelSearch.refresh"
            @load-more="labelSearch.loadMore"
          />
        </el-form-item>
        <el-form-item
          label="处置方式"
          :error="resolutionError"
          required
        >
          <el-radio-group v-model="resolution">
            <el-radio
              v-for="(label, value) in abnormalityResolutionLabels"
              :key="value"
              :value="value"
              >{{ label }}</el-radio
            >
          </el-radio-group>
        </el-form-item>
        <template v-if="resolution === 'scrap'">
          <InlineHint
            tone="warning"
            class="action-hint"
          >
            报废会扣减本盘余量，选中的实物码将标记为报废。
            <template v-if="discoveryVisit && !discoveryVisit.completedAt"
              >本次报废计入本站报废量。<template v-if="quantity === current.quantity"
                >确认后整盘报废，本站报工量为 0。</template
              ></template
            >
            <template v-else>本次报废不计入工序报工。</template>
          </InlineHint>
          <el-form-item
            label="报废实物"
            :error="marksError"
          >
            <div class="scrap-marks">
              <div class="scrap-summary">
                <span
                  >可用无码 {{ unmarkedQuantity }} {{ current.unit }}，已选
                  {{ selectedMarks.size }} 件</span
                >
                <el-button
                  v-if="!requiresMarks"
                  type="primary"
                  link
                  @click="showMarks = !showMarks"
                >
                  {{ showMarks ? '收起实物码' : '选择实物码' }}
                </el-button>
              </div>
              <el-space
                v-if="selectedMarks.size"
                wrap
              >
                <el-tag
                  v-for="mark in selectedMarks.values()"
                  :key="mark.id"
                  :closable="!locked"
                  @close="chooseMark(mark, false)"
                  >{{ mark.markCode }}</el-tag
                >
              </el-space>
              <template v-if="marksVisible">
                <div class="scrap-search">
                  <el-input
                    v-model="markKeyword"
                    clearable
                    aria-label="筛选报废实物码"
                    placeholder="输入单件刻码"
                    @keyup.enter.stop="searchMarks"
                  />
                  <el-button
                    :loading="markLoading"
                    @click="searchMarks"
                    >查询</el-button
                  >
                </div>
                <el-table
                  v-loading="markLoading"
                  :data="markOptions"
                  :empty-text="markFailed ? '实物码未加载，请重新查询' : '本盘暂无可选实物码'"
                  max-height="215"
                  row-key="id"
                >
                  <el-table-column
                    label="选中"
                    width="68"
                  >
                    <template #default="{ row }">
                      <el-checkbox
                        :aria-label="`报废实物码 ${row.markCode}`"
                        :model-value="selectedMarks.has(row.id)"
                        :disabled="locked"
                        @change="(value: unknown) => chooseMark(row, Boolean(value))"
                      />
                    </template>
                  </el-table-column>
                  <el-table-column
                    prop="markCode"
                    label="单件刻码"
                    min-width="150"
                  />
                  <el-table-column
                    prop="personnelName"
                    label="登记人"
                    min-width="110"
                  />
                </el-table>
                <PaginationFooter
                  :total="markTotal"
                  :current-page="markPage"
                  :page-size="10"
                  :show-page-size="false"
                  :disabled="markLoading || locked"
                  layout="prev, pager, next"
                  compact
                  @page-change="loadMarks"
                />
              </template>
            </div>
          </el-form-item>
        </template>
      </template>
      <template v-else>
        <el-form-item
          v-if="action === 'adjust'"
          label="调整后盘量"
          :error="quantityError"
          required
        >
          <div class="quantity-field">
            <ProductionQuantityInput v-model="quantityText" /> {{ current.unit }}
          </div>
        </el-form-item>
        <el-form-item
          :label="action === 'void' ? '作废原因' : '调整原因'"
          :error="reasonError"
          required
        >
          <el-input
            v-model="reason"
            type="textarea"
            :rows="3"
            :maxlength="taskTextLimit"
            show-word-limit
          />
        </el-form-item>
      </template>
    </el-form>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
        >取消</el-button
      >
      <el-button
        :type="action === 'void' || resolution === 'scrap' ? 'danger' : 'primary'"
        :loading="submitting"
        :disabled="locked || refreshNeeded || !eligible"
        native-type="submit"
        form="tracking-card-action"
        >{{
          action === 'abnormality' && resolution === 'scrap'
            ? '确认报废'
            : trackingActionLabels[action]
        }}</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { taskTextLimit, trackingAbnormalityLabelMaxLength } from '@mes/contracts/production';
import { computed, ref, shallowRef, watch } from 'vue';
import {
  adjustProductionTrackingQuantity,
  createProductionTrackingAbnormality,
  getProductionTrackingCard,
  listProductionTrackingAbnormalityLabels,
  listProductionTrackingItemMarks,
  voidProductionTrackingCard,
} from '../../../api/generated/production-tracking';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingAbnormalityLabels from './TrackingAbnormalityLabels.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  abnormalityResolutionLabels,
  canUseTrackingCard,
  trackingActionLabels,
  trackingPersonnelLabel,
  trackingQuantity,
  type TrackingCardAction,
} from './tracking-presentation';
import {
  lastTrackingChange,
  showTrackingReadError,
  useTrackingCloseGuard,
  type TrackingCard,
  type TrackingItemMark,
} from './tracking-requests';
import { useTrackingSubmission } from './use-tracking-submission';

const props = defineProps<{
  action: TrackingCardAction;
  card: TrackingCard;
  scope: WorkOrderPageScope;
  visible: boolean;
  routeName: 'production-tracking' | 'production-workbench';
  fixedPersonnelId?: string | null;
  fixedPersonnelLabel?: string;
  expectedStepId?: string;
  loadCard?: () => Promise<TrackingCard | undefined>;
}>();
const emit = defineEmits<{ close: [refreshNeeded: boolean]; saved: [] }>();
const current = shallowRef(props.card);
const discoveryVisit = computed(() =>
  current.value.visits.find((visit) => visit.stepId === current.value.currentStepId),
);
const personnelId = ref<string | null>(null);
const defaultQuantityText = computed(() => {
  if (props.action === 'abnormality') return '1';
  return props.action === 'adjust' ? String(props.card.quantity) : '';
});
const quantityText = ref(defaultQuantityText.value);
const quantity = computed(() => parseProductionQuantity(quantityText.value));
const reason = ref('');
const stepId = ref('');
const resolution = ref<keyof typeof abnormalityResolutionLabels>();
const labels = ref<string[]>([]);
const labelInput = ref('');
const quantityError = ref('');
const reasonError = ref('');
const labelsError = ref('');
const resolutionError = ref('');
const marksError = ref('');
const personnelError = ref('');
const personnel = computed(() => props.fixedPersonnelId ?? personnelId.value);
// 作废资格随详情刷新，提交版本仍由办理人在本弹窗核对。
const blockedReason = computed(() => {
  if (props.action === 'void') return props.card.voidBlockedReason;
  if (
    props.action === 'abnormality' &&
    current.value.currentStepId &&
    !discoveryVisit.value?.operatorId
  )
    return '请先在生产工作台选择发现工序操作员。';
  return null;
});
const eligible = computed(() => {
  const card = props.action === 'void' ? props.card : current.value;
  return (
    canUseTrackingCard(card) &&
    (!props.expectedStepId || card.currentStepId === props.expectedStepId) &&
    blockedReason.value === null
  );
});
const dirty = computed(() =>
  Boolean(
    reason.value ||
    resolution.value ||
    labels.value.length ||
    labelInput.value ||
    stepId.value ||
    personnelId.value ||
    quantityText.value !== defaultQuantityText.value,
  ),
);

const {
  submitting,
  failure,
  conflict,
  rejectionCode,
  unconfirmed,
  retryable,
  submit,
  retry,
  reset,
  confirmDiscard,
} = useTrackingSubmission<{ id: string }>(props.scope, (result) => Boolean(result.id));
const refreshNeeded = computed(
  () =>
    conflict.value ||
    (props.action === 'void' && rejectionCode.value === 'PRODUCTION_TRACKING_INVALID_STATE'),
);
const refreshing = ref(false);
const locked = computed(() => submitting.value || unconfirmed.value || refreshing.value);
useTrackingCloseGuard(props.routeName, () =>
  submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
);

const labelsLoaded = ref(false);
const labelSearch = usePagedSearchOptions({
  keywordLimit: trackingAbnormalityLabelMaxLength,
  active: () =>
    props.visible && props.scope.isCurrent() && props.action === 'abnormality' && !locked.value,
  async fetchPage(query, signal) {
    const { data } = await listProductionTrackingAbnormalityLabels(
      { ...query, taskStepId: stepId.value || undefined },
      { signal, skipErrorHandling: true },
    );
    if (!signal.aborted) labelsLoaded.value = true;
    return { ...data, items: data.items.map((label) => ({ id: label })) };
  },
});
const labelOptions = computed(() => labelSearch.items.value.map(({ id }) => id));
function searchLabels(text: string): void {
  labelInput.value = text;
  labelsError.value = '';
  void labelSearch.search(text);
}
watch(stepId, () => {
  void labelSearch.refresh();
});
watch(
  () => props.visible,
  (visible) => {
    if (visible && !labelsLoaded.value && props.action === 'abnormality') void labelSearch.open();
  },
  { immediate: true },
);

const unmarkedQuantity = computed(() =>
  Math.max(0, current.value.quantity - current.value.activeItemMarkCount),
);
const requiresMarks = computed(() => (quantity.value ?? 0) > unmarkedQuantity.value);
const showMarks = ref(false);
const marksVisible = computed(
  () => resolution.value === 'scrap' && (showMarks.value || requiresMarks.value),
);
const markOptions = shallowRef<TrackingItemMark[]>([]);
const markLoading = ref(false);
const markFailed = ref(false);
const markTotal = ref<number>();
const markPage = ref(1);
const markKeyword = ref('');
const selectedMarks = ref(new Map<string, TrackingItemMark>());
const markReads = useLatestReadRequest(() => (markLoading.value = false));
let appliedMarkKeyword = '';

function chooseMark(mark: TrackingItemMark, checked: boolean): void {
  if (locked.value) return;
  if (checked) selectedMarks.value.set(mark.id, mark);
  else selectedMarks.value.delete(mark.id);
  marksError.value = '';
}
function searchMarks(): void {
  appliedMarkKeyword = markKeyword.value.trim();
  void loadMarks(1);
}
async function loadMarks(page = markPage.value): Promise<void> {
  if (!props.visible || !props.scope.isCurrent() || !marksVisible.value || !markReads.isActive())
    return;
  const read = markReads.begin(
    () => props.visible && props.scope.isCurrent() && marksVisible.value,
  );
  markLoading.value = true;
  markFailed.value = false;
  try {
    const { data } = await listProductionTrackingItemMarks(
      {
        cardId: current.value.id,
        status: 'active',
        keyword: appliedMarkKeyword || undefined,
        page,
        pageSize: 10,
      },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    markOptions.value = data.items;
    markTotal.value = data.total;
    markPage.value = page;
  } catch (cause) {
    if (!read.isCurrent()) return;
    markFailed.value = true;
    showTrackingReadError(cause, props.scope);
  } finally {
    if (read.isCurrent()) markLoading.value = false;
  }
}
watch([marksVisible, () => props.visible], ([marks, visible]) => {
  if (marks && visible) void loadMarks();
  else markReads.invalidate();
});

function requestClose(): void {
  void confirmDiscard(dirty.value).then((confirmed) => {
    if (confirmed) emit('close', props.action === 'void' && refreshNeeded.value);
  });
}

const cardReads = useLatestReadRequest(() => (refreshing.value = false));
async function refreshCard(): Promise<void> {
  if (!props.visible || !props.scope.isCurrent()) return;
  const read = cardReads.begin(() => props.visible && props.scope.isCurrent());
  refreshing.value = true;
  try {
    const data = props.loadCard
      ? await props.loadCard()
      : (
          await getProductionTrackingCard(current.value.id, {
            signal: read.signal,
            skipErrorHandling: true,
          })
        ).data;
    if (!data || !read.isCurrent()) return;
    current.value = data;
    if (stepId.value && !data.visits.some((visit) => visit.stepId === stepId.value))
      stepId.value = '';
    reset();
    if (marksVisible.value) void loadMarks();
  } catch (cause) {
    if (read.isCurrent()) showTrackingReadError(cause, props.scope);
  } finally {
    if (read.isCurrent()) refreshing.value = false;
  }
}

function validateQuantity(): number | undefined {
  const entered = quantity.value;
  if (entered === null) quantityError.value = invalidProductionQuantityMessage;
  else if (props.action === 'adjust' && entered === current.value.quantity)
    quantityError.value = '请输入与当前盘量不同的数量。';
  else if (props.action === 'adjust' && entered < current.value.activeItemMarkCount)
    quantityError.value = `调整后盘量至少为已绑定的 ${current.value.activeItemMarkCount} 件。`;
  else if (props.action === 'abnormality' && entered > current.value.quantity)
    quantityError.value = '异常数量不能超过当前盘量。';
  if (!quantityError.value && entered !== null) return entered;
}

function saveResult(result: { id: string } | undefined): void {
  if (!result) return;
  lastTrackingChange.value = { taskId: current.value.taskId, cardId: current.value.id };
  emit('saved');
}

async function save(): Promise<void> {
  if (locked.value || refreshNeeded.value || !eligible.value || !props.visible) return;
  quantityError.value =
    reasonError.value =
    labelsError.value =
    resolutionError.value =
    marksError.value =
    personnelError.value =
      '';
  const { id, version } = current.value;
  const text = reason.value.trim();
  if (props.action === 'void') {
    if (!text) {
      reasonError.value = '请填写作废原因。';
      return;
    }
    saveResult(
      await submit((options) => voidProductionTrackingCard(id, { version, reason: text }, options)),
    );
    return;
  }
  const person = personnel.value;
  if (!person) {
    personnelError.value = '请选择登记组长。';
    return;
  }
  const entered = validateQuantity();
  if (props.action === 'adjust') {
    if (!text) reasonError.value = '请填写调整原因。';
    if (entered === undefined || !text) return;
    saveResult(
      await submit((options) =>
        adjustProductionTrackingQuantity(
          id,
          { version, personnelId: person, quantity: entered, reason: text },
          options,
        ),
      ),
    );
    return;
  }
  const disposition = resolution.value;
  if (!disposition) resolutionError.value = '请选择处置方式。';
  if (labelInput.value.trim()) labelsError.value = '请回车添加尚未添加的描述，或清空输入。';
  else if (!labels.value.length) labelsError.value = '请至少填写一条异常描述。';
  if (entered === undefined || !disposition || labelsError.value) return;
  const itemMarkIds = disposition === 'scrap' ? [...selectedMarks.value.keys()] : [];
  if (disposition === 'scrap') {
    const min = Math.max(0, entered - unmarkedQuantity.value);
    if (itemMarkIds.length < min || itemMarkIds.length > entered) {
      marksError.value =
        min === entered ? `请选择 ${entered} 个实物码。` : `请选择 ${min} 至 ${entered} 个实物码。`;
      return;
    }
  }
  const payload = {
    version,
    personnelId: person,
    relatedTaskStepId: stepId.value || undefined,
    resolution: disposition,
    quantity: entered,
    labels: [...labels.value],
    scrappedItemMarkIds: itemMarkIds.length ? itemMarkIds : undefined,
  };
  saveResult(await submit((options) => createProductionTrackingAbnormality(id, payload, options)));
}
async function retryCommand(): Promise<void> {
  saveResult(await retry());
}
</script>

<style scoped>
.target-summary,
.action-hint {
  margin-bottom: 14px;
}
.quantity-field,
.scrap-summary,
.scrap-search {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.scrap-marks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.scrap-search .el-input {
  width: min(240px, 100%);
}
</style>
