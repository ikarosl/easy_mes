import type { BatchPriceSource } from '@mes/contracts/inventory';
import { createMoneyDecimal } from '@mes/utils/procurement-amount';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { requestFingerprint } from '../../../../common/idempotency/canonical-request-fingerprint.js';
import type { TaskMaterialIssue } from '../../../inventory/public.js';
import type { TaskMaterialDemandLine } from '../../material-demand/domain/task-material-demand.js';
import type { TaskRecord } from '../../tasks/domain/production-task.js';

export interface SaveTaskCost {
  basis: string;
  sources: { issueId: string; source: BatchPriceSource }[];
}

export interface TaskCostInputs {
  task: Pick<
    TaskRecord,
    'id' | 'taskNo' | 'productId' | 'productName' | 'unit' | 'plannedQuantity'
  >;
  outputQuantity: number;
  demands: TaskMaterialDemandLine[];
  issues: TaskMaterialIssue[];
}

export interface TaskCostLine {
  issueId: string;
  orderNo: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  batchId: string;
  batchCode: string;
  issuedQuantity: number;
  returnedQuantity: number;
  source: BatchPriceSource | null;
  unitPrice: string | null;
  amount: string;
}

export interface TaskCostItem {
  id: string;
  revision: number;
  taskNo: string;
  productId: string;
  productName: string;
  unit: string;
  plannedQuantity: number;
  outputQuantity: number;
  totalAmount: string;
  unitCost: string;
  savedByName: string;
  savedAt: string;
}

export interface TaskCostRecord extends TaskCostItem {
  lines: TaskCostLine[];
}

export type NewTaskCost = Omit<TaskCostRecord, 'id' | 'savedByName' | 'savedAt'> & {
  basis: string;
};
export type LatestTaskCost = { record: TaskCostRecord; basis: string } | null;
export type TaskCostVersion = Pick<TaskCostItem, 'id' | 'revision'>;

const Money = createMoneyDecimal();
const invalid = (message: string) =>
  new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', message);

function taskBasis({ task, outputQuantity }: TaskCostInputs) {
  return {
    id: task.id,
    productId: task.productId,
    unit: task.unit,
    plannedQuantity: task.plannedQuantity,
    outputQuantity,
  };
}

function issueBasis(issue: TaskMaterialIssue) {
  return {
    id: issue.id,
    batchId: issue.batchId,
    materialId: issue.materialId,
    quantity: issue.quantity,
    returns: issue.returns.map(({ orderNo, quantity }) => ({ orderNo, quantity })),
  };
}

// 试算期间任何可选单价或最新记录变化，都要求用户重新核对后再保存。
export function trialBasis(data: TaskCostInputs, latestId: string | null): string {
  return requestFingerprint({
    task: taskBasis(data),
    latestId,
    issues: data.issues.map((issue) => ({
      ...issueBasis(issue),
      priceSource: issue.priceSource,
      manual: issue.manualUnitPrice,
      purchase: issue.purchaseUnitPrice,
    })),
  });
}

function priceFor(issue: TaskMaterialIssue, source: BatchPriceSource | null) {
  if (source === null) return null;
  return source === 'manual' ? issue.manualUnitPrice : issue.purchaseUnitPrice;
}

// 已保存的核算只复核实际采用的单价。改了未采用的报价不影响该版本。
export function savedBasis(data: TaskCostInputs, lines: TaskCostLine[]): string {
  const sources = new Map(lines.map((line) => [line.issueId, line.source]));
  return requestFingerprint({
    task: taskBasis(data),
    issues: data.issues.map((issue) => {
      const source = sources.get(issue.id) ?? null;
      return { ...issueBasis(issue), source, unitPrice: priceFor(issue, source) };
    }),
  });
}

export function prepareCost(
  data: TaskCostInputs,
  latest: TaskCostVersion | null,
  input: SaveTaskCost,
): NewTaskCost {
  if (trialBasis(data, latest?.id ?? null) !== input.basis) {
    throw new BusinessRuleError(
      'conflict',
      'CONCURRENT_MODIFICATION',
      '核算数据或最新核算记录已变化，请刷新任务数据后重新核对。',
    );
  }
  const { task, outputQuantity, issues, demands } = data;
  if (!task.productId || !task.productName || !task.unit || outputQuantity <= 0) {
    throw invalid('请先登记产出，再保存核算结果。');
  }
  const choices = new Map(input.sources.map(({ issueId, source }) => [issueId, source]));
  if (choices.size !== input.sources.length) throw invalid('同一笔领料只能选择一次单价来源。');
  const materials = new Map(demands.map((item) => [item.id, item]));
  let total = new Money(0);
  const lines = issues.map((issue): TaskCostLine => {
    const material = materials.get(issue.demandId);
    if (!material || material.materialId !== issue.materialId)
      throw invalid('领料和用料需求不一致，请核对原领料单。');
    const returnedQuantity = issue.returns.reduce((sum, item) => sum + item.quantity, 0);
    const net = issue.quantity - returnedQuantity;
    if (net < 0) throw invalid('已退量超过已领量，请核对原领料单。');
    const source = net ? (choices.get(issue.id) ?? issue.priceSource) : null;
    if (net) choices.delete(issue.id);
    const unitPrice = priceFor(issue, source);
    if (net && unitPrice === null)
      throw invalid(
        '领料单 ' +
          issue.orderNo +
          ' 的批次 ' +
          issue.batchCode +
          ' 缺少可用单价，请核对单价来源。',
      );
    const amount = new Money(unitPrice ?? '0').times(net);
    total = total.plus(amount);
    return {
      issueId: issue.id,
      orderNo: issue.orderNo,
      materialId: issue.materialId,
      materialCode: material.materialCode,
      materialName: material.materialName,
      unit: material.unit,
      batchId: issue.batchId,
      batchCode: issue.batchCode,
      issuedQuantity: issue.quantity,
      returnedQuantity,
      source,
      unitPrice,
      amount: amount.toFixed(),
    };
  });
  if (choices.size) throw invalid('只能为当前任务有净领量的领料明细选择单价来源。');
  return {
    taskNo: task.taskNo,
    productId: task.productId,
    productName: task.productName,
    unit: task.unit,
    plannedQuantity: task.plannedQuantity,
    outputQuantity,
    revision: (latest?.revision ?? 0) + 1,
    basis: savedBasis(data, lines),
    totalAmount: total.toFixed(),
    unitCost: total.div(outputQuantity).toFixed(),
    lines,
  };
}
