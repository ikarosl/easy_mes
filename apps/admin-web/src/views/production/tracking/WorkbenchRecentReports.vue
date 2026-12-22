<template>
  <section class="recent-reports">
    <header class="reports-heading">
      <div class="reports-title">
        <h2>最近报工</h2>
        <span>{{ error || taskDescription }}</span>
      </div>
      <div class="reports-tools">
        <el-button
          link
          :icon="Refresh"
          :loading="loading"
          :disabled="!taskSelected"
          @click="$emit('refresh')"
          >刷新</el-button
        >
        <el-button
          v-if="taskSelected && canOpenTracking"
          link
          type="primary"
          @click="$emit('history')"
        >
          查看全部 <el-icon><ArrowRight /></el-icon>
        </el-button>
      </div>
    </header>
    <el-table
      v-loading="loading"
      :data="items"
      row-key="id"
    >
      <el-table-column
        label="追踪卡编号"
        min-width="205"
      >
        <template #default="{ row }"
          ><el-button
            link
            type="primary"
            class="card-link"
            @click="$emit('card', row)"
            >{{ row.cardNo }}</el-button
          ></template
        >
      </el-table-column>
      <el-table-column
        label="工序"
        min-width="160"
        ><template #default="{ row }"
          >{{ row.stepOrder }}. {{ row.stepName }}</template
        ></el-table-column
      >
      <el-table-column
        label="操作员"
        min-width="125"
      >
        <template #default="{ row }">
          {{ trackingPersonnelLabel(row.operatorCode, row.operatorName) }}
        </template>
      </el-table-column>
      <el-table-column
        label="办理组长"
        min-width="125"
      >
        <template #default="{ row }">
          {{ trackingPersonnelLabel(row.reportLeaderCode, row.reportLeaderName) }}
        </template>
      </el-table-column>
      <el-table-column
        label="报工量"
        min-width="125"
        align="right"
        ><template #default="{ row }"
          ><strong>{{ trackingQuantity(row.reportedQuantity) }}</strong></template
        ></el-table-column
      >
      <el-table-column
        label="结果"
        min-width="110"
      >
        <template #default="{ row }">
          <el-tag
            size="small"
            :type="row.completionKind === 'scrapped' ? 'danger' : 'success'"
            >{{ trackingCompletionLabel(row.completionKind) }}</el-tag
          >
        </template>
      </el-table-column>
      <el-table-column
        label="完成时间"
        min-width="185"
        ><template #default="{ row }">{{
          trackingTime(row.completedAt)
        }}</template></el-table-column
      >
      <el-table-column
        label="操作"
        width="128"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            :disabled="correctionDisabled || loading || Boolean(error)"
            @click="$emit('correct', row)"
            >{{ canCorrect && canCorrectReport(row) ? '更正报工' : '查看更正记录' }}</el-button
          >
        </template>
      </el-table-column>
      <template #empty>{{ emptyDescription }}</template>
    </el-table>
    <div
      v-if="taskSelected && total !== null"
      class="reports-pagination"
    >
      <el-pagination
        :current-page="page"
        :page-size="pageSize"
        :total="total"
        :pager-count="5"
        :disabled="loading"
        layout="total, prev, pager, next"
        small
        @update:current-page="$emit('page', $event)"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ArrowRight, Refresh } from '@element-plus/icons-vue';
import { useReportCorrectionWindow, type TrackingReport } from './tracking-requests';
import {
  trackingCompletionLabel,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingTime,
} from './tracking-presentation';

const props = defineProps<{
  taskNo: string;
  taskSelected: boolean;
  items: TrackingReport[];
  loading: boolean;
  error: string;
  total: number | null;
  page: number;
  pageSize: number;
  canOpenTracking: boolean;
  canCorrect: boolean;
  correctionDisabled: boolean;
}>();
defineEmits<{
  (event: 'refresh'): void;
  (event: 'history'): void;
  (event: 'card', report: TrackingReport): void;
  (event: 'correct', report: TrackingReport): void;
  (event: 'page', page: number): void;
}>();
const canCorrectReport = useReportCorrectionWindow(() => props.items);
const emptyDescription = computed(() => {
  if (props.loading) return '正在读取最近报工';
  if (props.error) return '记录加载失败，请点击刷新重试';
  return props.taskSelected ? '当前任务暂无报工记录' : '请先选择生产任务';
});
const taskDescription = computed(() => {
  if (!props.taskSelected) return '选择任务后查看报工记录';
  return props.taskNo ? `当前任务 ${props.taskNo}` : '';
});
</script>

<style scoped>
.recent-reports {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.reports-heading,
.reports-title,
.reports-tools {
  display: flex;
  align-items: center;
  gap: 8px 16px;
}
.reports-heading {
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 18px 20px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.reports-title {
  flex-wrap: wrap;
}
.reports-title h2 {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: 16px;
  font-weight: 600;
}
.reports-title > span {
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.7;
}
.reports-tools {
  flex-shrink: 0;
}
.reports-tools .el-button + .el-button {
  margin-left: 0;
}
.recent-reports :deep(.el-table__header th) {
  background: var(--el-fill-color-light);
}
.recent-reports :deep(.el-table__cell) {
  padding: 12px 0;
}
.recent-reports :deep(.el-table .cell) {
  padding: 0 20px;
}
.card-link {
  height: auto;
  white-space: normal;
}
.card-link :deep(span) {
  overflow-wrap: anywhere;
  text-align: left;
}
.reports-pagination {
  display: flex;
  justify-content: safe flex-end;
  overflow-x: auto;
  padding: 12px 20px;
}
</style>
