<template>
  <section class="saved-report">
    <div class="report-heading">
      <div class="report-identity">
        <strong>{{ report.reportNo }}</strong>
        <el-tag
          v-if="currentReportId"
          :type="report.id === currentReportId ? 'primary' : 'info'"
        >
          {{ report.id === currentReportId ? '当前' : '历史' }}
        </el-tag>
      </div>
      <el-button
        :loading="printing"
        @click="printReport"
        >打印进料检验报告</el-button
      >
    </div>
    <el-descriptions
      border
      :column="3"
      size="small"
    >
      <el-descriptions-item label="材料名称">{{ report.header.materialName }}</el-descriptions-item>
      <el-descriptions-item label="材料编码">{{ report.header.materialCode }}</el-descriptions-item>
      <el-descriptions-item label="规格型号">{{ report.header.variantCode }}</el-descriptions-item>
      <el-descriptions-item label="供应商">{{ report.header.supplierName }}</el-descriptions-item>
      <el-descriptions-item label="采购单号">{{ report.header.purchaseNo }}</el-descriptions-item>
      <el-descriptions-item label="来料批次号">{{ report.header.receiptNo }}</el-descriptions-item>
      <el-descriptions-item label="检验时间">{{
        formatBeijingDateTime(report.inspectedAt)
      }}</el-descriptions-item>
      <el-descriptions-item label="有效期">{{ report.expiresOn || '—' }}</el-descriptions-item>
      <el-descriptions-item label="检验方式">{{
        incomingInspectionMethodLabels[report.inspectionMethod]
      }}</el-descriptions-item>
      <el-descriptions-item label="检查数"
        >{{ report.inspectedQuantity }} {{ report.header.unit }}</el-descriptions-item
      >
      <el-descriptions-item label="合格数"
        >{{ report.qualifiedQuantity }} {{ report.header.unit }}</el-descriptions-item
      >
      <el-descriptions-item label="不合格数"
        >{{ report.unqualifiedQuantity }} {{ report.header.unit }}</el-descriptions-item
      >
      <el-descriptions-item label="登记时间">{{
        formatBeijingDateTime(report.createdAt)
      }}</el-descriptions-item>
      <el-descriptions-item
        v-if="report.previousRecordId"
        label="原报告"
        :span="2"
      >
        <el-button
          type="primary"
          link
          @click="$emit('openPrevious', report.previousRecordId)"
        >
          查看原报告
        </el-button>
      </el-descriptions-item>
    </el-descriptions>
    <JsonTableEditor
      :model-value="report.inspectionDetails"
      readonly
    />
    <el-descriptions
      v-if="report.resultNote || report.evidenceReference || report.correctionReason"
      border
      :column="1"
      size="small"
    >
      <el-descriptions-item
        v-if="report.resultNote"
        label="异常说明"
      >
        <span class="report-text">{{ report.resultNote }}</span>
      </el-descriptions-item>
      <el-descriptions-item
        v-if="report.evidenceReference"
        label="检验凭据"
      >
        <span class="report-text">{{ report.evidenceReference }}</span>
      </el-descriptions-item>
      <el-descriptions-item
        v-if="report.correctionReason"
        label="修订原因"
      >
        <span class="report-text">{{ report.correctionReason }}</span>
      </el-descriptions-item>
    </el-descriptions>
  </section>
</template>

<script setup lang="ts">
import { incomingInspectionMethodLabels } from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import { ElMessage } from 'element-plus';
import { ref } from 'vue';
import type { InspectionReportDto } from '../../../api/generated/api.schemas';
import { printIncomingInspectionReport } from '../report/print-incoming-inspection-report';
import JsonTableEditor from './JsonTableEditor.vue';

const props = defineProps<{ report: InspectionReportDto; currentReportId: string | null }>();
defineEmits<{ openPrevious: [id: string] }>();
const printing = ref(false);

async function printReport(): Promise<void> {
  if (printing.value) return;
  printing.value = true;
  try {
    await printIncomingInspectionReport(props.report);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '报告未能打印，请重试。');
  } finally {
    printing.value = false;
  }
}
</script>

<style scoped>
.saved-report {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.report-heading,
.report-identity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.report-heading {
  justify-content: space-between;
}
.report-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
