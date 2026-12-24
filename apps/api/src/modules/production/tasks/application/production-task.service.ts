import { taskPermissions, type TaskAction } from '@mes/contracts/production';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  IdentityService,
  type IdentityUserOption,
  type IdentityUserOptionFilter,
  type IdentityUserOptionPage,
} from '../../../identity/public.js';
import {
  ProcessRouteService,
  ProductService,
  type WorkOrderProductOptionPage,
  type TaskRouteDefinition,
} from '../../../product/public.js';
import type { WorkOrderSelectionFilter } from '../../application/ports/work-order.repository.js';
import { workOrderPageDefaults } from '../../application/work-order.service.js';
import {
  OutputReadRepository,
  type ProductionOutputPage,
} from '../../output/application/output-read.repository.js';
import {
  assertTaskAction,
  requireTaskSelection,
  requireTaskStepOrder,
  type TaskStep,
  assertTaskCanBeEdited,
  assertTaskMatchesWorkOrder,
  createTaskPlan,
  requireOpenTaskWorkOrder,
  taskErrorCodes,
  taskPlanChanges,
  type CreateTaskInput,
  type TaskProductSnapshot,
  type TaskRecord,
  type TaskStepDraft,
  type TaskWorkOrder,
  type UpdateTaskInput,
} from '../domain/production-task.js';
import {
  ProductionTaskRepository,
  type TaskChange,
  type TaskCommandContext,
  type TaskDetail,
  type TaskItem,
  type TaskListFilter,
  type TaskPage,
  type TaskPagination,
  type TaskStoredDetail,
  type TaskWithOrder,
  type TaskWorkOrderOption,
} from './production-task.repository.js';

import { authorizeTaskEdit, authorizeTaskAction } from '../domain/task-access.js';

const technicalPermissions = [taskPermissions.view, taskPermissions.prepare];
type TaskActorContext = TaskCommandContext & { permissions: readonly string[] };

@Injectable()
export class ProductionTaskService {
  constructor(
    private readonly repository: ProductionTaskRepository,
    private readonly identity: IdentityService,
    private readonly products: ProductService,
    private readonly routes: ProcessRouteService,
    private readonly outputs: OutputReadRepository,
  ) {}

  async list(query: Partial<TaskListFilter>): Promise<TaskPage<TaskItem>> {
    const page = await this.repository.list({
      ...query,
      ...pagination(query),
      taskNo: query.taskNo?.trim() || undefined,
      workOrderNo: query.workOrderNo?.trim() || undefined,
      productModel: query.productModel?.trim() || undefined,
      productKeyword: query.productKeyword?.trim() || undefined,
    });
    const users = await this.resolveUsers(page.items);
    const routes = await this.resolveDraftRouteCodes(page.items);
    const summaries = await this.outputs.summaries('task', page.items);
    return {
      ...page,
      items: page.items.map((task) => displayTask(task, users, routes, summaries.get(task.id)!)),
    };
  }

  listOwnerOptions(query: Partial<IdentityUserOptionFilter>): Promise<IdentityUserOptionPage> {
    return this.identity.listUserOptions(query);
  }

  listTechnicalOwners(query: Partial<IdentityUserOptionFilter>): Promise<IdentityUserOptionPage> {
    return this.identity.listUserOptions({ ...query, requiredPermissions: technicalPermissions });
  }

  listProductOptions(
    query: Partial<TaskPagination> & { keyword?: string; includeInactive?: boolean },
  ): Promise<WorkOrderProductOptionPage> {
    return this.products.listWorkOrderProductOptions({
      ...pagination(query),
      keyword: query.keyword?.trim() || undefined,
      purpose: query.includeInactive ? 'history' : 'selection',
    });
  }

  async previewSteps(routeId: string): Promise<TaskStep[]> {
    const route = await this.requireRoute(routeId);
    return route.steps.map(({ id, stepName, stepCode, remark }, index) => ({
      id,
      routeStepId: id,
      stepOrder: index + 1,
      enabled: true,
      stepName,
      stepCode,
      remark,
    }));
  }

  listRouteOptions(): ReturnType<ProcessRouteService['listOptions']> {
    return this.routes.listOptions();
  }

