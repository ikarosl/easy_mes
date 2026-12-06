import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { readAvailableMaterialVariantQuantities } from '../../../inventory/public.js';
import {
  ProductBomService,
  type BomMaterialVariantFilter,
  type BomMaterialVariantOption,
} from '../../../product/public.js';
import type {
  WorkOrderCreateContext,
  WorkOrderPage,
} from '../../application/ports/work-order.repository.js';
import {
  displayWorkOrderStatus,
  workOrderErrorCodes,
  type WorkOrderRecord,
} from '../../domain/work-order.js';
import type {
  UpdateWorkOrderBom,
  WorkOrderBom,
  WorkOrderBomLine,
  WorkOrderBomSnapshotLine,
  WorkOrderBomUpdateResult,
} from '../domain/work-order-bom.js';
import { WorkOrderBomRepository, type WorkOrderBomState } from './work-order-bom.repository.js';

@Injectable()
export class WorkOrderBomService {
  constructor(
    private readonly repository: WorkOrderBomRepository,
    private readonly productBom: ProductBomService,
  ) {}

  get(id: string, includeInventory: boolean): Promise<WorkOrderBom> {
    return this.repository.read(id, async ({ order, lines }) => {
      const result = {
        workOrderId: order.id,
        version: order.version,
        plannedQuantity: order.plannedQuantity,
      };

      if (lines.length > 0) {
        return {
          ...result,
          saved: true,
          productBomVersion: null,
          lines: await this.projectSavedLines(order.plannedQuantity, lines, includeInventory),
        };
      }

      const productBom =
        order.productId === null ? null : await this.productBom.getProductBom(order.productId);
      return {
        ...result,
        saved: false,
        productBomVersion: productBom?.version ?? null,
        lines:
          productBom?.lines.map((line) => ({
            ...referenceLine(line, order.plannedQuantity),
            materialVariantId: null,
            variantCode: null,
            selectable: line.selectable,
            availableQuantity: null,
          })) ?? [],
      };
    });
  }

