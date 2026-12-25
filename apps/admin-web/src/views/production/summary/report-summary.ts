import type {
  ListProductionTrackingReportsParams,
  ProductionTaskStepDto,
  StepReportSummaryDto,
} from '../../../api/generated/api.schemas';
import { reportStepLabel, trackingPersonnelLabel } from '../tracking/tracking-presentation';
import { groupReports, type ReportGroup, type ReportGrouping } from '../tracking/report-groups';

export interface ReportTask {
  taskNo: string;
  steps: Pick<ProductionTaskStepDto, 'id' | 'stepOrder' | 'stepCode' | 'stepName'>[];
}

export interface ReportOption {
  key: string;
  label: string;
  filter: ListProductionTrackingReportsParams;
}

export const allOperators: ReportOption = { key: '', label: '全部操作员', filter: {} };
export const allSteps: ReportOption = { key: '', label: '全部工序', filter: {} };

export function operatorOptions(rows: StepReportSummaryDto[], selected: ReportOption) {
  const options = new Map<string, ReportOption>();
  for (const row of rows) {
    const key = row.operatorId ?? 'unassigned';
    if (!options.has(key)) {
      options.set(key, {
        key,
        label: row.operatorId
          ? trackingPersonnelLabel(row.operatorCode, row.operatorName)
          : '未登记操作员',
        filter: row.operatorId ? { operatorId: row.operatorId } : { unassignedOperator: true },
      });
    }
  }
  if (selected.key && !options.has(selected.key)) options.set(selected.key, selected);
  return [allOperators, ...options.values()];
}

export function stepOptions(
  rows: StepReportSummaryDto[],
  singleTask: boolean,
  task: ReportTask | null,
  selected: ReportOption,
) {
  const options = new Map<string, ReportOption>();
  // 单任务按路线中的任务工序区分，同一标准工序单独登记的辅助报工另列。
  for (const step of task?.steps ?? []) {
    options.set(step.id, {
      key: step.id,
      label: reportStepLabel(step),
      filter: { stepId: step.id },
    });
  }
  for (const row of rows) {
    const key = (singleTask && row.stepId) || 'process-' + row.processStepId;
    if (options.has(key)) continue;
    if (singleTask && row.stepId) {
      options.set(key, { key, label: reportStepLabel(row), filter: { stepId: row.stepId } });
    } else {
      options.set(key, {
        key,
        label: (singleTask ? '单独登记 · ' : '') + row.stepCode + ' / ' + row.stepName,
        filter: { processStepId: row.processStepId, standaloneStep: singleTask || undefined },
      });
    }
  }
  if (selected.key && !options.has(selected.key)) options.set(selected.key, selected);
  return [allSteps, ...options.values()];
}

export function matchReport(
  row: StepReportSummaryDto,
  filter: ListProductionTrackingReportsParams,
) {
  return (
    (!filter.operatorId || row.operatorId === filter.operatorId) &&
    (!filter.unassignedOperator || row.operatorId === null) &&
    (!filter.stepId || row.stepId === filter.stepId) &&
    (!filter.processStepId || row.processStepId === filter.processStepId) &&
    (!filter.standaloneStep || row.stepId === null)
  );
}

export function reportGroups(
  rows: StepReportSummaryDto[],
  grouping: ReportGrouping,
  includeSteps: ReportTask['steps'],
): ReportGroup[] {
  const groups = groupReports(rows, grouping);
  if (!includeSteps.length) return groups;
  const reported = new Map(groups.map((group) => [group.entries[0].stepId, group]));
  const ordered = includeSteps.map((step) => {
    const group = reported.get(step.id);
    if (group) {
      reported.delete(step.id);
      return group;
    }
    return {
      key: 'empty-step-' + step.id,
      title: step.stepOrder + '. ' + step.stepName,
      subtitle: '',
      inputQuantity: 0,
      scrapQuantity: 0,
      trackingQuantity: 0,
      auxiliaryQuantity: 0,
      entries: [],
    };
  });
  return [...ordered, ...groups.filter((group) => reported.has(group.entries[0].stepId))];
}

export function reportTotals(rows: StepReportSummaryDto[]) {
  const totals = { input: 0, scrap: 0, tracking: 0, auxiliary: 0, count: 0 };
  for (const row of rows) {
    totals.count += row.trackingCount + row.auxiliaryCount;
    totals.input += row.inputQuantity;
    totals.scrap += row.scrapQuantity;
    totals.tracking += row.trackingQuantity;
    totals.auxiliary += row.auxiliaryQuantity;
  }
  return totals;
}

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 });
export function scrapRate(scrap: number, input: number) {
  return input ? percent.format(scrap / input) : '—';
}
