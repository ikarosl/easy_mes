import { h } from 'vue';
import type { InspectionReportDto } from '../../../api/generated/api.schemas';
import { incomingInspectionReportTitle } from '../incoming-inspection-form';
import IncomingInspectionReport from './IncomingInspectionReport.vue';
import incomingInspectionReportStyles from './incoming-inspection-report.css?inline';
import { printVueComponent } from './print-vue-component';

export function printIncomingInspectionReport(report: InspectionReportDto): Promise<void> {
  const landscape = report.inspectionDetails.columns.length > 5;
  return printVueComponent({
    title: `${report.reportNo} · ${incomingInspectionReportTitle}`,
    styles: `${incomingInspectionReportStyles}\n@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; }`,
    render: () => h(IncomingInspectionReport, { report }),
    bodyClassName: landscape ? 'landscape' : undefined,
  });
}
