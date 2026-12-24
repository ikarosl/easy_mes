<template>
  <el-radio-group
    v-if="mode === 'order' && !productId && !disabled"
    v-model="orderSearchField"
    size="small"
    aria-label="所属工单搜索范围"
    @change="search('')"
  >
    <el-radio value="workOrderNo">工单号</el-radio>
    <el-radio value="productKeyword">产品</el-radio>
  </el-radio-group>
  <RemoteSearchSelect
    :key="orderSearchField"
    ref="select"
    :model-value="model"
    :aria-label="labels[mode].field"
    :placeholder="searchPlaceholder"
    :disabled="disabled"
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
import { workOrderTypeLabels, type WorkOrderType } from '@mes/contracts/production';
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import {
  listProductionTaskRouteOptions,
  listProductionTaskWorkOrderOptions,
} from '../../../api/generated/production-tasks';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { showTaskReadError, type TaskWorkOrderOption } from './task-requests';

interface Candidate {
  id: string;
  label: string;
  order?: TaskWorkOrderOption;
}

const props = defineProps<{
  mode: 'route' | 'order';
  visible: boolean;
  scope: WorkOrderPageScope;
  placeholder?: string;
  disabled?: boolean;
  originalLabel?: string;
  originalOrderType?: WorkOrderType | null;
  productId?: string | null;
  taskType?: WorkOrderType;
}>();
const emit = defineEmits<{
  'order-selected': [order: TaskWorkOrderOption | undefined];
}>();
const model = defineModel<string | null>({ required: true });
const select = useTemplateRef<{ blur: () => void }>('select');
const selected = shallowRef<Candidate>();
const orderSearchField = ref<'workOrderNo' | 'productKeyword'>('workOrderNo');
const searchByProduct = computed(
  () => !props.productId && orderSearchField.value === 'productKeyword',
);
let routeOptions: Candidate[] | undefined;
const labels = {
  route: {
    field: '工艺路线',
    placeholder: '请选择启用的工艺路线',
    empty: '暂无符合条件的启用路线',
  },
  order: { field: '所属工单', placeholder: '请选择开放工单', empty: '暂无符合条件的开放工单' },
};

const searchPlaceholder = computed(() => {
  if (props.mode === 'route' || props.disabled)
    return props.placeholder ?? labels[props.mode].placeholder;
  return searchByProduct.value ? '搜索产品编码或名称' : '搜索工单号';
});

const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<Candidate>({
    async fetchPage(query, signal) {
      if (props.mode === 'route') {
        if (!routeOptions) {
          const { data } = await listProductionTaskRouteOptions({
            signal,
            skipErrorHandling: true,
          });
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
      const { data } = await listProductionTaskWorkOrderOptions(
        {
          page: query.page,
          pageSize: query.pageSize,
          productId: props.productId ?? undefined,
          workOrderNo: searchByProduct.value ? undefined : query.keyword,
          productKeyword: searchByProduct.value ? query.keyword : undefined,
        },
        { signal, skipErrorHandling: true },
      );
      return {
        ...data,
        items: data.items.map((order) => ({
          id: order.id,
          label: [order.workOrderNo, order.productCode, order.productName]
            .filter(Boolean)
            .join(' / '),
          order,
        })),
      };
    },
    active: () => props.visible && props.scope.isCurrent(),
    onError: (cause) =>
      showTaskReadError(cause, `${labels[props.mode].field}选项未加载，请重试。`, props.visible),
  });

const options = computed(() =>
  items.value.map(({ id, label, order }) => ({
    value: id,
    label: candidateLabel(label, order?.orderType),
    disabled: failed.value || hasTypeMismatch(order?.orderType),
  })),
);
const missingLabel = computed(() => {
  const candidate = selected.value;
  if (candidate && candidate.id === model.value)
    return candidateLabel(candidate.label, candidate.order?.orderType);
  if (props.originalLabel !== undefined)
    return candidateLabel(props.originalLabel, props.originalOrderType);
});

function hasTypeMismatch(orderType?: WorkOrderType | null): boolean {
  return Boolean(orderType && props.taskType && orderType !== props.taskType);
}

function candidateLabel(label: string, orderType?: WorkOrderType | null): string {
  if (!orderType) return label;
  const typedLabel = `${workOrderTypeLabels[orderType]} / ${label}`;
  return hasTypeMismatch(orderType) ? `类型不匹配 / ${typedLabel}` : typedLabel;
}

function onSelect(id: string | null): void {
  const candidate = items.value.find((item) => item.id === id);
  if (id !== null && (!candidate || failed.value || hasTypeMismatch(candidate.order?.orderType)))
    return;
  selected.value = candidate;
  model.value = candidate?.id ?? null;
  if (props.mode === 'order') emit('order-selected', candidate?.order);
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
