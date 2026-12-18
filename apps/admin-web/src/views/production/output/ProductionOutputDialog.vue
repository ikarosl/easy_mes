<template>
  <RouteDialog
    :model-value="visible"
    title="登记产出"
    :width="task ? 'min(1180px, calc(100% - 32px))' : 'min(860px, calc(100% - 32px))'"
    :before-close="requestClose"
    @opened="picker?.focusScan()"
  >
    <div class="output-registration">
      <div
        v-if="result"
        class="task-identity"
      >
        <strong>{{ result.taskNo }}</strong>
        <span>{{ result.productCode }} / {{ result.productName }}</span>
        <span>订单数量 {{ formatQuantity(result.plannedQuantity, result.unit) }}</span>
        <template v-if="summary">
          <span
            >已确认产出
            <strong>{{ formatQuantity(summary.availableQuantity, result.unit) }}</strong></span
          >
          <span>已入库 {{ formatQuantity(summary.inboundQuantity, result.unit) }}</span>
          <span>待入库 {{ formatQuantity(summary.pendingInboundQuantity, result.unit) }}</span>
        </template>
      </div>

      <div
        class="registration-body"
        :class="{ 'with-history': task }"
      >
        <section class="registration-input">
          <el-radio-group
            v-if="task"
            :model-value="mode"
            aria-label="登记方式"
            :disabled="locked || busy || !result"
            @update:model-value="switchMode"
          >
            <el-radio-button value="tracking">按追踪卡登记</el-radio-button>
            <el-radio-button value="manual">手动登记</el-radio-button>
          </el-radio-group>
          <template v-if="manual">
            <el-alert
              v-if="candidates.error.value"
              :title="candidates.error.value"
              :closable="false"
              type="warning"
            >
              <el-button
                link
                type="primary"
                :loading="busy"
                @click="refresh()"
                >刷新任务</el-button
              >
            </el-alert>
            <InlineHint>
              只填本次交付的合格品数量。请核对已有记录，按卡登记过的实物不要再填。分次交货请分笔登记，仓库按整笔入库。
            </InlineHint>
            <el-form
              label-position="top"
              :disabled="locked || busy"
              @submit.prevent
            >
              <el-form-item
                label="本次产出量"
                required
                :error="
                  quantityText && manualQuantity === null ? invalidProductionQuantityMessage : ''
                "
              >
                <ProductionQuantityInput
                  v-model="quantityText"
                  aria-label="本次产出量"
                />
                <span class="unit">{{ result?.unit }}</span>
              </el-form-item>
              <el-form-item label="备注">
                <el-input
                  v-model="remark"
                  type="textarea"
                  :rows="2"
                  placeholder="选填，例如交接单号或包装标记，方便仓库核对"
                  :maxlength="productionOutputRemarkLimit"
                  show-word-limit
                />
              </el-form-item>
            </el-form>
          </template>
          <OutputCardPicker
            v-else
            ref="picker"
            :candidates="candidates"
            :visible="visible"
            :task-id="taskId"
            :scope="scope"
            :locked="locked"
            :submitting="submitting"
            :unconfirmed="unconfirmed"
            @reload="reload"
          />
          <div
            class="confirmation"
            aria-live="polite"
          >
            <strong>
              <template v-if="!manual">已选 {{ chosen.length }} 盘，</template>
              本次 {{ formatQuantity(amount, result?.unit) }}
            </strong>
            <span v-if="projected !== undefined">
              登记后累计 {{ formatQuantity(projected, result?.unit) }}
            </span>
          </div>
          <InlineHint
            v-if="excess > 0"
            tone="warning"
          >
            登记后将超出订单数量
            {{ formatQuantity(excess, result?.unit) }}。请核对是否重复登记，数量无误可继续。
          </InlineHint>
          <el-checkbox
            v-model="verified"
            :disabled="!amount || busy || locked || !ready"
          >
            {{
              manual
                ? '已核对实物和已有产出记录，确认本次没有重复登记'
                : '已核对卡号和数量，所选各盘整盘合格'
            }}
          </el-checkbox>
          <SubmissionNotice
            :message="failure"
            :unconfirmed="unconfirmed"
            :retryable="retryable"
            :busy="submitting"
            :conflict="changed"
            allow-discard
            can-refresh
            @retry="retryOriginal"
            @discard="requestClose"
            @refresh="reload"
          />
        </section>
        <ProductionOutputRecords
          v-if="task"
          ref="history"
          kind="task"
          compact
          :owner="task"
          :scope="scope"
          :visible="visible"
        />
      </div>
    </div>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
        >关闭</el-button
      >
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="!canSubmit"
        @click="confirm"
      >
        确认产出
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import {
  productionOutputNo,
  productionOutputPermissions,
  productionOutputRemarkLimit,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { ProductionTaskItemDto } from '../../../api/generated/api.schemas';
import { confirmProductionOutputs } from '../../../api/generated/production-output';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useAuthStore } from '../../../stores/auth';
import { RouteMessageBox } from '../../../utils/route-message-box';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import { useTrackingCloseGuard } from '../tracking/tracking-requests';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import OutputCardPicker from './OutputCardPicker.vue';
import ProductionOutputRecords from './ProductionOutputRecords.vue';
import { useOutputCandidates } from './use-output-candidates';
import { refreshOutputAndTracking, useOutputSubmission } from './use-output-submission';

