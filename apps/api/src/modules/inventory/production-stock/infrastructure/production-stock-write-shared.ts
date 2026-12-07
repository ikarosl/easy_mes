import { inventoryMaxLines } from '@mes/contracts/inventory';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  invalidStockDraft,
  type StockOrderSnapshot,
} from '../../infrastructure/stock-write-shared.js';

export function validateProductionDraftIds(taskId: string, ids: readonly string[], source: string) {
  if (!isDatabaseId(taskId)) invalidStockDraft('请选择有效的生产任务');
  if (ids.length < 1 || ids.length > inventoryMaxLines) {
    invalidStockDraft(`库存单据须有 1 至 ${inventoryMaxLines} 条有效明细`);
  }
  if (ids.some((id) => !isDatabaseId(id))) invalidStockDraft(`请选择有效的${source}`);
  if (new Set(ids).size !== ids.length) invalidStockDraft(`同一${source}在一张单上只能有一行`);
}

export function productionDraftLines(before: StockOrderSnapshot) {
  const lines = before.lines.filter((line) => line.isRemoved === 0);
  if (
    before.order.kind !== 'material' ||
    !lines.length ||
    lines.some((line) => line.correctsTransactionId !== null)
  ) {
    invalidStockDraft('请从对应的库存数量更正入口办理更正单');
  }
  return lines;
}
