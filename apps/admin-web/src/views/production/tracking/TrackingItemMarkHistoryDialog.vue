<template>
  <RouteDialog
    :model-value="visible"
    :title="`单件刻码记录 · ${mark.markCode}`"
    width="min(940px, calc(100% - 28px))"
    @update:model-value="$emit('close')"
  >
    <TrackingItemMarkCorrectionHistory
      :mark="mark"
      :scope="scope"
      :visible="visible"
    />
    <template #footer>
      <el-button @click="$emit('close')">关闭</el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import RouteDialog from '../../../components/RouteDialog.vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingItemMarkCorrectionHistory from './TrackingItemMarkCorrectionHistory.vue';
import type { TrackingItemMark } from './tracking-requests';

defineProps<{
  mark: TrackingItemMark;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
defineEmits<{ close: [] }>();
</script>
