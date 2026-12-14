<template>
  <RouteDialog
    :model-value="visible"
    title="登记产出"
    width="min(860px, calc(100% - 32px))"
    :before-close="requestClose"
    @opened="focusScan"
  >
    <div class="output-registration">
      <div
        v-if="result"
        class="task-identity"
      >
        <strong>{{ result.taskNo }}</strong>
        <span>{{ result.productCode }} / {{ result.productName }}</span>
        <span>计划 {{ formatQuantity(result.plannedQuantity, result.unit) }}</span>
      </div>
      <InlineHint>
        只列出工序齐全、待产出的追踪卡。按每盘当前剩余数量登记，仓管员另行办理入库。入库后不能撤销产出。
      </InlineHint>
      <div class="scan-row">
        <span>扫码选盘</span>
        <el-input
          ref="scanInput"
          v-model="scanText"
          aria-label="追踪卡号或烤盘号"
          placeholder="扫追踪卡号或已绑定的烤盘号，也可输入后按回车"
          :maxlength="150"
          clearable
          :disabled="!result || locked || loading"
          :readonly="scanning"
          @keydown.enter.prevent.stop="scan(scanText)"
        />
        <el-button
          type="primary"
          plain
          :loading="scanning"
          :disabled="!scanText.trim() || busy || locked"
          @click="scan(scanText)"
          >加入所选</el-button
        >
        <el-button
          :loading="loading"
          :disabled="scanning || submitting || unconfirmed"
          @click="reload"
        >
          刷新待产出卡
        </el-button>
      </div>
      <el-alert
        v-if="error"
        :title="error"
        type="warning"
        show-icon
        :closable="false"
      />
      <div>
        <el-table
          v-loading="loading"
          :data="rows"
          row-key="cardId"
          border
          max-height="290"
          :empty-text="
            result
              ? '暂无可登记的追踪卡，请核对必做工序是否已全部报工。'
              : loading
                ? '正在加载'
                : '待产出卡未加载'
          "
        >
          <el-table-column
            width="48"
            align="center"
          >
            <template #header>
              <el-checkbox
                aria-label="全选本页追踪卡"
                :model-value="!!rows.length && pageSelected === rows.length"
                :indeterminate="pageSelected > 0 && pageSelected < rows.length"
                :disabled="!rows.length || busy || locked"
                @change="select(rows, !!$event)"
              />
            </template>
            <template #default="{ row }">
              <el-checkbox
                :aria-label="'选择 ' + row.cardNo"
                :model-value="selected.has(row.cardId)"
                :disabled="busy || locked"
                @change="select([row], !!$event)"
              />
            </template>
          </el-table-column>
          <el-table-column
            prop="cardNo"
            label="追踪卡号"
            min-width="165"
          />
          <el-table-column
            label="烤盘号"
            min-width="110"
          >
            <template #default="{ row }">{{ row.trayNo || '未绑定' }}</template>
          </el-table-column>
          <el-table-column
            label="本盘产出量"
            align="right"
            min-width="120"
          >
            <template #default="{ row }">{{ formatQuantity(row.quantity, result?.unit) }}</template>
          </el-table-column>
        </el-table>
        <PaginationFooter
          v-if="result"
          compact
          total-suffix="盘"
          :total="result.total"
          :current-page="page"
          :page-size="pageSize"
          :disabled="busy || locked"
          @update:page-size="load(1, undefined, $event)"
          @page-change="load($event)"
        />
      </div>
      <div
        v-if="chosen.length"
        class="chosen-cards"
      >
        <el-tag
          v-for="card in chosen"
          :key="card.cardId"
          :closable="!busy && !locked"
          @close="select([card], false)"
        >
          {{ card.cardNo }}{{ card.trayNo ? ' / ' + card.trayNo : '' }} ·
          {{ formatQuantity(card.quantity, result?.unit) }}
        </el-tag>
      </div>
      <div class="confirmation">
        <strong aria-live="polite"
          >已选 {{ chosen.length }} 盘，合计
          {{ formatQuantity(totalQuantity, result?.unit) }}</strong
        >
        <el-checkbox
          v-model="verified"
          :disabled="!chosen.length || busy || locked"
        >
          已核对卡号和数量，所选各盘整盘合格
        </el-checkbox>
      </div>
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
    </div>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
        >取消</el-button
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
import { productionOutputPermissions } from '@mes/contracts/production';
import { ElMessage, type InputInstance } from 'element-plus';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { confirmProductionOutputs } from '../../../api/generated/production-output';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useActivePageSerialScan } from '../../../devices/serial-scanner/use-active-page-serial-scan';
import { useAuthStore } from '../../../stores/auth';
import { useTrackingCloseGuard } from '../tracking/tracking-requests';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { useOutputCandidates } from './use-output-candidates';
import { refreshOutputAndTracking, useOutputSubmission } from './use-output-submission';

