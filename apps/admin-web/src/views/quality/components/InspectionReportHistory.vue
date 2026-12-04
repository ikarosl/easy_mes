<template>
  <el-table
    :data="history?.items ?? []"
    v-loading="loading"
    row-key="id"
  >
    <template #empty>{{ loading ? '正在读取报告历史…' : '暂无报告记录' }}</template>
    <el-table-column
      label="报告编号"
      min-width="170"
    >
      <template #default="{ row }">
        <el-button
          type="primary"
          link
          @click="$emit('openReport', row.id)"
          >{{ row.reportNo }}</el-button
        >
      </template>
    </el-table-column>
    <el-table-column
      label="检验时间"
      width="170"
    >
      <template #default="{ row }">{{ formatBeijingDateTime(row.inspectedAt) }}</template>
    </el-table-column>
    <el-table-column
      label="登记时间"
      width="170"
    >
      <template #default="{ row }">{{ formatBeijingDateTime(row.createdAt) }}</template>
    </el-table-column>
    <el-table-column
      label="检验方式"
      width="85"
    >
      <template #default="{ row }">{{
        incomingInspectionMethodLabels[row.inspectionMethod as IncomingInspectionMethod]
      }}</template>
    </el-table-column>
    <el-table-column
      label="合格 / 不合格"
      min-width="126"
    >
      <template #default="{ row }"
        >{{ row.qualifiedQuantity }} / {{ row.unqualifiedQuantity }} {{ unit }}</template
      >
    </el-table-column>
    <el-table-column
      label="记录状态"
      width="90"
    >
      <template #default="{ row }">
        <el-tag :type="row.id === history?.currentReportId ? 'primary' : 'info'">
          {{ row.id === history?.currentReportId ? '当前' : '历史' }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column
      label="操作"
      width="108"
      fixed="right"
    >
      <template #default="{ row }">
        <el-button
          type="primary"
          link
          @click="$emit('openReport', row.id)"
          >查看 / 打印</el-button
        >
      </template>
    </el-table-column>
  </el-table>
  <PaginationFooter
    v-if="history"
    :total="history.total"
    :current-page="history.page"
    :page-size="history.pageSize"
    total-suffix="条报告记录"
    :disabled="loading"
    @page-change="$emit('changePage', $event)"
    @update:page-size="$emit('changePageSize', $event)"
  />
</template>

<script setup lang="ts">
import { incomingInspectionMethodLabels } from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import type {
  IncomingInspectionMethod,
  InspectionReportPageDto,
} from '../../../api/generated/api.schemas';
import PaginationFooter from '../../../components/PaginationFooter.vue';

defineProps<{ history?: InspectionReportPageDto; loading: boolean; unit: string }>();
defineEmits<{
  openReport: [id: string];
  changePage: [page: number];
  changePageSize: [pageSize: number];
}>();
</script>
