<template>
  <el-select
    v-model="model"
    filterable
    clearable
    placeholder="请选择辅助工序"
    :disabled="disabled"
    :loading="loading"
    :no-data-text="failed ? '加载失败，请重新打开' : '暂无启用的辅助工序'"
    @visible-change="loadSteps"
    @change="$emit('change')"
  >
    <el-option
      v-for="step in options"
      :key="step.id"
      :value="step.id"
      :disabled="step === original"
      :label="step.stepCode + ' / ' + step.stepName"
    />
  </el-select>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { AuxiliaryStepOptionDto } from '../../../api/generated/api.schemas';
import { listAuxiliarySteps } from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { showTrackingReadError } from './tracking-requests';

const props = defineProps<{
  scope: WorkOrderPageScope;
  disabled: boolean;
  original?: AuxiliaryStepOptionDto;
}>();
const model = defineModel<string>({ required: true });
defineEmits<{ change: [] }>();
const steps = shallowRef<AuxiliaryStepOptionDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
const options = computed(() => {
  const original = props.original;
  if (
    original &&
    original.id === model.value &&
    !steps.value.some((step) => step.id === original.id)
  )
    return [original, ...steps.value];
  return steps.value;
});

async function loadSteps(open: boolean) {
  if (!open) return;
  const read = reads.begin(props.scope.isCurrent);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listAuxiliarySteps({ signal: read.signal, skipErrorHandling: true });
    if (read.isCurrent()) steps.value = data;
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
