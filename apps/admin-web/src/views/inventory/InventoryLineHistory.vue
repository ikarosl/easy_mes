<template>
  <ChangeHistoryDrawer
    append-to="#admin-content"
    :model-value="Boolean(line)"
    @update:model-value="line = undefined"
    :title="`更正记录 · ${order.orderNo} · ${line?.name ?? ''}（行 ID ${line?.id ?? ''}）`"
    :state="state"
    @load-earlier="loadEarlier"
    @retry="retry"
  />
</template>

<script setup lang="ts">
import { onActivated, onDeactivated, ref } from 'vue';
import type { InventoryLineDto, InventoryOrderDetailDto } from '../../api/generated/api.schemas';
import { listInventoryLineCorrections } from '../../api/generated/inventory';
import ChangeHistoryDrawer from '../../components/ChangeHistoryDrawer.vue';
import { useChangeHistory } from '../../composables/use-change-history';
import { useAuthStore } from '../../stores/auth';
import { changeHistoryEntryMeta } from '../../utils/change-history';
import { inventoryOrderPermissions } from './inventory-navigation';
import {
  formatInventoryQuantity,
  formatInventoryQuantityChange,
  inventoryDirectionLabels,
} from './inventory-presentation';

const props = defineProps<{ order: InventoryOrderDetailDto }>();
const line = defineModel<InventoryLineDto>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const active = ref(true);
onActivated(() => (active.value = true));
onDeactivated(() => (active.value = false));

const { state, loadEarlier, retry } = useChangeHistory(
  line,
  {
    isCurrent: () =>
      generation === auth.sessionGeneration &&
      auth.hasPermission(
        inventoryOrderPermissions(props.order.direction, props.order.sourceType).view,
      ),
    isActive: () => active.value,
  },
  async (line, page, signal) => {
    const { data } = await listInventoryLineCorrections(
      props.order.direction,
      props.order.id,
      line.id,
      page,
      { signal },
    );
    return data;
  },
  (row) => {
    const unit = line.value?.unit ?? '';
    return {
      ...changeHistoryEntryMeta({
        id: row.id,
        actorId: row.createdBy,
        actorName: row.createdByName,
        createdAt: row.createdAt,
      }),
      title: row.afterSource
        ? '采购来源变更'
        : `数量更正 · ${formatInventoryQuantityChange(row.afterQuantity - row.beforeQuantity)} ${unit}`,
      reason: row.reason,
      fields: row.afterSource
        ? [
            {
              label: '采购来源',
              before: row.beforeSource ?? '未关联采购行',
              after: row.afterSource,
            },
          ]
        : [
            {
              label: inventoryDirectionLabels[props.order.direction] + '量',
              before: `${formatInventoryQuantity(row.beforeQuantity)} ${unit}`,
              after: `${formatInventoryQuantity(row.afterQuantity)} ${unit}`,
            },
          ],
    };
  },
);
</script>
