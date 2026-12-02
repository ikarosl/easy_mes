<template>
  <RemoteSearchSelect
    ref="select"
    :model-value="categoryId || null"
    :options="options"
    :loading="loading"
    :error="failed"
    :has-more="hasMore"
    :placeholder="placeholder"
    :missing-selection-label="missingSelectionLabel"
    empty-text="暂无符合条件的分类"
    paginated
    @update:model-value="categoryId = $event ?? ''"
    @open="open"
    @search="search"
    @refresh="refresh"
    @load-more="loadMore"
  />
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { computed, onMounted, onScopeDispose, shallowRef, useTemplateRef, watch } from 'vue';
import { getRequestError } from '../../api/http';
import type { ProductCategoryOptionDto } from '../../api/generated/api.schemas';
import {
  getProductCategory,
  listProductCategoryOptions,
} from '../../api/generated/product-categories';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { canShowCatalogError } from './use-catalog-list';

type CategoryDisplay = Pick<ProductCategoryOptionDto, 'id' | 'categoryCode' | 'categoryName'> &
  Partial<Pick<ProductCategoryOptionDto, 'status'>>;

const props = defineProps<{
  placeholder: string;
  active: boolean;
  enabledOnly?: boolean;
  excludeId?: string;
  knownCategory?: CategoryDisplay;
  resolveSelection?: boolean;
}>();
const categoryId = defineModel<string>({ required: true });
const select = useTemplateRef<InstanceType<typeof RemoteSearchSelect>>('select');
const remembered = shallowRef<CategoryDisplay>();
const selectionRequest = new AbortController();

const { items, loading, failed, hasMore, open, search, refresh, loadMore } =
  usePagedSearchOptions<ProductCategoryOptionDto>({
    active: () => props.active,
    pageSize: 20,
    keywordLimit: 255,
    onError: (cause) => reportError(cause, '分类选项未加载，请重试。'),
    async fetchPage(query, signal) {
      const { data } = await listProductCategoryOptions(
        { ...query, status: props.enabledOnly ? 1 : undefined },
        { signal },
      );
      return data;
    },
  });

const selected = computed(() => items.value.find((option) => option.id === categoryId.value));
const options = computed(() =>
  items.value
    .filter((category) => category.id !== props.excludeId)
    .map((category) => ({
      value: category.id,
      label: categoryLabel(category),
      disabled: failed.value,
    })),
);
const missingSelectionLabel = computed(() => {
  if (remembered.value?.id === categoryId.value) return categoryLabel(remembered.value);
  if (props.knownCategory?.id === categoryId.value) return categoryLabel(props.knownCategory);
  return categoryId.value || undefined;
});

function categoryLabel(category: CategoryDisplay): string {
  const name = `${category.categoryCode} / ${category.categoryName}`;
  return category.status === 0 ? `${name}（停用）` : name;
}

function reportError(cause: unknown, message: string): void {
  if (props.active && canShowCatalogError(getRequestError(cause))) {
    ElMessage.error({ message, grouping: true });
  }
}

watch(selected, (category) => {
  if (category) remembered.value = category;
});
watch(
  () => props.active,
  (active) => {
    if (!active) select.value?.blur();
  },
);

onMounted(async () => {
  const id = categoryId.value;
  if (!props.resolveSelection || !id) return;
  try {
    const { data } = await getProductCategory(id, { signal: selectionRequest.signal });
    if (
      !selectionRequest.signal.aborted &&
      data?.id === id &&
      categoryId.value === id &&
      !selected.value
    ) {
      remembered.value = data;
    }
  } catch (cause) {
    if (!selectionRequest.signal.aborted && categoryId.value === id) {
      reportError(cause, '原分类名称未加载，请展开分类选项后重试。');
    }
  }
});

onScopeDispose(() => selectionRequest.abort());
</script>
