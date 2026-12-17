import { Injectable } from '@nestjs/common';
import { readAvailableMaterialQuantities } from '../../../inventory/public.js';
import { ProductBomService } from '../../../product/public.js';
import { WorkOrderRepository } from '../../application/ports/work-order.repository.js';
import type { WorkOrderBom } from '../domain/work-order-bom.js';

@Injectable()
export class WorkOrderBomService {
  constructor(
    private readonly orders: WorkOrderRepository,
    private readonly productBom: ProductBomService,
  ) {}

  async get(id: string, includeInventory: boolean): Promise<WorkOrderBom> {
    const { productId, productCode, productName, unit, plannedQuantity } =
      await this.orders.find(id);
    const lines = productId ? (await this.productBom.getProductBom(productId)).lines : [];
    const quantities =
      includeInventory && lines.length
        ? await readAvailableMaterialQuantities(lines.map((line) => line.materialId))
        : null;
    return {
      workOrderId: id,
      productId,
      productCode,
      productName,
      unit,
      plannedQuantity,
      lines: lines.map(
        ({ materialId, materialCode, materialName, unit, quantityPerUnit, selectable }) => ({
          materialId,
          materialCode,
          materialName,
          unit,
          quantityPerUnit,
          selectable,
          referenceQuantity: (BigInt(quantityPerUnit) * BigInt(plannedQuantity)).toString(),
          availableQuantity: quantities ? (quantities.get(materialId) ?? '0') : null,
        }),
      ),
    };
  }
}
