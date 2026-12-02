<template>
  <RouteDialog
    :model-value="visible"
    :title="`实物码绑定 · ${mark.cardNo}`"
    width="min(640px, calc(100% - 28px))"
    body-class="detail-aside-dialog-body"
    :before-close="() => $emit('close')"
  >
    <p class="mark-code">
      {{ mark.status === 'cancelled' ? '解除绑定前刻码' : '当前刻码' }}
      <strong>{{ mark.markCode }}</strong>
    </p>
    <ChangeHistoryTimeline
      :state="state"
      @load-earlier="loadEarlier"
      @retry="retry"
    />
    <template #footer>
      <el-button
        :loading="state.loading === 'latest'"
        @click="refresh"
        >刷新记录</el-button
      >
      <el-button @click="$emit('close')">关闭</el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { listProductionTrackingItemMarkChanges } from '../../../api/generated/production-tracking';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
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

<style scoped>
.mark-code {
  flex-shrink: 0;
  margin: 0 0 12px;
  overflow-wrap: anywhere;
}
</style>
