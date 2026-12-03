import { Injectable } from '@nestjs/common';
import {
  type PurchaseCommandContext,
  type PurchaseListQuery,
  type PurchaseOrderCommand,
  PurchaseOrderRepository,
  type PurchaseOriginQuery,
  type PurchasePageQuery,
} from './ports/purchase-order.repository.js';

function pageQuery(query: Partial<PurchasePageQuery>): PurchasePageQuery {
  return { page: query.page ?? 1, pageSize: query.pageSize ?? 10, keyword: query.keyword };
}

@Injectable()
export class PurchaseOrderService {
  constructor(private readonly repository: PurchaseOrderRepository) {}

  list(query: Partial<PurchaseListQuery>) {
    const { status, supplierId } = query;
    return this.repository.list({ ...pageQuery(query), status, supplierId });
  }

  get(id: string) {
    return this.repository.get(id);
  }

  listSuppliers(query: Partial<PurchasePageQuery>) {
    return this.repository.listSuppliers(pageQuery(query));
  }

  listMaterials(query: Partial<PurchasePageQuery>) {
    return this.repository.listMaterials(pageQuery(query));
  }

  listOrigins(query: Partial<PurchaseOriginQuery>) {
    return this.repository.listOrigins({
      ...pageQuery(query),
      materialVariantId: query.materialVariantId,
    });
  }

  execute(command: PurchaseOrderCommand, context: PurchaseCommandContext) {
    return this.repository.execute(command, context);
  }
}
