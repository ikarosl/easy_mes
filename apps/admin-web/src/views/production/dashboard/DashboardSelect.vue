<template>
  <RemoteSearchSelect
    :model-value="modelValue ?? null"
    :options="options"
    :selected-label="selectedLabel ?? (modelValue === selected?.id ? selected?.label : undefined)"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :placeholder="label"
    :empty-text="scope?.onlyInProgress ? '当前筛选范围内没有在制任务' : '没有匹配的记录'"
    paginated
    @search="search"
    @open="open"
    @refresh="refresh"
    @load-more="loadMore"
    @update:model-value="select"
  />
</template>

<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { dashboardOptionKinds, workOrderMaxLength } from '@mes/contracts/production';
import type {
  DashboardOptionDto,
  GetDashboardOptionsParams,
} from '../../../api/generated/api.schemas';
import { getDashboardOptions } from '../../../api/generated/production-dashboard';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { useAuthStore } from '../../../stores/auth';

const props = defineProps<{
  modelValue?: string;
  kind: (typeof dashboardOptionKinds)[number];
  label: string;
  scope?: GetDashboardOptionsParams;
  selectedLabel?: string;
}>();
const emit = defineEmits<{
  'update:modelValue': [id?: string];
  selected: [item: DashboardOptionDto | null];
}>();
const selected = shallowRef<DashboardOptionDto>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<DashboardOptionDto>({
    active: () => auth.sessionGeneration === generation,
    keywordLimit: workOrderMaxLength.keyword,
    async fetchPage({ keyword, page, pageSize }, signal) {
      const { data } = await getDashboardOptions(
        props.kind,
        { ...props.scope, search: keyword, page, pageSize },
        { signal, skipErrorHandling: true },
      );
      return data;
    },
  });
const options = computed(() => items.value.map((item) => ({ value: item.id, label: item.label })));
function select(id: string | null) {
  selected.value = items.value.find((item) => item.id === id);
  emit('update:modelValue', id ?? undefined);
  emit('selected', selected.value ?? null);
}
</script>
