<template>
  <section
    v-for="(group, groupIndex) in columnGroups"
    :key="group.key"
    class="report-sheet"
  >
    <div class="report-no">检验单号：{{ report.reportNo }}{{ group.label }}</div>
    <h1>{{ incomingInspectionReportTitle }}</h1>
    <div class="inspection-date">检验日期：{{ inspectionDate }}</div>
    <table class="metadata">
      <colgroup>
        <col style="width: 17.5%" />
        <col style="width: 39.7%" />
        <col style="width: 12.2%" />
        <col style="width: 30.6%" />
      </colgroup>
      <tbody>
        <tr
          v-for="[leftLabel, leftValue, rightLabel, rightValue] in headerRows"
          :key="leftLabel"
        >
          <th scope="row">{{ leftLabel }}</th>
          <td>{{ leftValue }}</td>
          <th scope="row">{{ rightLabel }}</th>
          <td>{{ rightValue }}</td>
        </tr>
      </tbody>
    </table>
    <table
      class="records"
      :class="{ 'reference-columns': group.columns.length === 5 }"
    >
      <colgroup>
        <col style="width: 6.4%" />
        <col
          v-for="(column, columnIndex) in group.columns"
          :key="column.key"
          :style="{ width: `${group.widths[columnIndex]}%` }"
        />
      </colgroup>
      <thead>
        <tr>
          <th class="record-band">检 验</th>
          <th
            v-for="column in group.columns"
            :key="column.key"
            scope="col"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <!-- 左栏保留真实行序并逐行去除内部横线，让长表自然分页。 -->
        <tr
          v-for="(row, rowIndex) in report.inspectionDetails.rows"
          :key="rowIndex"
          :class="{ 'packaging-row': isPackagingRow(row) }"
        >
          <td class="record-band">{{ rowIndex === 0 ? '记录' : '' }}</td>
          <td
            v-for="column in group.columns"
            :key="column.key"
          >
            {{ row[column.key] }}
          </td>
        </tr>
      </tbody>
    </table>
    <template v-if="groupIndex === columnGroups.length - 1">
      <div
        v-if="report.resultNote || report.evidenceReference"
        class="report-notes"
      >
        <div v-if="report.resultNote">异常说明：{{ report.resultNote }}</div>
        <div v-if="report.evidenceReference">检验凭据：{{ report.evidenceReference }}</div>
      </div>
      <div class="signatures">
        <div
          v-for="label in ['编制', '审核', '批准']"
          :key="label"
          class="signature"
        >
          {{ label }}：
        </div>
      </div>
    </template>
  </section>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { incomingInspectionMethodLabels } from '@mes/contracts/procurement';
import { toBeijingDateString, type JsonTableColumn } from '@mes/utils';
import type { InspectionReportDto } from '../../../api/generated/api.schemas';
import { incomingInspectionReportTitle } from '../incoming-inspection-form';

defineOptions({ name: 'IncomingInspectionReport' });
const props = defineProps<{ report: InspectionReportDto }>();

const headerRows = computed<Array<[string, string, string, string]>>(() => {
  const {
    header,
    expiresOn,
    inspectionMethod,
    inspectedQuantity,
    qualifiedQuantity,
    unqualifiedQuantity,
  } = props.report;
  return [
    ['材料名称', header.materialName, '供应商', header.supplierName],
    ['规格型号', header.variantCode, '采购单号', header.purchaseNo],
    ['批次号', header.receiptNo, '有效期', expiresOn ?? ''],
    ['材料编码', header.materialCode, '计量单位', header.unit],
    [
      '检验方式',
      incomingInspectionMethodLabels[inspectionMethod],
      '检查数量',
      String(inspectedQuantity),
    ],
    ['合格数', String(qualifiedQuantity), '不合格数', String(unqualifiedQuantity)],
  ];
});
const inspectionDate = computed(() => toBeijingDateString(props.report.inspectedAt));
const columnGroups = computed(() => {
  const { columns } = props.report.inspectionDetails;
  const groups: JsonTableColumn[][] = [];
  const firstColumn = columns[0];
  if (columns.length <= 6) groups.push(columns);
  else if (firstColumn) {
    // 宽表分栏保留首列和真实行序，避免将全部列压缩到一张纸上。
    for (let offset = 1; offset < columns.length; offset += 5)
      groups.push([firstColumn, ...columns.slice(offset, offset + 5)]);
  }
  return groups.map((group, index) => ({
    key: group.map((column) => column.key).join('\u0000'),
    columns: group,
    widths:
      group.length === 5 ? [11.1, 27.5, 12.2, 28.6, 14.2] : group.map(() => 93.6 / group.length),
    label: groups.length > 1 ? `（分栏 ${index + 1}/${groups.length}）` : '',
  }));
});
function isPackagingRow(row: Record<string, string>): boolean {
  const firstColumn = props.report.inspectionDetails.columns[0];
  return Boolean(firstColumn && row[firstColumn.key] === '包装要求');
}
</script>