  listWorkOrderOptions(
    query: Partial<WorkOrderSelectionFilter>,
  ): Promise<TaskPage<TaskWorkOrderOption>> {
    return this.repository.listOpenWorkOrders({
      ...pagination(query),
      workOrderNo: query.workOrderNo?.trim() || undefined,
      productKeyword: query.productKeyword?.trim() || undefined,
      productId: query.productId,
    });
  }

  async get(id: string): Promise<TaskDetail> {
    return this.displayDetail(await this.repository.find(id));
  }

  async listOutputs(id: string, query: Partial<TaskPagination>): Promise<ProductionOutputPage> {
    const task = await this.repository.find(id);
    return this.outputs.list('task', task, pagination(query));
  }

  suggestNumber(): Promise<string> {
    return this.repository.suggestNumber();
  }

  create(input: CreateTaskInput, context: TaskCommandContext): Promise<TaskDetail> {
    return this.repository.executeOnce(context, 'create', { ...input }, async () => {
      const task = await this.repository.create(context.actorId, input.taskNo, async () => {
        const plan = createTaskPlan(input);
        await this.requireMarketOwner(input.marketOwnerId);
        return {
          ...plan,
          workOrderId: null,
          productId: null,
          productCode: null,
          productName: null,
          unit: null,
        };
      });
      return this.displayDetail(task);
    });
  }

  update(id: string, input: UpdateTaskInput, context: TaskActorContext): Promise<TaskDetail> {
    const update = () =>
      this.repository.change(
        id,
        input.version,
        context.actorId,
        input.workOrderId ?? null,
        (before, orders) => {
          authorizeTaskEdit(
            { userId: context.actorId, permissions: context.permissions },
            before,
            input,
          );
          return this.prepareUpdate(before, orders, input);
        },
        (task) => this.displayDetail(task),
      );
    const materialDispositions = input.materialDispositions
      ?.map(({ demandId, disposition, version }) => ({ demandId, disposition, version }))
      .sort((a, b) => a.demandId.localeCompare(b.demandId));
    return this.repository.executeOnce(
      context,
      'update',
      { ...input, materialDispositions, id },
      update,
    );
  }

  private async prepareUpdate(
    before: TaskRecord,
    orders: ReadonlyMap<string, TaskWorkOrder>,
    input: UpdateTaskInput,
  ): Promise<TaskChange> {
    const {
      version: _version,
      taskNo = before.taskNo,
      reason,
      materialDispositions,
      routeStepIds,
      orderedRouteStepIds,
      productId = before.productId,
      workOrderId = before.workOrderId,
      ...planInput
    } = input;
    const currentOrder = currentOpenOrder(before, orders);
    const workOrderChanged = workOrderId !== before.workOrderId;
    const productChanged = productId !== before.productId;
    const plan = createTaskPlan(planInput, before);
    const planChanges = taskPlanChanges(before, plan);
    assertTaskCanBeEdited(before, planChanges, workOrderChanged || productChanged, reason);

    if (input.marketOwnerId) await this.requireMarketOwner(input.marketOwnerId);
    if (input.ownerId) await this.requireEnabledOwner(input.ownerId);
    if (workOrderId !== null) {
      if (!productId)
        throw new BusinessRuleError(
          'invalid-input',
          taskErrorCodes.productRequired,
          '请先选择产品',
        );
      const order =
        currentOrder?.id === workOrderId
          ? currentOrder
          : requireOpenTaskWorkOrder(orders.get(workOrderId));
      if (!workOrderChanged && productChanged) {
        throw new BusinessRuleError(
          'conflict',
          taskErrorCodes.productMismatch,
          '任务已关联工单，不能单独更正产品。请核对所属工单和领料记录。',
        );
      }
      assertTaskMatchesWorkOrder(plan.taskType, productId, order);
    }
    const product =
      productChanged && productId
        ? await this.requireProduct(productId)
        : taskProductSnapshot(before);
    let steps: TaskStepDraft[] | undefined;
    if (
      plan.routeId !== before.routeId ||
      routeStepIds !== undefined ||
      orderedRouteStepIds !== undefined
    ) {
      if (plan.routeId === null && !routeStepIds && !orderedRouteStepIds) {
        steps = [];
      } else {
        if (!plan.routeId || !routeStepIds || !orderedRouteStepIds)
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '请在技术准备中一起保存路线、随卡工序和顺序',
          );
        const route = await this.requireRoute(plan.routeId);
        steps = prepareTaskSteps(route, routeStepIds, orderedRouteStepIds);
      }
    }

