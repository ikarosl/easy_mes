<script setup lang="ts">
import { reportTypeLabels } from '@mes/contracts/production';
import RouteDialog from '../../../components/RouteDialog.vue';
import type { PreviewReport } from './report-preview';

defineProps<{ rows: PreviewReport[] }>();
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <RouteDialog
    title="报工明细"
    :model-value="true"
    width="min(1100px, calc(100% - 32px))"
    @closed="emit('close')"
  >
    <div class="detail-section-label">
      <el-tag
        type="warning"
        size="small"
        >示例数据</el-tag
      >
      <span>共 {{ rows.length }} 笔</span>
    </div>
    <el-table
      :data="rows"
      max-height="55vh"
    >
      <el-table-column
        label="报工时间"
        min-width="150"
      >
        <template #default="{ row }">{{ row.date }} {{ row.time }}</template>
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
        <template #default="{ row }">{{ row.stepOrder }}. {{ row.stepName }}</template>
      </el-table-column>
      <el-table-column
        label="操作员"
        min-width="90"
      >
        <template #default="{ row }">{{ row.operatorCode }} / {{ row.operatorName }}</template>
      </el-table-column>
      <el-table-column
        label="报工方式 / 追踪卡"
        min-width="168"
      >
        <template #default="{ row }">
          {{ row.cardNo ? reportTypeLabels.tracking : reportTypeLabels.auxiliary }}
          <div
            v-if="row.cardNo"
            class="secondary"
          >
            {{ row.cardNo }}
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
          ><strong>{{ row.trackingQuantity + row.auxiliaryQuantity }}</strong></template
        >
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button @click="emit('close')">关闭</el-button>
    </template>
  </RouteDialog>
</template>

<style scoped>
.detail-section-label {
  margin-bottom: 12px;
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
