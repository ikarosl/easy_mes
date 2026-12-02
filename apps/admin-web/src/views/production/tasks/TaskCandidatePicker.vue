<template>
  <RemoteSearchSelect
    ref="select"
    :model-value="model"
    :aria-label="labels[mode].field"
    :placeholder="placeholder ?? labels[mode].placeholder"
    :empty-text="labels[mode].empty"
    :options="options"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :missing-selection-label="missingLabel"
    paginated
    @update:model-value="onSelect"
    @open="open"
    @search="search"
    @refresh="refreshOptions"
    @load-more="loadMore"
  />
</template>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import {
  listProductionTaskRouteOptions,
  listProductionTaskAssignmentCandidates,
  listProductionTaskWorkOrderOptions,
} from '../../../api/generated/production-tasks';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { taskStatusMeta } from './task-presentation';
import {
  showTaskReadError,
  type TaskAssignmentCandidate,
  type TaskWorkOrderOption,
} from './task-requests';

interface Candidate {
  id: string;
  label: string;
  order?: TaskWorkOrderOption;
  task?: TaskAssignmentCandidate;
}

const props = defineProps<{
  mode: 'route' | 'order' | 'task';
  visible: boolean;
  scope: WorkOrderPageScope;
  placeholder?: string;
  originalLabel?: string;
  productId?: string | null;
  workOrderId?: string;
}>();
const emit = defineEmits<{
  'order-selected': [order: TaskWorkOrderOption | undefined];
  'task-selected': [task: TaskAssignmentCandidate | undefined];
}>();
const model = defineModel<string | null>({ required: true });
const select = useTemplateRef<{ blur: () => void }>('select');
const selected = shallowRef<Candidate>();
let routeOptions: Candidate[] | undefined;
const labels = {
  route: {
    field: '工艺路线',
    placeholder: '请选择启用的工艺路线',
    empty: '暂无符合条件的启用路线',
  },
  order: { field: '所属工单', placeholder: '请选择开放工单', empty: '暂无符合条件的开放工单' },
  task: { field: '生产任务', placeholder: '请选择同成品的任务', empty: '暂无可关联的任务' },
};

const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<Candidate>({
    async fetchPage(query, signal) {
      if (props.mode === 'route') {
        if (!routeOptions) {
          const { data } = await listProductionTaskRouteOptions({ signal, skipErrorHandling: true });
          if (signal.aborted) return { items: [], total: 0 };
          routeOptions = data.map((route) => ({
            id: route.id,
            label: `${route.routeCode} / ${route.routeName}`,
          }));
        }
        const keyword = query.keyword?.toLocaleLowerCase();
        const matches = keyword
          ? routeOptions.filter(({ label }) => label.toLocaleLowerCase().includes(keyword))
          : routeOptions;
        const offset = (query.page - 1) * query.pageSize;
        return { items: matches.slice(offset, offset + query.pageSize), total: matches.length };
      }
      if (props.mode === 'order') {
        const { data } = await listProductionTaskWorkOrderOptions(
          { ...query, productId: props.productId ?? undefined },
          { signal, skipErrorHandling: true },
        );
        return {
          ...data,
          items: data.items.map((order) => ({
            id: order.id,
            label: `${order.workOrderNo} / ${order.productCode} / ${order.productName}`,
            order,
          })),
        };
      }
      if (!props.workOrderId) return { items: [], total: 0 };
      const { data } = await listProductionTaskAssignmentCandidates(
        { ...query, workOrderId: props.workOrderId },
        { signal, skipErrorHandling: true },
      );
      return {
        ...data,
        items: data.items.map((task) => ({
          id: task.id,
          label: `${task.taskNo} / ${taskStatusMeta(task.status).label} / ${task.workOrderNo || '未关联工单'}`,
          task,
        })),
      };
    },
    active: () => props.visible && props.scope.isCurrent(),
    onError: (cause) =>
      showTaskReadError(cause, `${labels[props.mode].field}选项未加载，请重试。`, props.visible),
  });

const options = computed(() =>
  items.value.map(({ id, label }) => ({ value: id, label, disabled: failed.value })),
);
const missingLabel = computed(() =>
  selected.value && selected.value.id === model.value ? selected.value.label : props.originalLabel,
);

function onSelect(id: string | null): void {
  selected.value = items.value.find((item) => item.id === id);
  model.value = selected.value?.id ?? null;
  if (props.mode === 'order') emit('order-selected', selected.value?.order);
  if (props.mode === 'task') emit('task-selected', selected.value?.task);
}

function refreshOptions(): void {
  routeOptions = undefined;
  void refresh();
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) select.value?.blur();
  },
);
</script>
