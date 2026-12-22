<template>
  <el-form-item
    label="发货单"
    :required="required"
    :error="error"
  >
    <RemoteSearchSelect
      :model-value="record?.id ?? null"
      :options="options"
      :loading="shipments.loading.value"
      :error="shipments.failed.value"
      :has-more="shipments.hasMore.value"
      :selected-label="record ? label(record) : undefined"
      :placeholder="required ? '搜索发货单号' : '选填，可在确认出库后关联'"
      empty-text="该任务暂无匹配的待关联发货单"
      paginated
      @update:model-value="select"
      @open="shipments.open"
      @search="shipments.search"
      @refresh="shipments.refresh"
      @load-more="shipments.loadMore"
    />
  </el-form-item>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ShipmentOptionDto } from '../../api/generated/api.schemas';
import { listUnlinkedShipments } from '../../api/generated/inventory';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { formatInventoryQuantity, formatInventoryTime } from './inventory-presentation';

const props = defineProps<{
  taskId: string;
  productId: string;
  quantity: number;
  required?: boolean;
  showErrors: boolean;
  active: boolean;
}>();
const record = defineModel<ShipmentOptionDto>();
const shipments = usePagedSearchOptions({
  active: () => props.active,
  async fetchPage({ keyword, ...page }, signal) {
    const { data } = await listUnlinkedShipments(
      { taskId: props.taskId, shipmentNo: keyword, ...page },
      { signal, skipErrorHandling: true },
    );
    return data;
  },
});
const options = computed(() =>
  shipments.items.value.map((item) => ({
    value: item.id,
    label: item.productId === props.productId ? label(item) : `${label(item)} · 产品不符`,
    disabled: item.productId !== props.productId,
  })),
);
const error = computed(() => {
  if (props.required && props.showErrors && !record.value) return '请选择发货单。';
  if (record.value && record.value.productId !== props.productId)
    return '发货单的产品和出库产品不符。';
  if (record.value && record.value.quantity !== props.quantity)
    return `发货数量 ${formatInventoryQuantity(record.value.quantity)}，出库量 ${formatInventoryQuantity(props.quantity)}，请核对改正后再关联。`;
  return undefined;
});

function label(item: ShipmentOptionDto): string {
  return `${item.shipmentNo} · ${formatInventoryQuantity(item.quantity)} ${item.unit} · ${formatInventoryTime(item.shippedAt)}`;
}

function select(id: string | null) {
  const selected = shipments.items.value.find((item) => item.id === id);
  if (props.active && (!id || selected)) record.value = selected;
}
</script>
