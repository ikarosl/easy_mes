<template>
  <RemoteSearchSelect
    ref="productSelect"
    :model-value="productId"
    aria-label="成品"
    :placeholder="includeInactive ? '全部' : '请选择成品'"
    empty-text="暂无符合条件的成品"
    :options="options"
    :disabled="disabled"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :missing-selection-label="missingSelectionLabel"
    paginated
    @update:model-value="selectProduct"
    @open="open"
    @search="search"
    @refresh="refresh"
    @load-more="loadMore"
  />
</template>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import type { WorkOrderProductOptionDto } from '../../../api/generated/api.schemas';
import { listProductionTaskProductOptions } from '../../../api/generated/production-tasks';
import { listWorkOrderProductOptions } from '../../../api/generated/work-orders';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { showTaskReadError } from '../tasks/task-requests';
import { showWorkOrderReadError, type WorkOrderPageScope } from './work-order-requests';

type WorkOrderProductLabel = Pick<WorkOrderProductOptionDto, 'id' | 'code' | 'name'>;

const props = defineProps<{
  originalProduct?: WorkOrderProductLabel;
  includeInactive?: boolean;
  taskCandidates?: boolean;
  disabled?: boolean;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{ select: [product: WorkOrderProductOptionDto | undefined] }>();
const productId = defineModel<string | null>({ required: true });
const productSelect = useTemplateRef<{ blur: () => void }>('productSelect');
const remembered = shallowRef<WorkOrderProductLabel>();
const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<WorkOrderProductOptionDto>({
    async fetchPage(query, signal) {
      const searchOptions = props.taskCandidates
        ? listProductionTaskProductOptions
        : listWorkOrderProductOptions;
      const { data } = await searchOptions(
        { ...query, includeInactive: props.includeInactive },
        { signal, skipErrorHandling: true },
      );
      return data;
    },
    active: () => props.visible && props.scope.isCurrent(),
    keywordLimit: 100,
    pageSize: 50,
    onError: (cause) => {
      const showError = props.taskCandidates ? showTaskReadError : showWorkOrderReadError;
      showError(cause, '成品选项未加载，请重试加载。', props.visible);
    },
  });

const options = computed(() =>
  items.value.map((product) => ({ value: product.id, label: productLabel(product) })),
);
const missingSelectionLabel = computed(() => {
  const id = productId.value;
  if (!id) return undefined;
  if (remembered.value?.id === id) return productLabel(remembered.value);
  if (props.originalProduct?.id === id) return productLabel(props.originalProduct);
  return id;
});

function productLabel(product: WorkOrderProductLabel): string {
  return product.code ? `${product.code} / ${product.name}` : product.name;
}

function selectProduct(id: string | null): void {
  const product = items.value.find((option) => option.id === id);
  remembered.value = product;
  productId.value = product?.id ?? null;
  emit('select', product);
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) productSelect.value?.blur();
  },
);
</script>
