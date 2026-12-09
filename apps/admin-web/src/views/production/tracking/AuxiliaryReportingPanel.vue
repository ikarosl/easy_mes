<template>
  <div class="auxiliary-panel">
    <section class="entry">
      <el-form
        label-position="top"
        class="fields"
        @submit.prevent="submit"
      >
        <el-form-item label="当前任务">
          <TrackingCandidatePicker
            v-model="taskId"
            kind="task"
            auxiliary-tasks-only
            :scope="scope"
            :disabled="locked"
            @selected="resetEntry"
          />
        </el-form-item>
        <el-form-item label="登记组长">
          <TrackingCandidatePicker
            v-model="leaderId"
            kind="personnel"
            category="leader"
            :scope="scope"
            :disabled="readonly"
            search-placeholder="请选择组长"
          />
        </el-form-item>
        <el-form-item label="辅助工序">
          <el-select
            v-model="stepId"
            filterable
            clearable
            placeholder="请选择辅助工序"
            :disabled="readonly"
            :loading="loadingSteps"
            :no-data-text="stepsFailed ? '加载失败，请重新打开' : '暂无启用的辅助工序'"
            @visible-change="loadSteps"
            @change="resetEntry"
          >
            <el-option
              v-for="step in steps"
              :key="step.id"
              :value="step.id"
              :label="step.stepCode + ' / ' + step.stepName"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="操作员">
          <TrackingCandidatePicker
            ref="operatorPicker"
            v-model="operatorId"
            kind="personnel"
            :scope="scope"
            :disabled="readonly"
            search-placeholder="请选择操作员"
            :known-label="operatorLabel"
            @selected="selectOperator"
          />
        </el-form-item>
        <el-form-item
          label="报工数量"
          :error="quantityError"
        >
          <ProductionQuantityInput
            v-model="quantity"
            :disabled="readonly"
            placeholder="输入数量"
          />
        </el-form-item>
        <el-button
          v-if="canOperate"
          class="confirm"
          type="primary"
          native-type="submit"
          :loading="submitting"
          :disabled="!ready"
          >确认辅助报工</el-button
        >
        <span
          v-else
          class="read-only"
          >仅可查看</span
        >
      </el-form>
      <div
        class="recent"
        v-if="recentOperators.length && canOperate"
      >
        最近操作员
        <el-button
          v-for="person in recentOperators"
          :key="person.id"
          link
          type="primary"
          :disabled="locked"
          @click="chooseRecent(person)"
          >{{ person.name }}</el-button
        >
      </div>
      <TrackingSubmissionNotice
        :message="failure"
        :unconfirmed="unconfirmed"
        :retryable="retryable"
        :busy="submitting"
        allow-discard
        @retry="retry"
        @discard="discard"
      />
    </section>
    <AuxiliaryReportRecords
      :task-id="taskId"
      :scope="scope"
      :visible="active"
      recent
      :highlight-id="savedId"
    />
  </div>
</template>

<script setup lang="ts">
import { workbenchPermissions } from '@mes/contracts/production';
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { AuxiliaryStepOptionDto } from '../../../api/generated/api.schemas';
import {
  createAuxiliaryReport,
  listAuxiliarySteps,
} from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { parseProductionQuantity, invalidProductionQuantityMessage } from '../production-quantity';
import AuxiliaryReportRecords from './AuxiliaryReportRecords.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  lastTrackingChange,
  trackingIdPattern,
  useTrackingPageScope,
  useTrackingCloseGuard,
} from './tracking-requests';
import { useTrackingSubmission } from './use-tracking-submission';
import {
  useWorkbenchRecentOperators,
  type WorkbenchRecentOperator,
} from './use-workbench-recent-operators';

const auth = useAuthStore();
const { scope, active } = useTrackingPageScope('production-workbench', workbenchPermissions.view);
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const taskId = ref<string | null>(null);
const leaderId = ref<string | null>(null);
const operatorId = ref<string | null>(null);
const stepId = ref('');
const quantity = ref('');
const quantityError = ref('');
const savedId = ref('');
const operatorPicker =
  useTemplateRef<InstanceType<typeof TrackingCandidatePicker>>('operatorPicker');
