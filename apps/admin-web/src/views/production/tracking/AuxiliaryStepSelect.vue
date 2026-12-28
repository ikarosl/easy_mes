<template>
  <el-select
    v-model="model"
    filterable
    clearable
    :placeholder="taskId ? '请选择工序' : '请先选择当前任务'"
    :disabled="disabled || !taskId"
    :value-on-clear="''"
    :loading="loading"
    :no-data-text="failed ? '加载失败，请重新打开' : '暂无可选工序'"
    @visible-change="loadSteps"
    @change="$emit('change')"
  >
    <el-option
      v-for="step in options"
      :key="step.id"
      :value="step.id"
      :disabled="step === original"
      :label="reportStepLabel(step)"
    />
  </el-select>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { AuxiliaryStepOptionDto } from '../../../api/generated/api.schemas';
import {
  getProductionTrackingWorkbench,
  listAuxiliarySteps,
} from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { reportStepLabel } from './tracking-presentation';
import {
  showTrackingReadError,
  type AuxiliaryReport,
  type TrackingStep,
} from './tracking-requests';

type StepOption = AuxiliaryStepOptionDto & {
  stepOrder?: number | null;
  sopFiles?: TrackingStep['sopFiles'];
};
const props = defineProps<{
  taskId: string | null;
  scope: WorkOrderPageScope;
  disabled: boolean;
  report?: AuxiliaryReport;
}>();
const model = defineModel<string>({ required: true });
defineEmits<{ change: [] }>();
const steps = shallowRef<StepOption[]>([]);
const selectedSopFiles = computed(
  () => steps.value.find((step) => step.id === model.value)?.sopFiles,
);
defineExpose({ selectedSopFiles });
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
const original = computed(() => {
  const report = props.report;
  if (!report) return;
  return {
    id: report.stepId ?? report.processStepId,
    stepOrder: report.stepOrder,
    stepCode: report.stepCode,
    stepName: report.stepName,
  };
});
const options = computed(() => {
  const selected = original.value;
  if (
    selected &&
    selected.id === model.value &&
    !steps.value.some((step) => step.id === selected.id)
  )
    return [selected, ...steps.value];
  return steps.value;
});

watch(
  () => props.taskId,
  () => {
    reads.invalidate();
    steps.value = [];
    failed.value = false;
  },
);

async function loadSteps(open: boolean) {
  const taskId = props.taskId;
  if (!open || !taskId) return;
  const read = reads.begin(() => props.scope.isCurrent() && props.taskId === taskId);
  loading.value = true;
  failed.value = false;
  try {
    const request = { signal: read.signal, skipErrorHandling: true };
    const loaded =
      props.report?.stepId === null
        ? (await listAuxiliarySteps(request)).data
        : (await getProductionTrackingWorkbench(taskId, { includeSops: !props.report }, request))
            .data.steps;
    if (read.isCurrent()) steps.value = loaded;
  } catch (error) {
    if (!read.isCurrent()) return;
    failed.value = true;
    steps.value = [];
    showTrackingReadError(error, props.scope);
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}
</script>
