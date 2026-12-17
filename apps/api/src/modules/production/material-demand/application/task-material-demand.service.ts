import { workOrderQuantityMax } from '@mes/contracts/production';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  ProductBomService,
  type BomMaterialVariantFilter,
  type BomMaterialVariantOption,
  type ProductBomLine,
} from '../../../product/public.js';
import { workOrderPageDefaults } from '../../application/work-order.service.js';
import type {
  TaskCommandContext,
  TaskPage,
  TaskPagination,
} from '../../tasks/application/production-task.repository.js';
import { WorkOrderBomRepository } from '../../work-order-bom/application/work-order-bom.repository.js';
import type { WorkOrderBomSnapshotLine } from '../../work-order-bom/domain/work-order-bom.js';
import {
  taskMaterialVersionConflict,
  type AddTaskMaterials,
  type CloseTaskMaterial,
  type ConfirmTaskMaterials,
  type RetainedWorkOrderMaterial,
  type TaskMaterialBasisLine,
  type TaskMaterialCloseResult,
  type TaskMaterialDemandLine,
  type TaskMaterialEntry,
  type TaskMaterialPreview,
  type TaskMaterialRequestResult,
} from '../domain/task-material-demand.js';
import {
  TaskMaterialDemandRepository,
  type PreparedTaskMaterialLine,
  type TaskMaterialTask,
} from './task-material-demand.repository.js';

type MaterialBasis =
  | { source: 'work_order'; version: number; lines: WorkOrderBomSnapshotLine[] }
  | { source: 'product'; version: number; lines: ProductBomLine[] };

@Injectable()
export class TaskMaterialDemandService {
  constructor(
    private readonly repository: TaskMaterialDemandRepository,
    private readonly productBom: ProductBomService,
    private readonly workOrderBom: WorkOrderBomRepository,
  ) {}

  async list(
    id: string,
    query: Partial<TaskPagination>,
  ): Promise<TaskPage<TaskMaterialDemandLine>> {
    const result = await this.repository.list(id, pageQuery(query));
    const ids = result.items.map((line) => line.materialVariantId);
    const byVariantId = indexVariants(await this.productBom.getBomMaterialVariants(ids));
    return {
      ...result,
      items: result.items.map((line) => {
        const material = byVariantId.get(line.materialVariantId);
        if (!material) throw new Error('任务需求引用的物料版本不存在');
        const { materialId, materialCode, materialName } = material;
        return { ...line, materialId, materialCode, materialName };
      }),
    };
  }

  preview(id: string): Promise<TaskMaterialPreview> {
    return this.repository.read(id, async (task, initialConfirmed) => {
      const { id: taskId, version, status, productId, workOrderId, plannedQuantity } = task;
      if (!productId)
        throw new BusinessRuleError(
          'conflict',
          'PRODUCTION_TASK_PRODUCT_REQUIRED',
          '请先在技术准备中选择成品。',
        );
      const summary = {
        taskId,
        version,
        status,
        productId,
        workOrderId,
        plannedQuantity,
        initialConfirmed,
      };
      if (initialConfirmed) return { ...summary, source: 'none', sourceVersion: null, lines: [] };

      const basis = await this.readBasis(task, false);
      if (basis.lines.length === 0)
        return { ...summary, source: 'none', sourceVersion: null, lines: [] };
      return {
        ...summary,
        source: basis.source,
        sourceVersion: basis.version,
        lines: await this.previewLines(basis, plannedQuantity),
      };
    });
  }

  async listVariantOptions(
    id: string,
    filter: Partial<BomMaterialVariantFilter>,
  ): Promise<TaskPage<BomMaterialVariantOption>> {
    await this.repository.checkTask(id);
    return this.productBom.listBomMaterialVariantOptions(filter);
  }

  listRetainedForWorkOrder(
    id: string,
    query: Partial<TaskPagination>,
  ): Promise<TaskPage<RetainedWorkOrderMaterial>> {
    return this.repository.listRetainedForWorkOrder(id, pageQuery(query));
  }

