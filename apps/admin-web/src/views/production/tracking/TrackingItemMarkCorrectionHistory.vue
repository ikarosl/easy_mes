<template>
  <section class="correction-history">
    <div class="history-heading">
      <strong v-if="compact">刻码更正记录 · 当前实际刻码 {{ mark.markCode }}</strong>
      <el-button
        :loading="loading"
        @click="refresh"
        >刷新记录</el-button
      >
    </div>
    <el-alert
      v-if="failed"
      title="刻码更正记录加载失败，请刷新重试"
      type="error"
      :closable="false"
      show-icon
    />
    <el-table
      v-loading="loading"
      :data="rows"
      row-key="id"
      border
      empty-text="暂无刻码更正记录"
    >
      <el-table-column
        label="操作"
        min-width="100"
      >
        <template #default="{ row }">{{
          actionLabels[row.action as keyof typeof actionLabels]
        }}</template>
      </el-table-column>
      <el-table-column
        label="更正前"
        min-width="120"
      >
        <template #default="{ row }">{{ row.previousMarkCode ?? '—' }}</template>
      </el-table-column>
      <el-table-column
        label="更正后"
        min-width="120"
      >
        <template #default="{ row }">{{ row.markCode ?? '—' }}</template>
      </el-table-column>
      <el-table-column
        prop="reason"
        label="更正原因"
        min-width="220"
        show-overflow-tooltip
      />
      <el-table-column
        prop="createdBy"
        label="办理账号 ID"
        min-width="125"
      />
      <el-table-column
        label="更正时间"
        min-width="175"
      >
        <template #default="{ row }">{{ trackingTime(row.createdAt) }}</template>
      </el-table-column>
    </el-table>
    <PaginationFooter
      :total="total"
      :current-page="page"
      :page-size="pageSize"
      :show-page-size="!compact"
      :disabled="loading || !visible"
      compact
      @page-change="changePage"
      @update:page-size="changePageSize"
    />
  </section>
</template>

<script setup lang="ts">
import { listProductionTrackingItemMarkHistory } from '../../../api/generated/production-tracking';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { trackingTime } from './tracking-presentation';
import type { TrackingItemMark } from './tracking-requests';
import { useTrackingRecords } from './use-tracking-records';

const props = defineProps<{
  mark: TrackingItemMark;
  scope: WorkOrderPageScope;
  visible: boolean;
  compact?: boolean;
}>();
const actionLabels = { bind: '绑定刻码', correct: '更正刻码', cancel: '解除绑定' };
const { rows, total, page, pageSize, loading, failed, refresh, changePage, changePageSize } =
  useTrackingRecords({
    scope: props.scope,
    visible: () => props.visible,
    sourceKey: () => `${props.mark.id}:${props.mark.version}`,
    fetchPage: (page, pageSize, signal) =>
      listProductionTrackingItemMarkHistory(
        props.mark.id,
        { page, pageSize },
        { signal, skipErrorHandling: true },
      ),
  });
</script>

<style scoped>
.correction-history {
  display: grid;
  gap: 12px;
  padding: 12px 20px;
}
.history-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.history-heading .el-button {
  margin-inline-start: auto;
}
</style>
