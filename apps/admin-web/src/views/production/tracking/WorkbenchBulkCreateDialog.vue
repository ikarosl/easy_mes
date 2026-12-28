<template>
  <RouteDialog
    :model-value="visible"
    title="批量预生成追踪卡"
    width="min(860px, 75vw)"
    :show-close="!busy"
    :close-on-press-escape="!busy"
    :before-close="requestClose"
  >
    <p class="batch-context">{{ task.taskNo }} · 建卡组长 {{ leaderLabel }}</p>
    <InlineHint>按本次分盘总量生成追踪卡，尚不到站；实物进入首道随卡工序时扫码到站。</InlineHint>
    <el-form
      label-position="top"
      @submit.prevent="save(true)"
    >
      <div class="quantity-fields">
        <el-form-item
          label="本次分盘总量"
          :error="totalError"
        >
          <ProductionQuantityInput
            v-model="totalText"
            :disabled="locked || !!result"
          />
        </el-form-item>
        <el-form-item
          label="标准每盘数量"
          :error="perCardError"
        >
          <ProductionQuantityInput
            v-model="perCardText"
            :disabled="locked || !!result"
          />
        </el-form-item>
      </div>
      <el-alert
        v-if="preview && !resultCards.length"
        :type="preview.count > trackingCardBatchLimit ? 'warning' : 'info'"
        :closable="false"
      >
        <template #title>
          <template v-if="preview.count > trackingCardBatchLimit"
            >本次将生成 {{ preview.count }} 张，单次最多
            {{ trackingCardBatchLimit }} 张，请调整数量。</template
          >
          <template v-else
            >共 {{ preview.count }} 张：{{ preview.full }} 盘 × {{ preview.perCard
            }}<template v-if="preview.tail">，尾盘 {{ preview.tail }}</template
            >，合计 {{ preview.total }} {{ task.unit }}。</template
          >
        </template>
      </el-alert>
      <InlineHint v-if="!resultCards.length"
        >本次分盘总量由现场填写，不计完成量或库存。选择“生成并打印追踪卡”将自动打印全部标签。</InlineHint
      >
    </el-form>
    <TrackingSubmissionNotice
      :message="failure"
      :unconfirmed="unconfirmed"
      :retryable="retryable"
      :busy="busy"
      @retry="retrySave"
    />
    <template v-if="resultCards.length">
      <el-alert
        title="本批追踪卡已生成，尚未到站"
        type="success"
        :closable="false"
        show-icon
      />
      <p class="number-range">
        {{ resultCards[0]?.cardNo }} 至 {{ resultCards[resultCards.length - 1]?.cardNo }} · 共
        {{ resultCards.length }} 张
      </p>
      <el-alert
        v-if="printFailed && printNotice"
        :title="printNotice"
        type="warning"
        show-icon
        :closable="false"
      >
        <el-button
          link
          type="primary"
          :loading="busy"
          :disabled="busy || printer.busy.value || !visible"
          @click="reprintBatch"
          >补打本批原标签</el-button
        >
      </el-alert>
      <el-table
        :data="resultCards"
        max-height="300"
        row-key="id"
      >
        <el-table-column
          prop="cardNo"
          label="追踪卡号"
          min-width="260"
        />
        <el-table-column
          label="盘量"
          width="150"
          align="right"
          ><template #default="{ row }">{{
            trackingQuantity(row.quantity, row.unit)
          }}</template></el-table-column
        >
      </el-table>
      <InlineHint
        >打印失败时补打本批原卡，无需重新生成编号。关闭后可在追踪卡管理中补打。</InlineHint
      >
    </template>
    <template #footer>
      <el-button
        :disabled="busy || printer.busy.value"
        @click="$emit('settings')"
        >打印设置</el-button
      >
      <el-button
        :disabled="busy"
        @click="requestClose"
        >关闭</el-button
      >
      <template v-if="resultCards.length">
        <el-button
          :disabled="busy || printer.busy.value || labelsOpen"
          @click="nextBatch"
          >继续生成下一批</el-button
        >
        <el-button
          type="primary"
          :disabled="busy || printer.busy.value"
          @click="labelsOpen = true"
          >选择标签 / 打印</el-button
        >
      </template>
      <template v-else>
        <el-button
          v-if="development"
          :loading="busy"
          :disabled="locked || !canGenerate"
          @click="save(false)"
          >仅生成追踪卡（开发）</el-button
        >
        <el-button
          type="primary"
          :loading="busy"
          :disabled="locked || printer.busy.value || !canGenerate"
          @click="save(true)"
          >生成并打印追踪卡</el-button
        >
      </template>
    </template>
  </RouteDialog>
  <TrackingLabelDialog
    v-if="result && labelsOpen"
    :visible="visible"
    :cards="result.cards"
    :initial-print-unknown="printUnknown"
    route-name="production-workbench"
    @update:visible="labelsOpen = $event"
    @settings="$emit('settings')"
  />
</template>

<script setup lang="ts">
import { trackingCardBatchLimit } from '@mes/contracts/production';
import { computed, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import { createProductionTrackingCards } from '../../../api/generated/production-tracking';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { printBarcodeLabels } from '../../../devices/label-printer';
import { useLabelPrinter } from '../../../devices/label-printer/use-label-printer';
import { RouteMessageBox } from '../../../utils/route-message-box';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingLabelDialog from './TrackingLabelDialog.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  confirmTrackingLabelReprint,
  trackingBarcodeLabels,
  trackingPrintFailure,
} from './tracking-label-printing';
import { trackingQuantity } from './tracking-presentation';
import {
  lastTrackingChange,
  useTrackingCloseGuard,
  type TrackingWorkbench,
} from './tracking-requests';
import { useCreateTrackingCards } from './use-create-tracking-cards';

