import { workOrderQuantityMax } from '@mes/contracts/production';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import type { TaskMaterialIssue } from '../../../inventory/public.js';
import {
  ProductBomService,
  type BomMaterialFilter,
  type ProductBomMaterial,
} from '../../../product/public.js';
import { workOrderPageDefaults } from '../../application/work-order.service.js';
import type {
  TaskCommandContext,
  TaskPage,
  TaskPagination,
} from '../../tasks/application/production-task.repository.js';
import {
  taskMaterialVersionConflict,
  type AddTaskMaterials,
  type CloseTaskMaterial,
  type ConfirmTaskMaterials,
  type RetainedWorkOrderMaterial,
  type TaskMaterialCloseResult,
  type TaskMaterialDemandLine,
  type MaterialDemandStatus,
  type TaskMaterialEntry,
  type TaskMaterialPreview,
  type TaskMaterialRequestResult,
} from '../domain/task-material-demand.js';
import {
  TaskMaterialDemandRepository,
  type StoredTaskMaterialDemand,
  type TaskMaterialDemandGroupPage,
  type TaskMaterialTask,
} from './task-material-demand.repository.js';

@Injectable()
export class TaskMaterialDemandService {
  constructor(
    private readonly repository: TaskMaterialDemandRepository,
    private readonly productBom: ProductBomService,
  ) {}

  async list(
    id: string,
    query: Partial<TaskPagination>,
  ): Promise<TaskPage<TaskMaterialDemandLine>> {
    const page = await this.repository.list(id, pageQuery(query));
    return { ...page, items: await this.addMaterialNames(page.items) };
  }

  async summary(id: string): Promise<{
    task: TaskMaterialTask;
    demands: TaskMaterialDemandLine[];
    issues: TaskMaterialIssue[];
  }> {
    const { task, demands, issues } = await this.repository.summary(id);
    return { task, demands: await this.addMaterialNames(demands), issues };
  }

  listGroups(id: string, query: Partial<TaskPagination>): Promise<TaskMaterialDemandGroupPage> {
    return this.repository.listGroups(id, pageQuery(query));
  }

  async listGroupDemands(
    id: string,
    requestId: string,
    query: Partial<TaskPagination> & { status?: MaterialDemandStatus },
  ): Promise<TaskPage<TaskMaterialDemandLine>> {
    const page = await this.repository.listGroupDemands(
      id,
      requestId,
      pageQuery(query),
      query.status,
    );
    return { ...page, items: await this.addMaterialNames(page.items) };
  }

  private async addMaterialNames(
    lines: StoredTaskMaterialDemand[],
  ): Promise<TaskMaterialDemandLine[]> {
    const ids = lines.map((line) => line.materialId);
    const byId = new Map(
      (await this.productBom.getBomMaterials(ids)).map((item) => [item.materialId, item]),
    );
    return lines.map((line) => {
      const material = byId.get(line.materialId);
      if (!material) throw new Error('任务需求引用的物料不存在');
      return { ...line, materialName: material.materialName };
    });
  }

  preview(id: string): Promise<TaskMaterialPreview> {
    return this.repository.read(id, async (task, initialConfirmed) => {
      const { id: taskId, version, status, workOrderId, plannedQuantity } = task;
      const productId = requireProductId(task);
      const bom = await this.productBom.getProductBom(productId);
      return {
        taskId,
        version,
        status,
        productId,
        workOrderId,
        plannedQuantity,
        initialConfirmed,
        productBomVersion: bom.version,
        lines: bom.lines.map(
          ({ materialId, materialCode, materialName, unit, quantityPerUnit, selectable }) => ({
            materialId,
            materialCode,
            materialName,
            unit,
            quantityPerUnit,
            selectable,
            requiredQuantity: requiredQuantity(plannedQuantity, quantityPerUnit).toString(),
          }),
        ),
      };
    });
  }

