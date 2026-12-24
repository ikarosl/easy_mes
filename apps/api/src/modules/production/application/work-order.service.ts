import type { WorkOrderAction, WorkOrderProductSnapshot } from '@mes/contracts/production';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  IdentityService,
  type IdentityUserOption,
  type IdentityUserOptionFilter,
  type IdentityUserOptionPage,
} from '../../identity/public.js';
import { ProductService, type WorkOrderProductOptionPage } from '../../product/public.js';
import {
  OutputReadRepository,
  type ProductionOutputPage,
} from '../output/application/output-read.repository.js';
import {
  addWorkOrderTaskTotals,
  assertDraftCanBeEdited,
  assertWorkOrderAction,
  assertWorkOrderTasksCompleted,
  displayWorkOrderStatus,
  emptyWorkOrderTaskTotals,
  prepareWorkOrderPlan,
  resolveWorkOrderCloseType,
  workOrderErrorCodes,
  type CreateWorkOrderInput,
  type UpdateWorkOrderInput,
  type WorkOrderRecord,
} from '../domain/work-order.js';
import {
  WorkOrderRepository,
  type WorkOrderCreateContext,
  type WorkOrderDetail,
  type WorkOrderItem,
  type WorkOrderListFilter,
  type WorkOrderPage,
  type WorkOrderPagination,
  type WorkOrderWithTaskTotals,
  type WorkOrderWithTasks,
} from './ports/work-order.repository.js';

export const workOrderPageDefaults = { page: 1, pageSize: 10 };
export const workOrderPageSizeMax = 100;

@Injectable()
export class WorkOrderService {
  constructor(
    private readonly repository: WorkOrderRepository,
    private readonly identity: IdentityService,
    private readonly products: ProductService,
    private readonly outputs: OutputReadRepository,
  ) {}

  async list(query: Partial<WorkOrderListFilter>): Promise<WorkOrderPage<WorkOrderItem>> {
    const page = await this.repository.list({
      ...resolvePagination(query),
      workOrderNo: query.workOrderNo?.trim() || undefined,
      productKeyword: query.productKeyword?.trim() || undefined,
      status: query.status,
      productId: query.productId,
      hasRunningTasks: query.hasRunningTasks,
    });
    const users = await this.resolveUsers(page.items);
    const summaries = await this.outputs.summaries('workOrder', page.items);
    return {
      ...page,
      items: page.items.map((order) => displayOrder(order, users, summaries.get(order.id)!)),
    };
  }

  listOwnerOptions(query: Partial<IdentityUserOptionFilter>): Promise<IdentityUserOptionPage> {
    return this.identity.listUserOptions(query);
  }

  listProductOptions(
    query: Partial<WorkOrderPagination> & { keyword?: string; includeInactive?: boolean },
  ): Promise<WorkOrderProductOptionPage> {
    return this.products.listWorkOrderProductOptions({
      ...resolvePagination(query),
      keyword: query.keyword?.trim() || undefined,
      purpose: query.includeInactive ? 'history' : 'selection',
    });
  }

  async get(id: string): Promise<WorkOrderDetail> {
    return this.displayDetail(await this.repository.findWithTasks(id));
  }

  async listOutputs(
    id: string,
    query: Partial<WorkOrderPagination>,
  ): Promise<ProductionOutputPage> {
    const order = await this.repository.find(id);
    return this.outputs.list('workOrder', order, resolvePagination(query));
  }

  suggestNumber(): Promise<string> {
    return this.repository.suggestNumber();
  }

  create(input: CreateWorkOrderInput, context: WorkOrderCreateContext): Promise<WorkOrderDetail> {
    const draft = { ...prepareWorkOrderPlan(input), productId: input.productId };
    return this.repository.createOnce(
      context,
      { ...draft, workOrderNo: input.workOrderNo },
      async () => {
        if (draft.workOrderOwnerId !== null) await this.requireEnabledOwner(draft.workOrderOwnerId);
        const product = await this.requireProduct(draft.productId);
        const order = await this.repository.create(
          { ...draft, ...product },
          context.actorId,
          input.workOrderNo,
        );
        return this.displayDetail({ order, tasks: [] });
      },
    );
  }