  confirmInitial(
    id: string,
    input: ConfirmTaskMaterials,
    context: TaskCommandContext,
  ): Promise<TaskMaterialRequestResult> {
    const lines = normalizeEntries(input.lines);
    const { version, source, sourceVersion } = input;
    return this.repository.create(
      id,
      { kind: 'initial', version, source, sourceVersion, lines },
      context,
      async (task, initialConfirmed) => {
        if (initialConfirmed) {
          throw new BusinessRuleError(
            'conflict',
            'TASK_INITIAL_MATERIALS_CONFIRMED',
            '任务已确认过初始需求，缺料请人工追加。',
          );
        }
        const basis = await this.readBasis(task, true);
        if (basis.source !== source || basis.version !== sourceVersion) {
          throw taskMaterialVersionConflict('用料清单已变化，请重新加载后核对物料和单耗。');
        }
        if (basis.lines.length === 0) {
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '当前成品没有可带出的用料清单。',
          );
        }

        const variants = await this.lockVariants(lines);
        return prepareInitialLines(basis.lines, task.plannedQuantity, lines, variants);
      },
    );
  }

  addManual(
    id: string,
    input: AddTaskMaterials,
    context: TaskCommandContext,
  ): Promise<TaskMaterialRequestResult> {
    const lines = normalizeEntries(input.lines);
    const reason = input.reason.trim();
    return this.repository.create(
      id,
      { kind: 'manual_addition', version: input.version, reason, lines },
      context,
      async () => {
        const variants = await this.lockVariants(lines);
        return lines.map((line) =>
          prepareLine(line, requireVariant(variants, line.materialVariantId), null),
        );
      },
    );
  }

  close(
    id: string,
    demandId: string,
    { version, reason }: CloseTaskMaterial,
    context: TaskCommandContext,
  ): Promise<TaskMaterialCloseResult> {
    return this.repository.close(id, demandId, { version, reason: reason.trim() }, context);
  }

  private async readBasis(task: TaskMaterialTask, lock: boolean): Promise<MaterialBasis> {
    if (task.workOrderId !== null) {
      const basis = await this.workOrderBom.read(task.workOrderId, async ({ order, lines }) => ({
        source: 'work_order' as const,
        version: order.version,
        lines,
      }));
      if (basis.lines.length > 0) return basis;
    }
    if (!task.productId)
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_TASK_PRODUCT_REQUIRED',
        '请先在技术准备中选择成品。',
      );
    const bom = lock
      ? await this.productBom.lockProductBom(task.productId)
      : await this.productBom.getProductBom(task.productId);
    return { source: 'product', version: bom.version, lines: bom.lines };
  }

  private async previewLines(
    basis: MaterialBasis,
    plannedQuantity: number,
  ): Promise<TaskMaterialBasisLine[]> {
    if (basis.source === 'work_order') {
      const variants = indexVariants(
        await this.productBom.getBomMaterialVariants(
          basis.lines.map((line) => line.materialVariantId),
        ),
      );
      return basis.lines.map((line) => {
        const variant = variants.get(line.materialVariantId);
        if (!variant || variant.materialId !== line.materialId)
          throw new Error('工单用料关联的物料版本无效');
        return previewLine(variant, line.quantityPerUnit, plannedQuantity, variant);
      });
    }

    const lines: TaskMaterialBasisLine[] = [];
    for (const line of basis.lines) {
      const options = line.selectable
        ? await this.productBom.listBomMaterialVariantOptions({
            materialId: line.materialId,
            pageSize: 1,
          })
        : null;
      const defaultVariant = options?.total === 1 ? options.items[0] : null;
      lines.push(previewLine(line, line.quantityPerUnit, plannedQuantity, defaultVariant));
    }
    return lines;
  }

  private async lockVariants(
    lines: TaskMaterialEntry[],
  ): Promise<Map<string, BomMaterialVariantOption>> {
    const batchSize = 500;
    const variants: BomMaterialVariantOption[] = [];
    for (let start = 0; start < lines.length; start += batchSize) {
      const ids = lines.slice(start, start + batchSize).map((line) => line.materialVariantId);
      variants.push(...(await this.productBom.lockBomMaterialVariants(ids)));
    }
    const indexed = indexVariants(variants);
    if (indexed.size !== lines.length) {
      throw new BusinessRuleError(
        'invalid-input',
        'TASK_MATERIAL_VARIANT_UNAVAILABLE',
        '有物料版本已停用或不存在，请刷新后重选。',
      );
    }
    return indexed;
  }
}