const props = defineProps<{
  taskId: string;
  visible: boolean;
  scope: WorkOrderPageScope;
  routeName: 'production-tasks' | 'production-tracking' | 'production-workbench';
  initialCardNo?: string;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const scanInput = useTemplateRef<InputInstance>('scanInput');
const verified = ref(false);
const {
  result,
  selected,
  chosen,
  totalQuantity,
  page,
  pageSize,
  scanText,
  loading,
  scanning,
  busy,
  error,
  stale,
  select,
  load,
  refresh,
} = useOutputCandidates(props);
const rows = computed(() => result.value?.items ?? []);
const pageSelected = computed(
  () => rows.value.filter((card) => selected.value.has(card.cardId)).length,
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
  (data) => Array.isArray(data.ids) && data.ids.length === chosen.value.length,
);
const locked = computed(
  () => submitting.value || unconfirmed.value || changed.value || stale.value,
);
const dirty = computed(() => !!chosen.value.length || !!scanText.value.trim());
const canSubmit = computed(
  () =>
    props.visible &&
    auth.hasPermission(productionOutputPermissions.confirm) &&
    verified.value &&
    totalQuantity.value > 0 &&
    !scanText.value.trim() &&
    !busy.value &&
    !locked.value,
);

useTrackingCloseGuard(props.routeName, () =>
  submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
);
watch(selected, () => {
  verified.value = false;
  reset();
});
watch(result, () => {
  if (page.value === 1) void nextTick(focusScan);
});

function focusScan(): void {
  if (props.visible) scanInput.value?.focus();
}

async function scan(code: string): Promise<void> {
  if (!code.trim() || locked.value || busy.value || !result.value) return;
  scanText.value = '';
  await load(1, code.trim());
  await nextTick();
  focusScan();
}

useActivePageSerialScan(
  () => props.visible && props.scope.isCurrent() && !locked.value && !busy.value && !scanText.value,
  [() => props.taskId],
  scan,
  () => document.activeElement === scanInput.value?.input,
);

async function requestClose(): Promise<void> {
  if (!(await confirmDiscard(dirty.value))) return;
  if (changed.value || unconfirmed.value || stale.value) {
    refreshOutputAndTracking(props.taskId);
  }
  emit('close');
}
async function reload(): Promise<void> {
  if (unconfirmed.value || !(await confirmDiscard(dirty.value))) return;
  reset();
  await refresh();
}

function saved(result?: { ids: string[] }): void {
  if (!result) return;
  if (props.visible) ElMessage.success('已登记 ' + result.ids.length + ' 盘产出，等待仓管员入库。');
  refreshOutputAndTracking(props.taskId);
  emit('close');
}
async function confirm(): Promise<void> {
  if (!canSubmit.value || !result.value) return;
  const payload = {
    version: result.value.version,
    cards: chosen.value.map(({ cardId, version, quantity, trayNo }) => ({
      cardId,
      version,
      quantity,
      trayNo,
    })),
  };
  saved(await submit((options) => confirmProductionOutputs(props.taskId, payload, options)));
}
async function retryOriginal(): Promise<void> {
  saved(await retry());
}
</script>

<style scoped>
.output-registration {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.task-identity,
.scan-row,
.chosen-cards,
.confirmation {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.task-identity,
.confirmation strong {
  color: var(--el-text-color-primary);
  font-size: 16px;
  overflow-wrap: anywhere;
}
.scan-row .el-input {
  flex: 1 1 320px;
}
.scan-row .el-button {
  margin: 0;
}
.chosen-cards {
  max-height: 100px;
  overflow-y: auto;
}
.chosen-cards .el-tag {
  height: auto;
  min-height: 24px;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.confirmation {
  justify-content: space-between;
}
</style>