  update(id: string, input: UpdateWorkOrderInput, actorId: string): Promise<WorkOrderDetail> {
    return this.repository.change(
      id,
      input.version,
      actorId,
      async ({ order: before }) => {
        assertDraftCanBeEdited(before.status);
        const plan = prepareWorkOrderPlan(input, before);
        if (plan.workOrderOwnerId !== null && plan.workOrderOwnerId !== before.workOrderOwnerId) {
          await this.requireEnabledOwner(plan.workOrderOwnerId);
        }
        const product = await this.requireProduct(input.productId ?? before.productId);
        const snapshot =
          input.productId === undefined && before.productCode !== null
            ? {
                ...product,
                productCode: before.productCode,
                productName: before.productName,
                unit: before.unit,
              }
            : product;
        return { type: 'update', draft: { ...plan, ...snapshot } };
      },
      (after) => this.displayDetail(after),
    );
  }

  async transition(
    id: string,
    version: number,
    action: WorkOrderAction,
    actorId: string,
  ): Promise<WorkOrderDetail> {
    if (action.type === 'cancel') {
      const reason = action.reason.trim();
      if (!reason) {
        throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写操作原因');
      }
      action = { ...action, reason };
    }
    return this.repository.change(
      id,
      version,
      actorId,
      async ({ order: before, tasks }) => {
        assertWorkOrderAction(before.status, action.type);
        if (action.type === 'release') {
          if (before.workOrderOwnerId === null) {
            throw new BusinessRuleError(
              'invalid-input',
              workOrderErrorCodes.ownerRequired,
              '下达前请为草稿工单指派负责人',
            );
          }
          prepareWorkOrderPlan(before);
          await this.requireEnabledOwner(before.workOrderOwnerId);
          return { type: 'release', product: await this.requireProduct(before.productId) };
        }
        if (action.type === 'complete') {
          assertWorkOrderTasksCompleted(tasks);
        }
        if (action.type === 'close') {
          const reason = action.reason?.trim() || null;
          const closeType = resolveWorkOrderCloseType(before.status, tasks, reason);
          return { type: 'close', closeType, reason };
        }
        return action;
      },
      (after) => this.displayDetail(after),
    );
  }

  private async requireProduct(id: string | null): Promise<WorkOrderProductSnapshot> {
    if (!id) {
      throw new BusinessRuleError(
        'invalid-input',
        workOrderErrorCodes.productRequired,
        '请先在草稿工单中选择产品',
      );
    }
    const product = await this.products.lockWorkOrderProduct(id);
    if (!product) {
      throw new BusinessRuleError(
        'invalid-input',
        workOrderErrorCodes.productUnavailable,
        '所选产品已停用或不可用于生产工单，请重新选择',
      );
    }
    return {
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      unit: product.unit,
    };
  }

  private async requireEnabledOwner(id: string): Promise<void> {
    if (!(await this.identity.lockEnabledUser(id))) {
      throw new BusinessRuleError(
        'invalid-input',
        workOrderErrorCodes.ownerUnavailable,
        '所选工单负责人不存在或已停用，请重新选择启用账号',
      );
    }
  }

  private async displayDetail({ order, tasks }: WorkOrderWithTasks): Promise<WorkOrderDetail> {
    const totals = emptyWorkOrderTaskTotals();
    for (const task of tasks) {
      addWorkOrderTaskTotals(totals, task.status, 1, task.plannedQuantity);
    }
    const users = await this.resolveUsers([order]);
    const summaries = await this.outputs.summaries('workOrder', [order]);
    return {
      ...displayOrder({ ...order, ...totals }, users, summaries.get(order.id)!),
      batches: tasks,
    };
  }

  private resolveUsers(
    orders: readonly WorkOrderRecord[],
  ): Promise<Map<string, IdentityUserOption>> {
    const ids = orders
      .flatMap(({ workOrderOwnerId, cancelledBy, closedBy }) => [
        workOrderOwnerId,
        cancelledBy,
        closedBy,
      ])
      .filter((id) => id !== null);
    return this.identity.findUserOptions(ids);
  }
}

export function resolvePagination(query: Partial<WorkOrderPagination>): WorkOrderPagination {
  return {
    page: query.page ?? workOrderPageDefaults.page,
    pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
  };
}

function displayOrder(
  order: WorkOrderWithTaskTotals,
  users: Map<string, IdentityUserOption>,
  finalOutput: WorkOrderItem['finalOutput'],
): WorkOrderItem {
  const owner = order.workOrderOwnerId === null ? undefined : users.get(order.workOrderOwnerId);
  return {
    ...order,
    status: displayWorkOrderStatus(order.status),
    ownerName: owner?.displayName ?? null,
    ownerEnabled: owner?.enabled ?? null,
    cancelledByName:
      order.cancelledBy === null ? null : (users.get(order.cancelledBy)?.displayName ?? null),
    closedByName: order.closedBy === null ? null : (users.get(order.closedBy)?.displayName ?? null),
    finalOutput,
  };
}
