import type { StepReportSummaryDto } from '../../../api/generated/api.schemas';

export type ReportGrouping = 'taskStep' | 'operator';

export interface ReportGroup {
  key: string;
  title: string;
  subtitle: string;
  stepCode?: string;
  inputQuantity: number;
  scrapQuantity: number;
  adjustmentQuantity: number;
  trackingQuantity: number;
  auxiliaryQuantity: number;
  entries: StepReportSummaryDto[];
}

export function reportGroupLabel(row: StepReportSummaryDto, grouping: ReportGrouping) {
  if (grouping === 'operator') {
    return {
      key: row.operatorId ?? 'unassigned',
      title: row.operatorName ?? '未登记操作员',
      subtitle: row.operatorCode ?? '',
    };
  }
  return {
    key: row.taskId + '/' + (row.stepId ?? 'process-' + row.processStepId),
    title: (row.stepOrder === null ? '单独登记 · ' : row.stepOrder + '. ') + row.stepName,
    subtitle: row.taskNo,
    stepCode: row.stepOrder === null ? row.stepCode : undefined,
  };
}

function compareSteps(a: StepReportSummaryDto, b: StepReportSummaryDto) {
  return (
    a.taskNo.localeCompare(b.taskNo, 'zh-CN', { numeric: true }) ||
    (a.stepOrder ?? Infinity) - (b.stepOrder ?? Infinity) ||
    a.stepCode.localeCompare(b.stepCode)
  );
}

export function groupReports(rows: StepReportSummaryDto[], grouping: ReportGrouping) {
  const groups = new Map<string, ReportGroup>();
  // 接口按报工时间倒序返回，同一组沿用最新报工的人员或工序资料。
  for (const row of rows) {
    const label = reportGroupLabel(row, grouping);
    let group = groups.get(label.key);
    if (!group) {
      group = {
        ...label,
        inputQuantity: 0,
        scrapQuantity: 0,
        adjustmentQuantity: 0,
        trackingQuantity: 0,
        auxiliaryQuantity: 0,
        entries: [],
      };
      groups.set(label.key, group);
    }
    group.inputQuantity += row.inputQuantity;
    group.scrapQuantity += row.scrapQuantity;
    group.adjustmentQuantity += row.adjustmentQuantity;
    group.trackingQuantity += row.trackingQuantity;
    group.auxiliaryQuantity += row.auxiliaryQuantity;
    group.entries.push(row);
  }
  const result = [...groups.values()];
  if (grouping === 'taskStep') {
    return result.sort((a, b) => compareSteps(a.entries[0]!, b.entries[0]!));
  }
  for (const group of result) group.entries.sort(compareSteps);
  return result.sort(
    (a, b) =>
      b.trackingQuantity + b.auxiliaryQuantity - (a.trackingQuantity + a.auxiliaryQuantity) ||
      a.subtitle.localeCompare(b.subtitle),
  );
}
