<template>
  <RemoteSearchSelect
    ref="select"
    :model-value="choice?.materialId ?? null"
    :aria-label="label"
    :options="options"
    :missing-selection-label="choice ? optionLabel(choice) : undefined"
    :loading="materials.loading.value"
    :error="materials.failed.value"
    :has-more="materials.hasMore.value"
    :disabled="disabled"
    placeholder="请选择物料"
    empty-text="暂无可用物料"
    paginated
    @update:model-value="selectMaterial"
    @open="materials.open"
    @search="materials.search"
    @refresh="materials.refresh"
    @load-more="materials.loadMore"
  />
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import type { TaskMaterialOptionDto } from '../../../api/generated/api.schemas';
import { listTaskMaterialOptions } from '../../../api/generated/production-tasks';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';

const props = defineProps<{
  taskId: string;
  label: string;
  visible: boolean;
  disabled: boolean;
}>();
const choice = defineModel<TaskMaterialOptionDto | null>({ required: true });
const select = useTemplateRef<InstanceType<typeof RemoteSearchSelect>>('select');
const materials = usePagedSearchOptions<TaskMaterialOptionDto & { id: string }>({
  active: () => props.visible && !props.disabled,
  async fetchPage(query, signal) {
    const { data } = await listTaskMaterialOptions(props.taskId, query, {
      signal,
      skipErrorHandling: true,
    });
    return {
      items: data.items.map((option) => ({ ...option, id: option.materialId })),
      total: data.total,
    };
  },
});
const options = computed(() =>
  materials.items.value.map((option) => ({
    value: option.id,
    label: optionLabel(option),
  })),
);

function optionLabel(option: TaskMaterialOptionDto): string {
  return `${option.materialCode} / ${option.materialName}`;
}

function selectMaterial(id: string | null): void {
  if (id === null) choice.value = null;
  else {
    const option = materials.items.value.find((entry) => entry.id === id);
    if (option) choice.value = option;
  }
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) select.value?.blur();
  },
);
</script>