  async listMaterialOptions(
    id: string,
    filter: Partial<BomMaterialFilter>,
  ): Promise<TaskPage<ProductBomMaterial>> {
    await this.repository.checkTask(id);
    return this.productBom.listBomMaterialOptions(filter);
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
    const { version, productBomVersion } = input;
    const lines = input.lines
      .map(({ materialId, plannedQuantity }) => ({ materialId, plannedQuantity }))
      .sort(compareMaterialIds);
    return this.repository.create(
      id,
      { kind: 'initial', version, productBomVersion, lines },
      context,
      async (task, initialConfirmed) => {
        if (initialConfirmed) {
          throw new BusinessRuleError(
            'conflict',
            'TASK_INITIAL_MATERIALS_CONFIRMED',
            '任务已确认过初始需求，缺料请人工追加。',
          );
        }
        const bom = await this.productBom.lockProductBom(requireProductId(task));
        if (bom.version !== productBomVersion) {
          throw taskMaterialVersionConflict('用料清单已变化，请重新加载后核对物料和单耗。');
        }
        if (!bom.lines.length) {
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '当前产品没有可带出的用料清单。',
          );
        }
        const plans = new Map(
          lines.map(({ materialId, plannedQuantity }) => [materialId, plannedQuantity]),
        );
        if (plans.size !== lines.length || plans.size !== bom.lines.length) {
          throw invalidMaterialPlan();
        }
        return bom.lines.map(({ materialId, materialCode, unit, quantityPerUnit, selectable }) => {
          if (!selectable) throw materialUnavailable();
          const plannedQuantity = plans.get(materialId);
          if (plannedQuantity === undefined) throw invalidMaterialPlan();
          if (
            !Number.isInteger(plannedQuantity) ||
            plannedQuantity < 1 ||
            plannedQuantity > workOrderQuantityMax
          ) {
            throw new BusinessRuleError(
              'invalid-input',
              'VALIDATION_ERROR',
              `物料 ${materialCode} 的计划数量须为 1 至 99,999,999 的整数。`,
            );
          }
          const quantity = requiredQuantity(plannedQuantity, quantityPerUnit);
          if (quantity > BigInt(workOrderQuantityMax)) {
            throw new BusinessRuleError(
              'invalid-input',
              'VALIDATION_ERROR',
              `物料 ${materialCode} 的需求量超过 99,999,999，请核对计划数量和单耗。`,
            );
          }
          return {
            materialId,
            materialCode,
            unit,
            quantityPerUnit,
            requestedQuantity: Number(quantity),
          };
        });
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
        const materials = await this.lockMaterials(lines);
        return lines.map(({ materialId, quantity }) => {
          const material = materials.get(materialId);
          if (!material) throw materialUnavailable();
          return {
            materialId,
            materialCode: material.materialCode,
            unit: material.unit,
            quantityPerUnit: null,
            requestedQuantity: quantity,
          };
        });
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

  private async lockMaterials(
    lines: TaskMaterialEntry[],
  ): Promise<Map<string, ProductBomMaterial>> {
    const ids = lines.map(({ materialId }) => materialId);
    const batchSize = 500;
    const indexed = new Map<string, ProductBomMaterial>();
    for (let start = 0; start < ids.length; start += batchSize) {
      const materials = await this.productBom.lockBomMaterials(ids.slice(start, start + batchSize));
      for (const item of materials) indexed.set(item.materialId, item);
    }
    return indexed;
  }
}

function requireProductId(task: TaskMaterialTask): string {
  if (!task.productId)
    throw new BusinessRuleError(
      'conflict',
      'PRODUCTION_TASK_PRODUCT_REQUIRED',
      '请先在技术准备中选择产品。',
    );
  return task.productId;
}

function normalizeEntries(lines: TaskMaterialEntry[]): TaskMaterialEntry[] {
  const entries = lines.map(({ materialId, quantity }) => ({ materialId, quantity }));
  if (new Set(entries.map((line) => line.materialId)).size !== entries.length) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '每次提交同一物料只能填一行。',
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
      '请填写物料和 1 至 99,999,999 的整数需求量。',
    );
  }
  return entries.sort(compareMaterialIds);
}

function compareMaterialIds(left: { materialId: string }, right: { materialId: string }): number {
  return (
    left.materialId.length - right.materialId.length ||
    left.materialId.localeCompare(right.materialId)
  );
}

function invalidMaterialPlan(): BusinessRuleError {
  return new BusinessRuleError(
    'invalid-input',
    'VALIDATION_ERROR',
    '请按当前用料清单填写计划数量，每种物料各填一行。',
  );
}

function materialUnavailable(): BusinessRuleError {
  return new BusinessRuleError(
    'invalid-input',
    'TASK_MATERIAL_UNAVAILABLE',
    '物料不存在或物料、直属分类已停用，请刷新后核对。',
  );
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