type CardsCreated = Awaited<ReturnType<typeof createProductionTrackingCards>>['data'];
const props = defineProps<{
  task: TrackingWorkbench['task'];
  leaderId: string;
  leaderLabel: string;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
const emit = defineEmits<{ close: []; settings: [] }>();
const development = import.meta.env.DEV;
const totalText = ref('');
const perCardText = ref('');
const totalError = ref('');
const perCardError = ref('');
const labelsOpen = ref(false);
const result = shallowRef<CardsCreated>();
const resultCards = computed(() => result.value?.cards ?? []);
const printer = useLabelPrinter();
const reprinting = ref(false);
const preview = computed(() => {
  const total = parseProductionQuantity(totalText.value);
  const perCard = parseProductionQuantity(perCardText.value);
  if (total === null || perCard === null) return;
  return {
    full: Math.floor(total / perCard),
    tail: total % perCard,
    count: Math.ceil(total / perCard),
    total,
    perCard,
  };
});
const {
  printing,
  submitting,
  failure,
  unconfirmed,
  retryable,
  printNotice,
  printFailed,
  printUnknown,
  perform,
  retryCreate,
  confirmDiscard,
} = useCreateTrackingCards<CardsCreated>(props.scope, ({ cards }) => {
  const plan = preview.value;
  if (!plan || !Array.isArray(cards) || cards.length !== plan.count) return [];
  return cards.every(
    (card, index) =>
      card?.quantity === (index < plan.full ? plan.perCard : plan.tail) &&
      typeof card.unit === 'string',
  )
    ? cards
    : [];
});
const busy = computed(() => printing.value || submitting.value || reprinting.value);
const canGenerate = computed(() =>
  Boolean(preview.value && preview.value.count <= trackingCardBatchLimit),
);
const locked = computed(() => busy.value || unconfirmed.value);
const dirty = computed(() => !result.value && Boolean(totalText.value || perCardText.value));
useTrackingCloseGuard('production-workbench', () =>
  busy.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
);

function requestClose(): void {
  if (busy.value || labelsOpen.value) return;
  void confirmDiscard(dirty.value).then((confirmed) => {
    if (confirmed) emit('close');
  });
}
function accept(created: CardsCreated | undefined): void {
  if (!created) return;
  result.value = created;
  if (props.visible && printNotice.value && !printFailed.value)
    ElMessage.success(printNotice.value);
  lastTrackingChange.value = { taskId: props.task.id };
}
async function save(print: boolean): Promise<void> {
  if (locked.value || result.value || !props.visible) return;
  totalError.value =
    parseProductionQuantity(totalText.value) === null ? invalidProductionQuantityMessage : '';
  perCardError.value =
    parseProductionQuantity(perCardText.value) === null ? invalidProductionQuantityMessage : '';
  const data = preview.value;
  if (!data || data.count > trackingCardBatchLimit) return;
  const payload = {
    totalQuantity: data.total,
    quantityPerCard: data.perCard,
    personnelId: props.leaderId,
  };
  accept(
    await perform(
      (options) => createProductionTrackingCards(props.task.id, payload, options),
      print,
    ),
  );
}
async function reprintBatch(): Promise<void> {
  const cards = resultCards.value;
  if (!props.visible || !cards.length || busy.value || printer.busy.value) return;
  reprinting.value = true;
  try {
    if (
      !(await confirmTrackingLabelReprint(printUnknown.value)) ||
      !props.visible ||
      !props.scope.isCurrent()
    )
      return;
    await printer.runOperation((settings) =>
      printBarcodeLabels(trackingBarcodeLabels(cards), settings),
    );
    printUnknown.value = printFailed.value = false;
    printNotice.value = '';
    if (props.visible) ElMessage.success('本批原标签已提交打印服务，请核对实际出纸。');
  } catch (cause) {
    if (!props.scope.isCurrent()) return;
    const failure = trackingPrintFailure(cause);
    printNotice.value = failure.message;
    printUnknown.value = failure.unknown;
    printFailed.value = true;
  } finally {
    reprinting.value = false;
  }
}
async function nextBatch(): Promise<void> {
  if (busy.value || labelsOpen.value || !props.visible || printer.busy.value) return;
  if (printFailed.value) {
    const confirmed = await RouteMessageBox.confirm(
      '请先核对本批打印队列和实物。之后仍可在追踪卡管理中补打原卡。继续生成下一批？',
      '继续生成下一批',
      { type: 'warning', confirmButtonText: '继续下一批', cancelButtonText: '返回' },
    ).then(
      () => true,
      () => false,
    );
    if (!confirmed || !props.scope.isCurrent() || !props.visible || busy.value) return;
  }
  result.value = undefined;
  totalText.value = perCardText.value = '';
  totalError.value = perCardError.value = '';
  printNotice.value = '';
  printUnknown.value = printFailed.value = false;
}
async function retrySave(): Promise<void> {
  accept(await retryCreate());
}
</script>

<style scoped>
.batch-context,
.number-range {
  overflow-wrap: anywhere;
}
.quantity-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
  margin-top: 16px;
}
.quantity-fields .el-input-number {
  width: 220px;
}
</style>
