<template>
  <RemoteSearchSelect
    :model-value="row.processStepId"
    :options="options"
    :loading="loading"
    :error="failed"
    :has-more="false"
    :disabled="disabled"
    :missing-selection-label="missingLabel"
    :aria-label="`第 ${order} 道工序`"
    placeholder="请选择已有工序"
    empty-text="暂无符合条件的启用工序"
    @update:model-value="selectStep"
    @open="keyword = ''"
    @search="keyword = $event"
    @refresh="$emit('refresh')"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ProcessStepOptionDto } from '../../../api/generated/api.schemas';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { processStepLabel, type RouteStepFields } from '../process-route-fields';

const props = defineProps<{
  row: RouteStepFields;
  order: number;
  steps: ProcessStepOptionDto[];
  loading: boolean;
  failed: boolean;
  disabled: boolean;
}>();
const emit = defineEmits<{ select: [step: ProcessStepOptionDto | null]; refresh: [] }>();
const keyword = ref('');
const options = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return props.steps
    .filter((step) => !term || processStepLabel(step).toLowerCase().includes(term))
    .map((step) => ({ value: step.id, label: processStepLabel(step) }));
});
const missingLabel = computed(() => (props.row.stepName ? processStepLabel(props.row) : undefined));

function selectStep(id: string | null): void {
  if (id === props.row.processStepId) return;
  emit('select', props.steps.find((step) => step.id === id) ?? null);
}
</script>
