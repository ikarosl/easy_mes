<template>
  <section
    :class="{ panel: recent }"
    class="aux-records"
  >
    <header>
      <h3>{{ recent ? '本任务最近辅助报工' : '辅助报工' }}</h3>
      <span
        v-if="highlightId"
        role="status"
        >已登记</span
      >
      <div class="tools">
        <el-button
          link
          :icon="Refresh"
          :loading="loading"
          :disabled="!taskId"
          @click="refresh"
          >刷新</el-button
        >
        <el-button
          v-if="recent && taskId && auth.hasPermission(trackingPermissions.view)"
          link
          type="primary"
          @click="history"
          >查看全部 <el-icon><ArrowRight /></el-icon
        ></el-button>
      </div>
    </header>
    <el-table
      row-key="id"
      v-loading="loading"
      :data="rows"
      :row-class-name="rowClass"
      :empty-text="!taskId ? '请选择当前任务' : failed ? '辅助报工未加载，请刷新' : '暂无辅助报工'"
    >
      <el-table-column
        label="工序"
        min-width="130"
        show-overflow-tooltip
      >
        <template #default="{ row }"
          >{{ row.stepOrder ? row.stepOrder + '. ' : '' }}{{ row.stepName }}
          <div class="code">{{ row.stepCode }}</div></template
        >
      </el-table-column>
      <el-table-column
        label="操作员"
        min-width="105"
        ><template #default="{ row }">{{
          trackingPersonnelLabel(row.operatorCode, row.operatorName)
        }}</template></el-table-column
      >
      <el-table-column
        label="投入量"
        min-width="90"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.inputQuantity ?? null)
        }}</template></el-table-column
      >
      <el-table-column
        label="报废量"
        min-width="90"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.scrapQuantity ?? null)
        }}</template></el-table-column
      >

      <el-table-column
        label="报工量"
        align="right"
        min-width="104"
        ><template #default="{ row }"
          ><strong>{{ trackingQuantity(row.reportedQuantity) }}</strong></template
        ></el-table-column
      >
      <el-table-column
        label="登记组长"
        min-width="128"
        ><template #default="{ row }">{{
          trackingPersonnelLabel(row.reportLeaderCode, row.reportLeaderName)
        }}</template></el-table-column
      >
      <el-table-column
        label="报工时间"
        min-width="175"
        ><template #default="{ row }">{{
          trackingTime(row.completedAt)
        }}</template></el-table-column
      >
      <el-table-column
        v-if="recent"
        label="操作"
        fixed="right"
        width="132"
      >
        <template #default="{ row }">
          <el-button
            type="primary"
            link
            @click="correction = row"
            >{{ canOperate && canCorrectAuxiliary(row) ? '更正报工' : '查看更正记录' }}</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <AuxiliaryCorrectionDialog
      v-if="correction"
      :report="correction"
      :scope="scope"
      :visible="visible"
      @close="correction = undefined"
    />
    <el-pagination
      v-if="!recent && total && total > pageSize"
      :current-page="page"
      :page-size="pageSize"
      :total="total"
      layout="total, prev, pager, next"
      :pager-count="5"
      small
      @update:current-page="changePage"
    />
  </section>
</template>
<script setup lang="ts">
import { Refresh, ArrowRight } from '@element-plus/icons-vue';
import { trackingPermissions, workbenchPermissions } from '@mes/contracts/production';
import { computed, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { listProductionTrackingReports } from '../../../api/generated/production-tracking';
import { useAuthStore } from '../../../stores/auth';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { trackingQuantity, trackingPersonnelLabel, trackingTime } from './tracking-presentation';
import AuxiliaryCorrectionDialog from './AuxiliaryCorrectionDialog.vue';
import {
  lastTrackingChange,
  useAuxiliaryCorrectionWindow,
  type AuxiliaryReport,
} from './tracking-requests';
import { useTrackingRecords } from './use-tracking-records';
const props = defineProps<{
  scope: WorkOrderPageScope;
  taskId: string | null;
  visible: boolean;
  recent?: boolean;
  highlightId?: string;
}>();
const router = useRouter();
const auth = useAuthStore();
const correction = shallowRef<AuxiliaryReport>();
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const { loading, failed, rows, total, page, pageSize, changePage, refresh } = useTrackingRecords({
  scope: props.scope,
  visible: () => props.visible,
  sourceKey: () => props.taskId ?? undefined,
  resetOnSourceChange: true,
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingReports(
      {
        taskId: props.taskId ?? undefined,
        reportType: 'auxiliary',
        page,
        pageSize: props.recent ? 5 : pageSize,
      },
      { signal, skipErrorHandling: true },
    ),
});
const canCorrectAuxiliary = useAuxiliaryCorrectionWindow(() => rows.value);
watch(lastTrackingChange, (change) => {
  if (change && change.taskId === props.taskId && !change.cardId) void refresh();
});
function rowClass({ row }: { row: { id: string } }) {
  return row.id === props.highlightId ? 'saved' : '';
}
function history() {
  if (props.taskId)
    void router.push({
      name: 'production-tracking',
      query: { taskId: props.taskId, view: 'history', reportType: 'auxiliary' },
    });
}
</script>
<style scoped>
.aux-records {
  min-width: 0;
}
.panel {
  background: var(--el-bg-color);
  border-radius: 8px;
  padding: 16px 20px;
  border: 1px solid var(--el-border-color-lighter);
}
header {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
h3 {
  margin: 0;
  font-size: 16px;
}
header span {
  color: var(--el-color-success);
}
.tools {
  margin-left: auto;
}
.code {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.aux-records :deep(.saved) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
