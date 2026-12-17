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
} from '../../../product/public.js';
import { workOrderPageDefaults } from '../../application/work-order.service.js';
import {
  OutputReadRepository,
  type ProductionOutputPage,
} from '../../output/application/output-read.repository.js';
import {
  assertTaskAction,
  requireTaskSelection,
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
  type TaskSearchFilter,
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
      keyword: query.keyword?.trim() || undefined,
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
    query: Partial<TaskSearchFilter> & { includeInactive?: boolean },
  ): Promise<WorkOrderProductOptionPage> {
    return this.products.listWorkOrderProductOptions({
      ...pagination(query),
      keyword: query.keyword?.trim() || undefined,
      purpose: query.includeInactive ? 'history' : 'selection',
    });
  }

  listRouteOptions(): ReturnType<ProcessRouteService['listOptions']> {
    return this.routes.listOptions();
  }

  listWorkOrderOptions(query: Partial<TaskSearchFilter>): Promise<TaskPage<TaskWorkOrderOption>> {
    return this.repository.listOpenWorkOrders({
      ...pagination(query),
      keyword: query.keyword?.trim() || undefined,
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
      materialDispositions,
      productId = before.productId,
      workOrderId = before.workOrderId,
      ...planInput
    } = input;
    const currentOrder = currentOpenOrder(before, orders);
    const workOrderChanged = workOrderId !== before.workOrderId;
    const productChanged = productId !== before.productId;
    const plan = createTaskPlan(planInput, before);
    const planChanges = taskPlanChanges(before, plan);
    assertTaskCanBeEdited(before, planChanges, workOrderChanged || productChanged);

    if (input.marketOwnerId) await this.requireMarketOwner(input.marketOwnerId);
    if (input.ownerId) await this.requireEnabledOwner(input.ownerId);
    if (workOrderId !== null) {
      if (!productId)
        throw new BusinessRuleError(
          'invalid-input',
          taskErrorCodes.productRequired,
          '请先选择成品',
        );
      const order =
        currentOrder?.id === workOrderId
          ? currentOrder
          : requireOpenTaskWorkOrder(orders.get(workOrderId));
      if (!workOrderChanged && productChanged) {
        throw new BusinessRuleError(
          'conflict',
          taskErrorCodes.productMismatch,
          '请先清除所属工单选择，再更正成品',
        );
      }
      assertTaskMatchesWorkOrder(plan.taskType, productId, order);
    }
    const product =
      productChanged && productId
        ? await this.requireProduct(productId)
        : taskProductSnapshot(before);
    if (plan.routeId !== null && plan.routeId !== before.routeId) {
      await this.routes.readEnabledForTask(plan.routeId);
    }

    if (
      taskNo === before.taskNo &&
      planChanges.length === 0 &&
      workOrderChanged &&
      !productChanged
    ) {
      return { type: 'assign-work-order', workOrderId };
    }
    if (
      taskNo === before.taskNo &&
      planChanges.length === 0 &&
      productChanged &&
      !workOrderChanged
    ) {
      return { type: 'correct-product', product, materialDispositions };
    }
    return { type: 'update', taskNo, plan, product, workOrderId, materialDispositions };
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
            '请先在技术准备中选择成品',
          );
        await this.requireEnabledOwner(task.ownerId);
        await this.requireProduct(task.productId);
        return this.prepareRelease(task, action.routeStepIds);
      case 'reopen':
        return { ...action, status: task.startedAt === null ? 'pending' : 'doing' };
      default:
        return action;
    }
  }

  private async prepareRelease(
    task: TaskRecord,
    selected?: readonly string[],
  ): Promise<Extract<TaskChange, { type: 'release' }>> {
    if (task.taskType === 'research') {
      if (task.routeId !== null || selected !== undefined) {
        throw new BusinessRuleError(
          'invalid-input',
          'VALIDATION_ERROR',
          '研发任务无需设置工艺路线',
        );
      }
      return { type: 'release', routeCode: null, steps: [] };
    }
    if (!task.routeId) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.routeRequired,
        '批量任务下达前请选择已启用的工艺路线',
      );
    }
    const route = await this.routes.readEnabledForTask(task.routeId);
    if (route.steps.length === 0) {
      throw new BusinessRuleError(
        'conflict',
        taskErrorCodes.routeUnavailable,
        '所选路线没有启用工序，请更换工艺路线',
      );
    }

    const routeStepIds = new Set(route.steps.map((step) => step.id));
    if (selected) requireTaskSelection(selected, routeStepIds);
    const steps: TaskStepDraft[] = route.steps.map((step) => ({
      routeStepId: step.id,
      enabled: selected?.includes(step.id) ?? true,
      processStepId: step.processStepId,
      stepOrder: step.stepOrder,
      stepCode: step.stepCode,
      stepName: step.stepName,
      remark: step.remark,
    }));
    return { type: 'release', routeCode: route.routeCode, steps };
  }

  private async requireProduct(id: string): Promise<TaskProductSnapshot> {
    const product = await this.products.lockWorkOrderProduct(id);
    if (!product) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.productUnavailable,
        '所选成品已停用或不可用于生产，请重新选择',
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
      steps:
        task.status === 'draft' && task.routeId
          ? (await this.routes.listSteps(task.routeId)).items
              .filter((step) => step.status === 1)
              .map(({ id, stepOrder, stepName, stepCode, remark }) => ({
                id,
                routeStepId: id,
                stepOrder,
                stepName,
                stepCode,
                remark,
                enabled: true,
              }))
          : steps,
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