  listVariantOptions(
    id: string,
    filter: Partial<BomMaterialVariantFilter> & { materialId: string },
  ): Promise<WorkOrderPage<BomMaterialVariantOption>> {
    return this.repository.read(id, async ({ order, lines }) => {
      const productId = requireEditableOrder(order);
      const basis =
        lines.length > 0 ? lines : (await this.productBom.getProductBom(productId)).lines;
      if (!basis.some(({ materialId }) => materialId === filter.materialId)) {
        throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '所选物料不在工单 BOM 中');
      }
      return this.productBom.listBomMaterialVariantOptions(filter);
    });
  }

  update(
    id: string,
    input: UpdateWorkOrderBom,
    context: WorkOrderCreateContext,
  ): Promise<WorkOrderBomUpdateResult> {
    const normalized = {
      version: input.version,
      productBomVersion: input.productBomVersion ?? null,
      lines: input.lines
        .map(({ materialId, materialVariantId }) => ({ materialId, materialVariantId }))
        .sort((left, right) => left.materialId.localeCompare(right.materialId)),
    };
    return this.repository.update(id, normalized, context, (current) =>
      this.prepareUpdate(current, normalized),
    );
  }

  private async projectSavedLines(
    plannedQuantity: number,
    lines: WorkOrderBomSnapshotLine[],
    includeInventory: boolean,
  ): Promise<WorkOrderBomLine[]> {
    const ids = lines.map(({ materialVariantId }) => materialVariantId);
    const variants = new Map(
      (await this.productBom.getBomMaterialVariants(ids)).map((variant) => [
        variant.materialVariantId,
        variant,
      ]),
    );
    const quantities = includeInventory ? await readAvailableMaterialVariantQuantities(ids) : null;
    return lines.map((line) => {
      const variant = variants.get(line.materialVariantId);
      if (!variant || variant.materialId !== line.materialId) {
        throw new Error('工单 BOM 引用的物料版本无效');
      }
      return {
        ...referenceLine({ ...variant, quantityPerUnit: line.quantityPerUnit }, plannedQuantity),
        materialVariantId: line.materialVariantId,
        variantCode: variant.variantCode,
        selectable: variant.selectable,
        availableQuantity: quantities ? (quantities.get(line.materialVariantId) ?? '0') : null,
      };
    });
  }

  private async prepareUpdate(
    { order, lines }: WorkOrderBomState,
    input: UpdateWorkOrderBom,
  ): Promise<WorkOrderBomSnapshotLine[]> {
    const productId = requireEditableOrder(order);
    const basis =
      lines.length > 0 ? lines : await this.readInitialBasis(productId, input.productBomVersion);
    if (basis.length === 0) {
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '成品 BOM 没有可选版的物料');
    }

    const choices = new Map(
      input.lines.map(({ materialId, materialVariantId }) => [materialId, materialVariantId]),
    );
    if (choices.size !== basis.length || choices.size !== input.lines.length) {
      throw invalidBomChoices();
    }
    const snapshot = basis.map(({ materialId, quantityPerUnit }) => {
      const materialVariantId = choices.get(materialId);
      if (materialVariantId === undefined) throw invalidBomChoices();
      return { materialId, materialVariantId, quantityPerUnit };
    });

    const savedChoices = new Map(
      lines.map(({ materialId, materialVariantId }) => [materialId, materialVariantId]),
    );
    const newChoices = snapshot.filter(
      ({ materialId, materialVariantId }) => savedChoices.get(materialId) !== materialVariantId,
    );
    const variants = new Map(
      (
        await this.productBom.lockBomMaterialVariants(
          newChoices.map(({ materialVariantId }) => materialVariantId),
        )
      ).map((variant) => [variant.materialVariantId, variant]),
    );
    for (const { materialId, materialVariantId } of newChoices) {
      if (variants.get(materialVariantId)?.materialId !== materialId) {
        throw new BusinessRuleError(
          'invalid-input',
          'VALIDATION_ERROR',
          '所选版本不属于对应物料或已停用，请重新选择',
        );
      }
    }
    return snapshot;
  }

  private async readInitialBasis(productId: string, productBomVersion: number | null | undefined) {
    if (productBomVersion == null) {
      throw new BusinessRuleError(
        'invalid-input',
        'VALIDATION_ERROR',
        '首次保存选版时，请提交读取到的成品 BOM 版本',
      );
    }
    const current = await this.productBom.lockProductBom(productId);
    if (current.version !== productBomVersion) {
      throw new BusinessRuleError(
        'conflict',
        workOrderErrorCodes.concurrentModification,
        '成品 BOM 已变化，请刷新后核对工单物料和单耗',
      );
    }
    return current.lines;
  }
}

function requireEditableOrder(order: WorkOrderRecord): string {
  if (displayWorkOrderStatus(order.status) !== 'released') {
    throw new BusinessRuleError(
      'conflict',
      workOrderErrorCodes.invalidState,
      '只有已下达的工单可以保存 BOM 选版',
    );
  }
  if (order.productId === null) {
    throw new BusinessRuleError(
      'invalid-input',
      workOrderErrorCodes.productRequired,
      '工单未关联成品，无法选择物料版本',
    );
  }
  return order.productId;
}

function invalidBomChoices(): BusinessRuleError {
  return new BusinessRuleError(
    'invalid-input',
    'VALIDATION_ERROR',
    '请为工单 BOM 中的每种基础物料各选择一个版本',
  );
}

function referenceLine(
  {
    materialId,
    materialCode,
    materialName,
    unit,
    quantityPerUnit,
  }: Pick<
    WorkOrderBomLine,
    'materialId' | 'materialCode' | 'materialName' | 'unit' | 'quantityPerUnit'
  >,
  plannedQuantity: number,
) {
  return {
    materialId,
    materialCode,
    materialName,
    unit,
    quantityPerUnit,
    referenceQuantity: (BigInt(quantityPerUnit) * BigInt(plannedQuantity)).toString(),
  };
}
