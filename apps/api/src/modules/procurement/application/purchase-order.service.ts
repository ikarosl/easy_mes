import { Injectable } from '@nestjs/common';
import { IdentityService } from '../../identity/public.js';
import {
  type PurchaseCommandContext,
  type PurchaseHistoryQuery,
  type PurchaseListQuery,
  type PurchaseOrderCommand,
  type PurchaseOrderHistoryItem,
  PurchaseOrderRepository,
  type PurchasePage,
  type PurchasePageQuery,
} from './ports/purchase-order.repository.js';

import type { DemandPurchaseInput } from '../domain/purchase-demand.js';
function pageQuery(query: Partial<PurchasePageQuery>): PurchasePageQuery {
  return { page: query.page ?? 1, pageSize: query.pageSize ?? 10, keyword: query.keyword };
}

@Injectable()
export class PurchaseOrderService {
  constructor(
    private readonly repository: PurchaseOrderRepository,
    private readonly identity: IdentityService,
  ) {}

  list(query: Partial<PurchaseListQuery>) {
    const { status, supplierId, taskId, demandId, source } = query;
    return this.repository.list({
      ...pageQuery(query),
      status,
      supplierId,
      taskId,
      demandId,
      source,
    });
  }

  listDemandTasks(query: Partial<PurchasePageQuery>) {
    return this.repository.listDemandTasks(pageQuery(query));
  }

  listDemands(query: Partial<PurchasePageQuery> & { taskId: string; materialIds?: string }) {
    return this.repository.listDemands({
      ...pageQuery(query),
      taskId: query.taskId,
      materialIds: query.materialIds,
    });
  }

  createDemandDrafts(input: DemandPurchaseInput, context: PurchaseCommandContext) {
    return this.repository.createDemandDrafts(input, context);
  }
  get(id: string, includeReceiptHistory = false, includeDemandSources = false) {
    return this.repository.get(id, includeReceiptHistory, includeDemandSources);
  }

  async listHistory(
    id: string,
    query: Partial<PurchaseHistoryQuery>,
  ): Promise<PurchasePage<PurchaseOrderHistoryItem>> {
    const { page, pageSize } = pageQuery(query);
    const history = await this.repository.listHistory(id, {
      page,
      pageSize,
      materialId: query.materialId,
    });
    const actorIds = history.items
      .map(({ actorId }) => actorId)
      .filter((actorId) => actorId !== '0');
    const actors = await this.identity.findUserOptions(actorIds);
    return {
      ...history,
      items: history.items.map((item) => ({
        ...item,
        actorName: actors.get(item.actorId)?.displayName ?? null,
      })),
    };
  }

  listSuppliers(query: Partial<PurchasePageQuery>) {
    return this.repository.listSuppliers(pageQuery(query));
  }

  listMaterials(query: Partial<PurchasePageQuery>) {
    return this.repository.listMaterials(pageQuery(query));
  }

  execute(command: PurchaseOrderCommand, context: PurchaseCommandContext) {
    return this.repository.execute(command, context);
  }
}
