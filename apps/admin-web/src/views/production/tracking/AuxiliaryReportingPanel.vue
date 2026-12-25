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
            @selected="selectTask"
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
        <el-form-item>
          <div class="step-heading">
            <label for="auxiliary-step">工序</label>
            <WorkbenchStepSopPreview
              v-if="taskId && stepPicker?.selectedSopFiles?.length"
              :key="stepId"
              :task-id="taskId"
              :step-id="stepId"
              :files="stepPicker.selectedSopFiles"
              :scope="scope"
            />
          </div>
          <AuxiliaryStepSelect
            id="auxiliary-step"
            ref="stepPicker"
            v-model="stepId"
            :task-id="taskId"
            :scope="scope"
            :disabled="locked"
            @change="resetEntry"
          />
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
          label="投入量"
          :error="quantityError"
        >
          <ProductionQuantityInput
            v-model="quantity"
            :disabled="readonly"
            placeholder="输入数量"
          />
        </el-form-item>
        <el-form-item
          label="报废量"
          :error="scrapError"
        >
          <ProductionQuantityInput
            v-model="scrap"
            :minimum="0"
            :disabled="readonly"
          />
        </el-form-item>
        <el-form-item label="报工量"
          ><strong>{{ expected ?? '—' }}</strong></el-form-item
        >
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
import { createTaskStepReport } from '../../../api/generated/production-tracking';
import AuxiliaryStepSelect from './AuxiliaryStepSelect.vue';
import { useAuthStore } from '../../../stores/auth';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import {
  parseProductionQuantity,
  invalidProductionQuantityMessage,
  expectedWorkQuantity,
} from '../production-quantity';
import AuxiliaryReportRecords from './AuxiliaryReportRecords.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import WorkbenchStepSopPreview from './WorkbenchStepSopPreview.vue';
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
const stepPicker = useTemplateRef<InstanceType<typeof AuxiliaryStepSelect>>('stepPicker');
const quantity = ref('');
const scrap = ref('0');
const expected = computed(() => expectedWorkQuantity(quantity.value, scrap.value));
const quantityError = ref('');
const scrapError = ref('');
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
    : unconfirmed.value || quantity.value || scrap.value !== '0' || operatorId.value
      ? 'dirty'
      : 'clean',
);
watch(quantity, () => (quantityError.value = ''));
watch([quantity, scrap], () => (scrapError.value = ''));

function selectTask() {
  stepId.value = '';
  resetEntry();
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
  scrap.value = '0';
  quantityError.value = '';
  scrapError.value = '';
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
  const scrapQuantity = parseProductionQuantity(scrap.value, 0);
  if (scrapQuantity === null || scrapQuantity > amount) {
    scrapError.value = '报废量须为 0 至投入量之间的整数。';
    return;
  }
  const id = taskId.value;
  const body = {
    personnelId: leaderId.value,
    operatorId: operatorId.value,
    stepId: stepId.value,
    inputQuantity: amount,
    scrapQuantity,
  };
  const result = await submission.submit((options) => createTaskStepReport(id, body, options));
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
.step-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  width: 100%;
  margin-bottom: 8px;
  color: var(--el-text-color-regular);
  line-height: 22px;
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
