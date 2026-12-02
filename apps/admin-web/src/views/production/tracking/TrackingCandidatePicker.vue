<template>
  <RemoteSearchSelect
    ref="select"
    :model-value="model"
    :options="options"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :disabled="disabled"
    :placeholder="placeholder"
    :missing-selection-label="currentLabel"
    paginated
    @update:model-value="choose"
    @open="open"
    @search="search"
    @refresh="refresh"
    @load-more="loadMore"
  />
</template>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { listTrackingPersonnelOptions } from '../../../api/generated/identity-personnel';
import { listProductionTrackingTaskOptions } from '../../../api/generated/production-tracking';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { showTrackingReadError } from './tracking-requests';

interface Candidate {
  id: string;
  label: string;
}
const props = defineProps<{
  kind: 'task' | 'personnel';
  scope: WorkOrderPageScope;
  disabled?: boolean;
  activeTasksOnly?: boolean;
  knownLabel?: string;
  searchPlaceholder?: string;
}>();
const model = defineModel<string | null>({ required: true });
const emit = defineEmits<{ selected: [candidate: Candidate | undefined] }>();
const select = useTemplateRef<InstanceType<typeof RemoteSearchSelect>>('select');
const selected = shallowRef<Candidate>();
const placeholder = computed<string>(
  () =>
    props.searchPlaceholder ??
    (props.kind === 'task' ? '搜索任务号 / 成品' : '搜索人员编码 / 姓名'),
);
const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<Candidate>({
    active: () => props.scope.isCurrent() && props.scope.isActive() && !props.disabled,
    async fetchPage(query, signal) {
      const options = { signal, skipErrorHandling: true };
      if (props.kind === 'personnel') {
        const { data } = await listTrackingPersonnelOptions(query, options);
        return {
          ...data,
          items: data.items.map(({ id, code, name }) => ({ id, label: `${code} / ${name}` })),
        };
      }
      const { data } = await listProductionTrackingTaskOptions(
        { ...query, scope: props.activeTasksOnly ? 'active' : 'all' },
        options,
      );
      return {
        ...data,
        items: data.items.map(({ id, taskNo, productCode, productName }) => ({
          id,
          label: [taskNo, productCode, productName].filter(Boolean).join(' / '),
        })),
      };
    },
    onError: (cause) => showTrackingReadError(cause, props.scope),
  });
defineExpose({ refresh, loading, failed, focus: () => select.value?.focus() });

const options = computed(() =>
  items.value.map(({ id, label }) => ({ value: id, label, disabled: failed.value })),
);
const currentLabel = computed(() =>
  selected.value && selected.value.id === model.value ? selected.value.label : props.knownLabel,
);

function choose(id: string | null): void {
  if (id !== null && !items.value.some((item) => item.id === id)) return;
  selected.value = items.value.find((item) => item.id === id);
  model.value = id;
  emit('selected', selected.value);
}

watch(
  () => props.scope.isActive(),
  (active) => {
    if (!active) select.value?.blur();
  },
);
</script>
