import type { Ref } from 'vue';
import type { ProductionHistoryPageDto } from '../../../api/generated/api.schemas';
import { listProductionTaskHistory } from '../../../api/generated/production-tasks';
import { listWorkOrderHistory } from '../../../api/generated/work-orders';
import { type ChangeHistory, useChangeHistory } from '../../../composables/use-change-history';
import { presentChangeHistoryEntry } from '../../../utils/change-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { describeWorkOrderChange, describeTaskChange } from './production-history';

export type ProductionHistory = ChangeHistory;

type ListHistory = (
  id: string,
  pagination: { page: number; pageSize: number },
  options: { signal: AbortSignal },
) => Promise<{ data: ProductionHistoryPageDto }>;

export function useProductionHistory(
  entity: 'work-order' | 'task',
  detailId: Ref<string | undefined>,
  scope: WorkOrderPageScope,
): ProductionHistory {
  const listHistory = entity === 'work-order' ? listWorkOrderHistory : listProductionTaskHistory;
  const describeChange = entity === 'work-order' ? describeWorkOrderChange : describeTaskChange;
  return useProductionHistoryQuery(detailId, scope, listHistory, describeChange);
}

export function useProductionHistoryQuery(
  detailId: Readonly<Ref<string | undefined>>,
  scope: WorkOrderPageScope,
  listHistory: ListHistory,
  describeChange?: Parameters<typeof presentChangeHistoryEntry>[1],
): ProductionHistory {
  return useChangeHistory(
    detailId,
    scope,
    async (id, params, signal) => (await listHistory(id, params, { signal })).data,
    (row) => presentChangeHistoryEntry(row, describeChange),
  );
}
