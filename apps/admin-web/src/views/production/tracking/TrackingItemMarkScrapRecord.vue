<template>
  <template v-if="record">
    <span>报废时间 {{ trackingTime(record.createdAt) }}</span>
    <span>本笔报废 {{ record.quantity }} 件 · {{ record.personnelName }}</span>
  </template>
  <el-text
    v-else-if="loading"
    role="status"
    >正在加载报废登记…</el-text
  >
  <div v-else-if="failed">
    <el-text type="warning">报废时间未加载。</el-text>
    <el-button
      type="primary"
      link
      @click="load"
      >重试</el-button
    >
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import { listProductionTrackingAbnormalities } from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { trackingTime } from './tracking-presentation';
import type { TrackingAbnormality, TrackingItemMark } from './tracking-requests';

const props = defineProps<{
  mark: TrackingItemMark;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const record = shallowRef<TrackingAbnormality>();
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));

async function load(): Promise<void> {
  const { cardId, scrapAbnormalityId } = props.mark;
  if (!scrapAbnormalityId || !props.visible || !props.scope.isCurrent() || !reads.isActive())
    return;
  const read = reads.begin(
    () =>
      props.visible &&
      props.scope.isCurrent() &&
      props.mark.cardId === cardId &&
      props.mark.scrapAbnormalityId === scrapAbnormalityId,
  );
  loading.value = true;
  failed.value = false;
  const pageSize = 50;
  try {
    for (let page = 1; ; page++) {
      const { data } = await listProductionTrackingAbnormalities(
        cardId,
        { page, pageSize },
        { signal: read.signal, skipErrorHandling: true },
      );
      if (!read.isCurrent()) return;
      const scrap = data.items.find(({ id }) => id === scrapAbnormalityId);
      if (scrap) {
        record.value = scrap;
        return;
      }
      if (page * pageSize >= data.total) {
        failed.value = true;
        return;
      }
    }
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  [() => props.mark.cardId, () => props.mark.scrapAbnormalityId, () => props.visible],
  ([card, abnormality, visible], [lastCard, lastAbnormality]) => {
    reads.invalidate();
    if (card !== lastCard || abnormality !== lastAbnormality) {
      record.value = undefined;
      failed.value = false;
    }
    if (visible && !record.value) void load();
  },
  { immediate: true },
);
</script>
