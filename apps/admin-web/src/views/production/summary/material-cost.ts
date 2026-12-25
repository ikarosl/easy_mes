import type { BatchPriceSource } from '@mes/contracts/inventory';
import { createMoneyDecimal } from '@mes/utils/procurement-amount';
import type {
  TaskMaterialIssueDto,
  TaskMaterialSummaryDto,
} from '../../../api/generated/api.schemas';
import {
  batchUnitPriceLabel,
  purchaseUnitPriceLabel,
} from '../../inventory/batch-pricing-presentation';

const Money = createMoneyDecimal();

export function money(amount: string | null, digits = 2): string {
  if (amount === null) return '—';
  const value = new Money(amount);
  if (value.gt(0) && value.toDecimalPlaces(digits).isZero()) {
    return digits === 2 ? '小于 0.01' : '小于 0.0001';
  }
  return value.toFixed(digits);
}

export function sumAmount(lines: { amount: string | null }[]): string | null {
  let sum = new Money(0);
  for (const line of lines) {
    if (line.amount === null) return null;
    sum = sum.plus(line.amount);
  }
  return sum.toFixed();
}

export function unitCost(amount: string | null, output: number): string {
  return amount === null || !output ? '—' : money(new Money(amount).div(output).toFixed(), 4);
}

export function amountChange(amount: string, previous: string): string {
  const delta = new Money(amount).minus(previous);
  if (delta.isZero()) return '无变化';
  return (delta.gt(0) ? '增加 ' : '减少 ') + money(delta.abs().toFixed()) + ' 元';
}

export function costShare(amount: string | null, total: string | null): number | null {
  if (amount === null || total === null || new Money(total).isZero()) return null;
  return new Money(amount).div(total).toNumber();
}

export function priceLabel(
  price: string | null,
  source: BatchPriceSource | null,
  unit: string,
): string {
  if (price === null) return '暂无单价';
  return source === 'purchase'
    ? purchaseUnitPriceLabel(price, unit)
    : batchUnitPriceLabel(price, unit);
}

function byMaterial<T extends { materialId: string }>(lines: T[]) {
  const groups = new Map<string, T[]>();
  for (const line of lines) {
    const group = groups.get(line.materialId);
    if (group) group.push(line);
    else groups.set(line.materialId, [line]);
  }
  return groups;
}

function issueCost(issue: TaskMaterialIssueDto, sources: ReadonlyMap<string, BatchPriceSource>) {
  const source = sources.get(issue.id) ?? issue.priceSource;
  const prices = { manual: issue.manualUnitPrice, purchase: issue.purchaseUnitPrice };
  const price = source === null ? null : prices[source];
  const returned = issue.returns.reduce((sum, row) => sum + row.quantity, 0);
  const net = issue.quantity - returned;
  // 全部退回的领料无需取价。其余明细按原领料逐笔计算，展示时才舍入。
  const amount = net === 0 ? '0' : price === null ? null : new Money(price).times(net).toFixed();
  return { ...issue, source, prices, price, returned, net, amount };
}

export function calculateMaterialCosts(
  summary: TaskMaterialSummaryDto,
  sources: ReadonlyMap<string, BatchPriceSource>,
) {
  const issues = byMaterial(summary.issues);
  const groups = Array.from(byMaterial(summary.demands), ([id, demands]) => {
    const { materialCode: code, materialName: name, unit } = demands[0];
    const additions = demands.filter((row) => row.requestKind === 'manual_addition');
    const lines = (issues.get(id) ?? []).map((issue) => issueCost(issue, sources));
    const issued = lines.reduce((sum, line) => sum + line.quantity, 0);
    const returned = lines.reduce((sum, line) => sum + line.returned, 0);
    return {
      id,
      code,
      name,
      unit,
      additions,
      lines,
      demand: demands.reduce((sum, row) => sum + row.requestedQuantity, 0),
      added: additions.reduce((sum, row) => sum + row.requestedQuantity, 0),
      pending: demands.reduce((sum, row) => sum + row.outstandingQuantity, 0),
      closed: demands.reduce((sum, row) => sum + row.closedQuantity, 0),
      issued,
      returned,
      net: issued - returned,
      missing: lines.filter((line) => line.amount === null).length,
      amount: sumAmount(lines),
    };
  });

  const total = sumAmount(groups);
  return {
    total,
    missing: groups.reduce((sum, row) => sum + row.missing, 0),
    rows: groups.map((row) => ({ ...row, share: costShare(row.amount, total) })),
  };
}

export type CostGroup = ReturnType<typeof calculateMaterialCosts>['rows'][number];
