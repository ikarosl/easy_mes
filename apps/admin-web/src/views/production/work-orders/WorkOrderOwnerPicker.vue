<template>
  <RemoteSearchSelect
    ref="ownerSelect"
    v-model="ownerId"
    :aria-label="technical ? '技术负责人' : taskCandidates ? '市场负责人' : '负责人'"
    :placeholder="placeholder ?? '请选择工单负责人'"
    empty-text="暂无符合条件的用户"
    :options="options"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :missing-selection-label="missingSelectionLabel"
    paginated
    @open="open"
    @search="search"
    @refresh="refresh"
    @load-more="loadMore"
  />
</template>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import type { WorkOrderOwnerOptionDto } from '../../../api/generated/api.schemas';
import {
  listProductionTaskOwnerOptions,
  listTechnicalOwnerOptions,
} from '../../../api/generated/production-tasks';
import { listWorkOrderOwnerOptions } from '../../../api/generated/work-orders';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { showTaskReadError } from '../tasks/task-requests';
import { showWorkOrderReadError, type WorkOrderPageScope } from './work-order-requests';

type SelectedOwner = Omit<WorkOrderOwnerOptionDto, 'enabled'> & { enabled: boolean | null };

const props = defineProps<{
  originalOwner?: SelectedOwner;
  taskCandidates?: boolean;
  technical?: boolean;
  placeholder?: string;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const ownerId = defineModel<string | null>({ required: true });
const ownerSelect = useTemplateRef<{ blur: () => void }>('ownerSelect');
const rememberedOwner = shallowRef<WorkOrderOwnerOptionDto>();
const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<WorkOrderOwnerOptionDto>({
    async fetchPage(query, signal) {
      const searchOptions = props.technical
        ? listTechnicalOwnerOptions
        : props.taskCandidates
          ? listProductionTaskOwnerOptions
          : listWorkOrderOwnerOptions;
      const { data } = await searchOptions(query, { signal, skipErrorHandling: true });
      return data;
    },
    active: () => props.visible && props.scope.isCurrent(),
    keywordLimit: 64,
    pageSize: 50,
    onError: (cause) => {
      const showError = props.taskCandidates ? showTaskReadError : showWorkOrderReadError;
      showError(cause, '负责人候选未加载，请重试加载。', props.visible);
    },
  });

const options = computed(() =>
  items.value.map((owner) => ({
    value: owner.id,
    label: ownerLabel(owner),
    disabled: !owner.enabled || failed.value,
  })),
);
const selectedOwner = computed(() => items.value.find((owner) => owner.id === ownerId.value));
const missingSelectionLabel = computed(() => {
  const id = ownerId.value;
  if (!id) return undefined;
  if (rememberedOwner.value?.id === id) return ownerLabel(rememberedOwner.value);
  if (props.originalOwner?.id === id) return ownerLabel(props.originalOwner);
  return id;
});

function ownerLabel(owner: SelectedOwner): string {
  return owner.enabled === false ? `${owner.displayName}（已停用）` : owner.displayName;
}

watch(selectedOwner, (owner) => {
  if (owner) rememberedOwner.value = owner;
});
watch(
  () => props.visible,
  (visible) => {
    if (!visible) ownerSelect.value?.blur();
  },
);
</script>