function normalizeEntries(lines: TaskMaterialEntry[]): TaskMaterialEntry[] {
  const entries = lines.map(({ materialVariantId, quantity }) => ({ materialVariantId, quantity }));
  if (new Set(entries.map((line) => line.materialVariantId)).size !== entries.length) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '每次提交同一精确物料版本只能填一行。',
    );
  }
  if (
    entries.length === 0 ||
    entries.some(
      ({ quantity }) =>
        !Number.isInteger(quantity) || quantity < 1 || quantity > workOrderQuantityMax,
    )
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '请填写物料版本和 1 至 99,999,999 的整数需求量。',
    );
  }
  return entries.sort(
    (left, right) =>
      left.materialVariantId.length - right.materialVariantId.length ||
      left.materialVariantId.localeCompare(right.materialVariantId),
  );
}

function indexVariants(
  variants: BomMaterialVariantOption[],
): Map<string, BomMaterialVariantOption> {
  return new Map(variants.map((variant) => [variant.materialVariantId, variant]));
}

function requireVariant(
  variants: Map<string, BomMaterialVariantOption>,
  id: string,
): BomMaterialVariantOption {
  const variant = variants.get(id);
  if (!variant) throw new Error('任务需求缺少已锁定的物料版本');
  return variant;
}

function prepareInitialLines(
  basis: { materialId: string; quantityPerUnit: number }[],
  plannedQuantity: number,
  entries: TaskMaterialEntry[],
  variants: Map<string, BomMaterialVariantOption>,
): PreparedTaskMaterialLine[] {
  const perUnit = new Map(basis.map((line) => [line.materialId, line.quantityPerUnit]));
  const totals = new Map<string, bigint>();
  const lines = entries.map((entry) => {
    const variant = requireVariant(variants, entry.materialVariantId);
    const quantityPerUnit = perUnit.get(variant.materialId);
    if (quantityPerUnit === undefined) {
      throw new BusinessRuleError(
        'invalid-input',
        'VALIDATION_ERROR',
        '所选版本不属于初始用料清单中的基础物料。',
      );
    }
    totals.set(variant.materialId, (totals.get(variant.materialId) ?? 0n) + BigInt(entry.quantity));
    return prepareLine(entry, variant, quantityPerUnit);
  });

  if (
    basis.some(
      ({ materialId, quantityPerUnit }) =>
        totals.get(materialId) !== requiredQuantity(plannedQuantity, quantityPerUnit),
    )
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'TASK_INITIAL_MATERIAL_QUANTITY_MISMATCH',
      '每种基础物料各版本的数量之和应等于任务计划量乘以单耗。',
    );
  }
  return lines;
}

function prepareLine(
  { materialVariantId, quantity }: TaskMaterialEntry,
  { variantCode, unit }: BomMaterialVariantOption,
  quantityPerUnit: number | null,
): PreparedTaskMaterialLine {
  return { materialVariantId, variantCode, unit, quantityPerUnit, requestedQuantity: quantity };
}

function previewLine(
  {
    materialId,
    materialCode,
    materialName,
    unit,
  }: Pick<TaskMaterialBasisLine, 'materialId' | 'materialCode' | 'materialName' | 'unit'>,
  quantityPerUnit: number,
  plannedQuantity: number,
  defaultVariant: BomMaterialVariantOption | null,
): TaskMaterialBasisLine {
  return {
    materialId,
    materialCode,
    materialName,
    unit,
    quantityPerUnit,
    requiredQuantity: requiredQuantity(plannedQuantity, quantityPerUnit).toString(),
    defaultVariantId: defaultVariant?.materialVariantId ?? null,
    defaultVariantCode: defaultVariant?.variantCode ?? null,
    defaultVariantSelectable: defaultVariant?.selectable ?? false,
  };
}

function requiredQuantity(plannedQuantity: number, quantityPerUnit: number): bigint {
  return BigInt(plannedQuantity) * BigInt(quantityPerUnit);
}

function pageQuery(query: Partial<TaskPagination>): TaskPagination {
  return {
    page: query.page ?? workOrderPageDefaults.page,
    pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
  };
}
