<template>
  <ChangeHistoryDrawer
    :model-value="visible"
    :title="`${mark.status === 'cancelled' ? '解除绑定前刻码' : '刻码'} ${mark.markCode} · ${mark.cardNo} · 变更记录`"
    :state="state"
    @update:model-value="
      (open) => {
        if (!open) $emit('close');
      }
    "
    @load-earlier="loadEarlier"
    @retry="retry"
  >
    <template #footer>
      <el-button
        :loading="state.loading === 'latest'"
        @click="refresh"
        >刷新记录</el-button
      >
    </template>
  </ChangeHistoryDrawer>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { listProductionTrackingItemMarkChanges } from '../../../api/generated/production-tracking';
import ChangeHistoryDrawer from '../../../components/ChangeHistoryDrawer.vue';
import { useProductionHistoryQuery } from '../history/use-production-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { describeTrackingItemMarkChange } from './tracking-item-mark-history';
import type { TrackingItemMark } from './tracking-requests';

const props = defineProps<{
  mark: TrackingItemMark;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
defineEmits<{ close: [] }>();

const { state, refresh, loadEarlier, retry } = useProductionHistoryQuery(
  computed(() => props.mark.id),
  {
    isCurrent: () => props.scope.isCurrent(),
    isActive: () => props.visible && props.scope.isActive(),
  },
  (id, pagination, options) =>
    listProductionTrackingItemMarkChanges(id, pagination, { ...options, skipErrorHandling: true }),
  describeTrackingItemMarkChange,
);
watch(() => props.mark.version, refresh);
</script>
