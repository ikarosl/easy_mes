<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';
import { reportTypeLabels, trackingPermissions, type ReportType } from '@mes/contracts/production';
import type { ListProductionTrackingReportsParams } from '../../../api/generated/api.schemas';
import { listProductionTrackingReports } from '../../../api/generated/production-tracking';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useAuthStore } from '../../../stores/auth';
import { trackingPersonnelLabel, trackingTime } from '../tracking/tracking-presentation';
import { useTrackingRecords } from '../tracking/use-tracking-records';

const props = defineProps<{ filter: ListProductionTrackingReportsParams }>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const { loading, failed, page, pageSize, total, rows, changePage, changePageSize, refresh } =
  useTrackingRecords({
    scope: {
      isCurrent: () =>
        auth.sessionGeneration === generation && auth.hasPermission(trackingPermissions.view),
      isActive: () => true,
    },
    visible: () => true,
    sourceKey: () => JSON.stringify(props.filter),
    resetOnSourceChange: true,
    fetchPage: (page, pageSize, signal) =>
      listProductionTrackingReports(
        { ...props.filter, page, pageSize },
        { signal, skipErrorHandling: true },
      ),
  });
</script>

<template>
  <RouteDialog
    title="报工明细"
    :model-value="true"
    width="min(1100px, calc(100% - 32px))"
    @closed="emit('close')"
  >
    <div class="detail-section-heading">
      <div class="detail-section-label">
        <span>{{
          filter.startDate ? filter.startDate + ' 至 ' + filter.endDate : '任务全程'
        }}</span>
        <small v-if="total !== undefined">共 {{ total }} 笔</small>
      </div>
      <el-tooltip content="刷新报工明细">
        <el-button
          :icon="Refresh"
          :loading="loading"
          aria-label="刷新报工明细"
          @click="refresh"
        />
      </el-tooltip>
    </div>
    <el-table
      v-loading="loading"
      :data="rows"
      :empty-text="failed ? '报工明细未加载，请刷新' : '当前条件下没有报工记录'"
      max-height="55vh"
    >
      <el-table-column
        label="报工时间"
        min-width="174"
      >
        <template #default="{ row }">{{ trackingTime(row.completedAt) }}</template>
      </el-table-column>
      <el-table-column
        label="生产任务"
        min-width="150"
      >
        <template #default="{ row }">
          {{ row.taskNo }}
          <div class="secondary">{{ row.productName }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="工序"
        min-width="86"
      >
        <template #default="{ row }"
          >{{ row.stepOrder ? row.stepOrder + '. ' : '单独登记 · ' }}{{ row.stepName }}
          <div class="secondary">{{ row.stepCode }}</div></template
        >
      </el-table-column>
      <el-table-column
        label="操作员"
        min-width="90"
      >
        <template #default="{ row }">{{
          row.operatorId
            ? trackingPersonnelLabel(row.operatorCode, row.operatorName)
            : '未登记操作员'
        }}</template>
      </el-table-column>
      <el-table-column
        label="报工方式 / 追踪卡"
        min-width="168"
      >
        <template #default="{ row }">
          {{ reportTypeLabels[row.reportType as ReportType] }}
          <div
            v-if="row.cardNo"
            class="secondary"
          >
            {{ row.cardNo }}{{ row.completionKind === 'scrapped' ? ' · 整盘报废' : '' }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="投入量"
        prop="inputQuantity"
        align="right"
        min-width="76"
      />
      <el-table-column
        label="报废量"
        prop="scrapQuantity"
        align="right"
        min-width="76"
      />
      <el-table-column
        label="报工量"
        align="right"
        min-width="76"
      >
        <template #default="{ row }"
          ><strong>{{ row.reportedQuantity }}</strong></template
        >
      </el-table-column>
    </el-table>
    <template #footer>
      <el-pagination
        v-if="total && total > 10"
        :current-page="page"
        :page-size="pageSize"
        :page-sizes="[10, 20, 50, 100]"
        :total="total"
        layout="sizes, prev, pager, next"
        :pager-count="5"
        small
        @update:current-page="changePage"
        @update:page-size="changePageSize"
      />
      <el-button @click="emit('close')">关闭</el-button>
    </template>
  </RouteDialog>
</template>

<style scoped>
.detail-section-heading {
  margin-bottom: 12px;
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.el-pagination {
  display: inline-flex;
  vertical-align: middle;
  margin-right: 12px;
}
</style>
