import type { StepReportSummaryDto } from '../../../api/generated/api.schemas';
import { previewTasks, type SummaryTask } from './summary-preview';

export interface PreviewReport extends StepReportSummaryDto {
  date: string;
  time: string;
  cardNo: string | null;
}

export const operators = [
  { id: '1', name: '林红' },
  { id: '2', name: '张伟' },
  { id: '3', name: '陈敏' },
  { id: '4', name: '李明' },
];
export const processNames = [...new Set(previewTasks.flatMap((task) => task.steps))];

// 每行代表一笔已完成的报工。没有卡号的是辅助报工。
function report(
  task: SummaryTask,
  stepOrder: number,
  completedAt: string,
  operatorId: string,
  input: number,
  scrap: number,
  card?: number,
): PreviewReport {
  const operator = operators.find((item) => item.id === operatorId)!;
  const stepName = task.steps[stepOrder - 1];
  const processStepId = String(processNames.indexOf(stepName) + 1);
  const [date, time] = completedAt.split(' ');
  return {
    taskNo: task.taskNo,
    taskId: String(previewTasks.indexOf(task) + 1),
    productName: task.product,
    stepId: String(stepOrder),
    stepOrder,
    stepName,
    processStepId,
    stepCode: 'GX0' + processStepId,
    operatorId,
    operatorName: operator.name,
    operatorCode: operator.id,
    date,
    time,
    cardNo: card ? task.taskNo + '-k-' + card : null,
    inputQuantity: input,
    scrapQuantity: scrap,
    trackingCount: card ? 1 : 0,
    auxiliaryCount: card ? 0 : 1,
    trackingQuantity: card ? input - scrap : 0,
    auxiliaryQuantity: card ? 0 : input - scrap,
  };
}

const [microstrip, coaxial, embedded] = previewTasks;
export const previewReports = [
  report(embedded, 1, '2026-12-18 14:20', '1', 100, 0, 1),
  report(embedded, 1, '2026-12-19 10:25', '2', 100, 0, 2),
  report(embedded, 2, '2026-12-19 15:30', '3', 100, 0, 1),
  report(embedded, 2, '2026-12-20 11:20', '1', 100, 0, 2),
  report(microstrip, 1, '2026-12-21 08:45', '4', 100, 0),
  report(microstrip, 2, '2026-12-21 10:50', '1', 51, 1, 1),
  report(microstrip, 2, '2026-12-21 11:15', '2', 41, 0, 2),
  report(microstrip, 2, '2026-12-21 11:50', '4', 8, 0),
  report(microstrip, 3, '2026-12-21 14:10', '3', 50, 0, 1),
  report(microstrip, 3, '2026-12-21 15:40', '1', 41, 1, 2),
  report(microstrip, 3, '2026-12-21 16:10', '1', 8, 0),
  report(coaxial, 1, '2026-12-22 08:20', '1', 120, 0),
  report(coaxial, 1, '2026-12-22 09:00', '4', 180, 0),
  report(microstrip, 4, '2026-12-22 10:05', '2', 50, 0, 1),
  report(coaxial, 2, '2026-12-22 11:10', '2', 75, 0, 1),
  report(coaxial, 2, '2026-12-22 11:40', '1', 75, 2, 2),
  report(microstrip, 4, '2026-12-22 13:50', '2', 40, 0, 2),
  report(microstrip, 4, '2026-12-22 16:20', '3', 8, 0),
].reverse();

export function reportTotals(rows: StepReportSummaryDto[]) {
  const totals = { input: 0, scrap: 0, tracking: 0, auxiliary: 0 };
  for (const row of rows) {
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
