import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  IdentityService,
  type IdentityUserOption,
  type IdentityUserOptionFilter,
  type IdentityUserOptionPage,
} from '../../identity/public.js';
import {
  assertDraftCanBeEdited,
  assertWorkOrderAction,
  prepareWorkOrderDraft,
  workOrderErrorCodes,
  type CreateWorkOrderInput,
  type UpdateWorkOrderInput,
  type WorkOrderAction,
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
} from './ports/work-order.repository.js';

export const workOrderPageDefaults = { page: 1, pageSize: 10 };
export const workOrderPageSizeMax = 100;

@Injectable()
export class WorkOrderService {
  constructor(
    private readonly repository: WorkOrderRepository,
    private readonly identity: IdentityService,
  ) {}

  async list(query: Partial<WorkOrderListFilter>): Promise<WorkOrderPage<WorkOrderItem>> {
    const page = await this.repository.list({
      ...resolvePagination(query),
      keyword: query.keyword?.trim() || undefined,
      status: query.status,
      productId: query.productId,
    });
    const users = await this.resolveUsers(page.items);
    return { ...page, items: page.items.map((order) => displayOrder(order, users)) };
  }

  listOwnerOptions(query: Partial<IdentityUserOptionFilter>): Promise<IdentityUserOptionPage> {
    return this.identity.listUserOptions(query);
  }

  async get(id: string): Promise<WorkOrderDetail> {
    return this.displayDetail(await this.repository.find(id));
  }

  async listOutputs(
    id: string,
    query: Partial<WorkOrderPagination>,
  ): Promise<WorkOrderPage<never>> {
    await this.repository.find(id);
    return { ...resolvePagination(query), items: [], total: 0 };
  }

  create(input: CreateWorkOrderInput, context: WorkOrderCreateContext): Promise<WorkOrderDetail> {
    const draft = prepareWorkOrderDraft(input);
    return this.repository.createOnce(context, draft, async () => {
      if (draft.workOrderOwnerId !== null) await this.requireEnabledOwner(draft.workOrderOwnerId);
      return this.displayDetail(await this.repository.create(draft, context.actorId));
    });
  }

  update(id: string, input: UpdateWorkOrderInput, actorId: string): Promise<WorkOrderDetail> {
    return this.repository.change(
      id,
      input.version,
      actorId,
      async (before) => {
        assertDraftCanBeEdited(before.status);
        const draft = prepareWorkOrderDraft(input, before);
        if (draft.workOrderOwnerId !== null && draft.workOrderOwnerId !== before.workOrderOwnerId) {
          await this.requireEnabledOwner(draft.workOrderOwnerId);
        }
        return { type: 'update', draft };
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
    if ('reason' in action) {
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
      async (before) => {
        assertWorkOrderAction(before.status, action.type);
        if (action.type === 'release') {
          if (before.workOrderOwnerId === null) {
            throw new BusinessRuleError(
              'invalid-input',
              workOrderErrorCodes.ownerRequired,
              '下达前请为草稿工单指派负责人',
            );
          }
          prepareWorkOrderDraft(before);
          await this.requireEnabledOwner(before.workOrderOwnerId);
        }
        return action;
      },
      (after) => this.displayDetail(after),
    );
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

  private async displayDetail(order: WorkOrderRecord): Promise<WorkOrderDetail> {
    const users = await this.resolveUsers([order]);
    return { ...displayOrder(order, users), batches: [] };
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

function resolvePagination(query: Partial<WorkOrderPagination>): WorkOrderPagination {
  return {
    page: query.page ?? workOrderPageDefaults.page,
    pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
  };
}

function displayOrder(
  order: WorkOrderRecord,
  users: Map<string, IdentityUserOption>,
): WorkOrderItem {
  const owner = order.workOrderOwnerId === null ? undefined : users.get(order.workOrderOwnerId);
  return {
    ...order,
    ownerName: owner?.displayName ?? null,
    ownerEnabled: owner?.enabled ?? null,
    cancelledByName:
      order.cancelledBy === null ? null : (users.get(order.cancelledBy)?.displayName ?? null),
    closedByName: order.closedBy === null ? null : (users.get(order.closedBy)?.displayName ?? null),
    assignedQuantity: 0,
    finalOutput: {
      availableQuantity: 0,
      inboundQuantity: 0,
      pendingInboundQuantity: 0,
      plannedShortfallQuantity: order.plannedQuantity,
      finalizedBatchCount: 0,
      confirmedOutputCount: 0,
    },
  };
}