    if (
      steps === undefined &&
      taskNo === before.taskNo &&
      planChanges.length === 0 &&
      workOrderChanged &&
      !productChanged
    ) {
      return { type: 'assign-work-order', workOrderId };
    }
    if (
      steps === undefined &&
      taskNo === before.taskNo &&
      planChanges.length === 0 &&
      productChanged &&
      !workOrderChanged
    ) {
      return { type: 'correct-product', product, materialDispositions };
    }
    return {
      type: 'update',
      taskNo,
      plan,
      product,
      workOrderId,
      materialDispositions,
      steps,
      reason,
    };
  }

  runAction(
    id: string,
    version: number,
    input: TaskAction,
    context: TaskActorContext,
  ): Promise<TaskDetail> {
    const action = normalizeAction(input);
    return this.repository.executeOnce(context, action.type, { id, version, ...action }, () =>
      this.repository.change(
        id,
        version,
        context.actorId,
        null,
        (task, orders) => {
          authorizeTaskAction(
            { userId: context.actorId, permissions: context.permissions },
            task,
            action,
          );
          return this.prepareAction(task, action, orders);
        },
        (task) => this.displayDetail(task),
      ),
    );
  }

  private async prepareAction(
    task: TaskRecord,
    action: TaskAction,
    orders: ReadonlyMap<string, TaskWorkOrder>,
  ): Promise<TaskChange> {
    assertTaskAction(task, action);
    currentOpenOrder(task, orders);
    switch (action.type) {
      case 'release':
        if (!task.ownerId)
          throw new BusinessRuleError(
            'invalid-input',
            taskErrorCodes.ownerUnavailable,
            '请先分派技术负责人',
          );
        if (!task.productId)
          throw new BusinessRuleError(
            'invalid-input',
            taskErrorCodes.productRequired,
            '请先在技术准备中选择产品',
          );
        await this.requireEnabledOwner(task.ownerId);
        await this.requireProduct(task.productId);
        return this.prepareRelease(task);
      case 'reopen':
        return { ...action, status: task.startedAt === null ? 'pending' : 'doing' };
      default:
        return action;
    }
  }

  private async prepareRelease(
    task: TaskRecord,
  ): Promise<Extract<TaskChange, { type: 'release' }>> {
    if (task.taskType === 'research') {
      if (task.routeId !== null) {
        throw new BusinessRuleError(
          'invalid-input',
          'VALIDATION_ERROR',
          '研发任务无需设置工艺路线',
        );
      }
      return { type: 'release', routeCode: null };
    }
    if (!task.routeId) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.routeRequired,
        '批量任务下达前请选择已启用的工艺路线',
      );
    }
    const route = await this.requireRoute(task.routeId);
    const { steps } = await this.repository.find(task.id);
    const available = new Set(route.steps.map((step) => step.id));
    if (
      !steps.some((step) => step.enabled) ||
      steps.length !== available.size ||
      steps.some((step) => !available.has(step.routeStepId))
    ) {
      throw new BusinessRuleError(
        'conflict',
        taskErrorCodes.routeUnavailable,
        '请回到技术准备，核对并保存随卡工序和顺序后再下达',
      );
    }
    return { type: 'release', routeCode: route.routeCode };
  }

  private async requireRoute(id: string) {
    const route = await this.routes.readEnabledForTask(id);
    if (route.steps.length === 0) {
      throw new BusinessRuleError(
        'conflict',
        taskErrorCodes.routeUnavailable,
        '所选路线没有启用工序，请更换工艺路线',
      );
    }

    return route;
  }

  private async requireProduct(id: string): Promise<TaskProductSnapshot> {
    const product = await this.products.lockWorkOrderProduct(id);
    if (!product) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.productUnavailable,
        '所选产品已停用或不可用于生产，请重新选择',
      );
    }
    return {
      productId: id,
      productCode: product.code,
      productName: product.name,
      unit: product.unit,
    };
  }

  private async requireMarketOwner(id: string): Promise<void> {
    if (!(await this.identity.lockEnabledUser(id)))
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.ownerUnavailable,
        '请选择启用的市场负责人',
      );
  }

  private async requireEnabledOwner(id: string): Promise<void> {
    if (!(await this.identity.lockEnabledUser(id, technicalPermissions))) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.ownerUnavailable,
        '请选择账号已启用且有查看任务和技术准备权限的技术负责人',
      );
    }
  }

  private async displayDetail(task: TaskStoredDetail): Promise<TaskDetail> {
    const { steps, workOrderAllocation, workOrderType, ...item } = task;
    const users = await this.resolveUsers([item]);
    const routes = await this.resolveDraftRouteCodes([item]);
    const summaries = await this.outputs.summaries('task', [item]);
    return {
      ...displayTask(item, users, routes, summaries.get(item.id)!),
      workOrderType,
      workOrderAllocation,
      steps,
    };
  }

  private resolveUsers(tasks: readonly TaskRecord[]): Promise<Map<string, IdentityUserOption>> {
    const ids = tasks.flatMap((task) => [
      task.ownerId,
      task.marketOwnerId,
      task.releasedBy,
      task.startedBy,
      task.completedBy,
      task.cancelledBy,
    ]);
    return this.identity.findUserOptions(ids.filter((id) => id !== null));
  }

  private resolveDraftRouteCodes(tasks: readonly TaskRecord[]): Promise<Map<string, string>> {
    return this.routes.findTaskRouteCodes(
      tasks.flatMap((task) =>
        task.status === 'draft' && task.routeId !== null ? [task.routeId] : [],
      ),
    );
  }
}