const selectedOperator = shallowRef<WorkbenchRecentOperator>();
const operatorLabel = computed(() =>
  selectedOperator.value ? selectedOperator.value.code + ' / ' + selectedOperator.value.name : '',
);
const { recentOperators, rememberOperator } = useWorkbenchRecentOperators(
  () => auth.user?.id,
  () => active.value && scope.isCurrent() && canOperate.value && Boolean(leaderId.value),
);
const steps = shallowRef<AuxiliaryStepOptionDto[]>([]);
const loadingSteps = ref(false);
const stepsFailed = ref(false);
const reads = useLatestReadRequest(() => (loadingSteps.value = false));
const submission = useTrackingSubmission<{ id: string }>(scope, (data) =>
  trackingIdPattern.test(data.id),
);
const { submitting, failure, unconfirmed, retryable } = submission;
const locked = computed(() => submitting.value || unconfirmed.value);
const readonly = computed(() => locked.value || !canOperate.value);
const ready = computed(
  () =>
    !readonly.value &&
    !!taskId.value &&
    !!leaderId.value &&
    !!stepId.value &&
    !!operatorId.value &&
    !!quantity.value,
);
useTrackingCloseGuard('production-workbench', () =>
  submitting.value
    ? 'saving'
    : unconfirmed.value || quantity.value || operatorId.value
      ? 'dirty'
      : 'clean',
);
watch(quantity, () => (quantityError.value = ''));

async function loadSteps(open: boolean) {
  if (!open) return;
  const read = reads.begin(scope.isCurrent);
  loadingSteps.value = true;
  stepsFailed.value = false;
  try {
    const { data } = await listAuxiliarySteps({ signal: read.signal, skipErrorHandling: true });
    if (read.isCurrent()) steps.value = data;
  } catch (error) {
    if (!read.isCurrent()) return;
    stepsFailed.value = true;
    steps.value = [];
    scope.showReadError(error);
  } finally {
    if (read.isCurrent()) loadingSteps.value = false;
  }
}
function selectOperator(candidate?: { person?: WorkbenchRecentOperator }) {
  selectedOperator.value = candidate?.person;
}
function chooseRecent(person: WorkbenchRecentOperator) {
  operatorId.value = person.id;
  selectedOperator.value = person;
}
function resetEntry() {
  operatorId.value = null;
  selectedOperator.value = undefined;
  quantity.value = '';
  savedId.value = '';
  submission.reset();
}
async function saved(id: string) {
  if (!taskId.value) return;
  if (selectedOperator.value) rememberOperator(selectedOperator.value);
  resetEntry();
  savedId.value = id;
  lastTrackingChange.value = { taskId: taskId.value };
  await nextTick();
  if (active.value) operatorPicker.value?.focus();
}
async function submit() {
  if (!ready.value || !taskId.value || !leaderId.value || !operatorId.value) return;
  const amount = parseProductionQuantity(quantity.value);
  if (amount === null) {
    quantityError.value = invalidProductionQuantityMessage;
    return;
  }
  const body = {
    taskId: taskId.value,
    personnelId: leaderId.value,
    operatorId: operatorId.value,
    processStepId: stepId.value,
    quantity: amount,
  };
  const result = await submission.submit((options) => createAuxiliaryReport(body, options));
  if (result) await saved(result.id);
}
async function retry() {
  const result = await submission.retry();
  if (result) await saved(result.id);
}
async function discard() {
  if (await submission.confirmDiscard(false)) resetEntry();
}
</script>
<style scoped>
.auxiliary-panel {
  display: grid;
  gap: 16px;
  container-type: inline-size;
}
.entry {
  padding: 20px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  min-width: 0;
}
.fields {
  display: grid;
  grid-template-columns: minmax(0, 2fr) repeat(2, minmax(150px, 1fr));
  column-gap: 16px;
  align-items: end;
}
.fields :deep(.el-form-item) {
  min-width: 0;
}
.fields :deep(.remote-search-select),
.fields :deep(.el-input-number),
.confirm {
  width: 100%;
}
.confirm,
.read-only {
  margin-bottom: 18px;
}
.recent,
.read-only {
  color: var(--el-text-color-secondary);
  font-size: 14px;
}
.recent {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.recent .el-button {
  margin: 0;
}
@container (max-width:650px) {
  .fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .fields :deep(.el-form-item:nth-child(1)),
  .fields :deep(.el-form-item:nth-child(4)) {
    grid-column: 1/-1;
  }
}
@container (max-width:400px) {
  .fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