const props = defineProps<{
  taskId: string;
  task?: ProductionTaskItemDto;
  visible: boolean;
  scope: WorkOrderPageScope;
  routeName: 'production-tasks' | 'production-tracking' | 'production-workbench';
  initialCardNo?: string;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const picker = useTemplateRef<InstanceType<typeof OutputCardPicker>>('picker');
const history = useTemplateRef<InstanceType<typeof ProductionOutputRecords>>('history');
const candidates = useOutputCandidates(props);
const { result, selected, chosen, totalQuantity, scanText, busy, stale, select, refresh } =
  candidates;
const mode = ref<'tracking' | 'manual'>('tracking');
const manual = computed(() => mode.value === 'manual');
const quantityText = ref('');
const remark = ref('');
const verified = ref(false);
const manualQuantity = computed(() => parseProductionQuantity(quantityText.value));
const amount = computed(() => (manual.value ? (manualQuantity.value ?? 0) : totalQuantity.value));
const summary = computed(() => history.value?.summary);
const projected = computed(() =>
  summary.value ? summary.value.availableQuantity + amount.value : undefined,
);
const excess = computed(() =>
  amount.value && projected.value !== undefined && result.value
    ? projected.value - result.value.plannedQuantity
    : 0,
);
const ready = computed(
  () => !!result.value && (!manual.value || (!!summary.value && !history.value?.loading)),
);
const {
  submitting,
  failure,
  changed,
  unconfirmed,
  retryable,
  submit,
  retry,
  reset,
  confirmDiscard,
} = useOutputSubmission<{ ids: string[] }>(
  props.scope,
  (data) => Array.isArray(data.ids) && data.ids.length === (manual.value ? 1 : chosen.value.length),
);
const locked = computed(
  () => submitting.value || unconfirmed.value || changed.value || stale.value,
);
const dirty = computed(
  () =>
    !!(chosen.value.length || scanText.value.trim() || quantityText.value || remark.value.trim()),
);
const canSubmit = computed(
  () =>
    props.visible &&
    auth.hasPermission(productionOutputPermissions.confirm) &&
    verified.value &&
    ready.value &&
    amount.value > 0 &&
    !scanText.value.trim() &&
    !busy.value &&
    !locked.value,
);
useTrackingCloseGuard(props.routeName, () =>
  submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
);
watch([selected, quantityText, remark], () => {
  verified.value = false;
  reset();
});
watch(
  () => summary.value?.availableQuantity,
  () => {
    verified.value = false;
  },
);

async function switchMode(next: unknown): Promise<void> {
  if (
    (next !== 'tracking' && next !== 'manual') ||
    next === mode.value ||
    busy.value ||
    locked.value
  )
    return;
  if (dirty.value) {
    const discard = await RouteMessageBox.confirm(
      manual.value ? '切换会清空本次填写的产出量和备注。' : '切换会清空已选追踪卡和扫码输入。',
      '切换登记方式',
      { type: 'warning', confirmButtonText: '清空并切换', cancelButtonText: '保留' },
    ).then(
      () => true,
      () => false,
    );
    if (!discard || !props.visible || !props.scope.isCurrent()) return;
  }
  select(chosen.value, false);
  scanText.value = '';
  quantityText.value = '';
  remark.value = '';
  mode.value = next;
  await nextTick();
  picker.value?.focusScan();
}

async function requestClose(): Promise<void> {
  if (!(await confirmDiscard(dirty.value))) return;
  if (changed.value || unconfirmed.value || stale.value) refreshOutputAndTracking(props.taskId);
  emit('close');
}
async function reload(): Promise<void> {
  if (unconfirmed.value || !(await confirmDiscard(dirty.value))) return;
  reset();
  quantityText.value = '';
  remark.value = '';
  mode.value = 'tracking';
  await Promise.all([refresh(), history.value?.refresh()]);
}

async function saved(data?: { ids: string[] }): Promise<void> {
  if (!data) return;
  if (props.visible) {
    const label =
      data.ids.length === 1 ? productionOutputNo(data.ids[0]) : data.ids.length + ' 笔产出';
    ElMessage.success('已登记 ' + label + '，等待仓管员入库。');
  }
  quantityText.value = '';
  remark.value = '';
  verified.value = false;
  refreshOutputAndTracking(props.taskId);
  await refresh();
}
async function confirm(): Promise<void> {
  if (!canSubmit.value || !result.value) return;
  const version = result.value.version;
  const payload = manual.value
    ? { version, quantity: amount.value, remark: remark.value.trim() || undefined }
    : {
        version,
        cards: chosen.value.map(({ cardId, version, quantity, trayNo }) => ({
          cardId,
          version,
          quantity,
          trayNo,
        })),
      };
  await saved(await submit((options) => confirmProductionOutputs(props.taskId, payload, options)));
}
async function retryOriginal(): Promise<void> {
  await saved(await retry());
}
</script>

<style scoped>
.output-registration {
  container-type: inline-size;
}
.task-identity,
.confirmation {
  display: flex;
  align-items: center;
  gap: 8px 18px;
  flex-wrap: wrap;
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;
}
.task-identity {
  padding: 0 0 12px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.task-identity strong,
.confirmation strong {
  font-size: 16px;
  color: var(--el-text-color-primary);
}
.registration-body,
.registration-input {
  display: grid;
  align-content: start;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.registration-input {
  min-width: 0;
}
.registration-input :deep(.el-form-item:last-child) {
  margin-bottom: 0;
}
.registration-input :deep(.el-checkbox) {
  height: auto;
  white-space: normal;
}
.unit {
  margin-left: 8px;
}
@container (min-width: 1000px) {
  .with-history {
    grid-template-columns: minmax(0, 1fr) minmax(462px, 42%);
    gap: 20px;
  }
  .with-history .output-section {
    border-left: 1px solid var(--el-border-color-light);
    padding-left: 16px;
  }
}
</style>