function prepareTaskSteps(
  route: TaskRouteDefinition,
  required: string[],
  order: string[],
): TaskStepDraft[] {
  const byId = new Map(route.steps.map((step) => [step.id, step]));
  const available = new Set(byId.keys());
  requireTaskStepOrder(order, available);
  requireTaskSelection(required, available);
  const selected = new Set(required);
  return order.map((id, index) => {
    const { processStepId, stepCode, stepName, remark } = byId.get(id)!;
    return {
      routeStepId: id,
      processStepId,
      stepCode,
      stepName,
      remark,
      enabled: selected.has(id),
      stepOrder: index + 1,
    };
  });
}

function currentOpenOrder(
  task: TaskRecord,
  orders: ReadonlyMap<string, TaskWorkOrder>,
): TaskWorkOrder | undefined {
  return task.workOrderId === null
    ? undefined
    : requireOpenTaskWorkOrder(orders.get(task.workOrderId));
}

function taskProductSnapshot({
  productId,
  productCode,
  productName,
  unit,
}: TaskRecord): TaskProductSnapshot {
  return { productId, productCode, productName, unit };
}

function normalizeAction(action: TaskAction): TaskAction {
  if (!('reason' in action)) return action;
  const reason = action.reason.trim();
  if (!reason) throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写操作原因');
  if (action.type === 'cancel' || action.type === 'finish') {
    const reviewedDemands = (action.reviewedDemands ?? [])
      .map(({ demandId, version }) => ({ demandId, version }))
      .sort((a, b) => a.demandId.localeCompare(b.demandId));
    return { ...action, reason, reviewedDemands };
  }
  return { ...action, reason };
}

function displayTask(
  task: TaskWithOrder,
  users: ReadonlyMap<string, IdentityUserOption>,
  routes: ReadonlyMap<string, string>,
  finalOutput: TaskItem['finalOutput'],
): TaskItem {
  const nameFor = (id: string | null) =>
    id === null ? null : (users.get(id)?.displayName ?? null);
  return {
    ...task,
    finalOutput,
    routeCode:
      task.status === 'draft' && task.routeId !== null
        ? (routes.get(task.routeId) ?? null)
        : task.routeCode,
    marketOwnerName: nameFor(task.marketOwnerId),
    ownerName: nameFor(task.ownerId),
    ownerEnabled: task.ownerId ? (users.get(task.ownerId)?.enabled ?? null) : null,
    releasedByName: nameFor(task.releasedBy),
    startedByName: nameFor(task.startedBy),
    completedByName: nameFor(task.completedBy),
    cancelledByName: nameFor(task.cancelledBy),
  };
}

function pagination(query: Partial<TaskPagination>): TaskPagination {
  return {
    page: query.page ?? workOrderPageDefaults.page,
    pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
  };
}
