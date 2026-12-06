<template>
  <RemoteSearchSelect
    ref="select"
    :model-value="choice?.materialVariantId ?? null"
    :aria-label="label"
    :options="options"
    :missing-selection-label="choice ? optionLabel(choice) : undefined"
    :loading="variants.loading.value"
    :error="variants.failed.value"
    :has-more="variants.hasMore.value"
    :disabled="disabled"
    placeholder="请选择精确物料版本"
    empty-text="暂无启用版本"
    paginated
    @update:model-value="selectVariant"
    @open="variants.open"
    @search="variants.search"
    @refresh="variants.refresh"
    @load-more="variants.loadMore"
  />
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import type { TaskMaterialVariantOptionDto } from '../../../api/generated/api.schemas';
import { listTaskMaterialVariantOptions } from '../../../api/generated/production-tasks';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';

const props = defineProps<{
  taskId: string;
  materialId?: string;
  label: string;
  visible: boolean;
  disabled: boolean;
}>();
const choice = defineModel<TaskMaterialVariantOptionDto | null>({ required: true });
const select = useTemplateRef<InstanceType<typeof RemoteSearchSelect>>('select');
const variants = usePagedSearchOptions<TaskMaterialVariantOptionDto & { id: string }>({
  active: () => props.visible && !props.disabled,
  async fetchPage(query, signal) {
    const { data } = await listTaskMaterialVariantOptions(
      props.taskId,
      { ...query, materialId: props.materialId },
      { signal, skipErrorHandling: true },
    );
    return {
      items: data.items.map((option) => ({ ...option, id: option.materialVariantId })),
      total: data.total,
    };
  },
});
const options = computed(() =>
  variants.items.value.map((option) => ({
    value: option.id,
    label: optionLabel(option),
    disabled: !option.selectable,
  })),
);

function optionLabel(option: TaskMaterialVariantOptionDto): string {
  return props.materialId ? option.variantCode : `${option.variantCode} / ${option.materialName}`;
}

function selectVariant(id: string | null): void {
  if (id === null) choice.value = null;
  else {
    const option = variants.items.value.find((entry) => entry.id === id);
    if (option?.selectable) choice.value = option;
  }
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) select.value?.blur();
  },
);
</script>
