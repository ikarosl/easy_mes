import { taskPermissions } from '@mes/contracts/production';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { AttachmentService } from '../../../attachment/public.js';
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
import { workOrderPageDefaults } from '../../application/work-order.service.js';
import {
  OutputReadRepository,
  type OutputReceiptFilter,
  type ProductionOutputPage,
} from '../../output/application/output-read.repository.js';
import {
  assertTaskAction,
  requireTaskSelection,
  requireTaskStepOrder,
  type TaskStepSopInput,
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
  type SavedTask,
  type TaskStateAction,
  type ConfigureSteps,
  type TaskCommandContext,
  type TaskDetail,
  type TaskItem,
  type TaskListFilter,
  type TaskListRecord,
  type TaskOption,
  type TaskOptionFilter,
  type TaskPage,
  type TaskPagination,
  type TaskSearchFilter,
  type TaskStoredDetail,
  type TaskStepDetail,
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
    private readonly attachments: AttachmentService,
  ) {}

  async list(query: Partial<TaskListFilter>): Promise<TaskPage<TaskItem>> {
    const page = await this.repository.list({
      ...query,
      ...pagination(query),
      keyword: query.keyword?.trim() || undefined,
    });
    const ownerIds = page.items.flatMap(({ ownerId, marketOwnerId }) => [ownerId, marketOwnerId]);
    const users = await this.identity.findUserOptions(ownerIds.filter((id) => id !== null));
    const summaries = await this.outputs.summaries('task', page.items);
    return {
      ...page,
      items: page.items.map((task) => {
        const { availableQuantity, inboundQuantity, pendingInboundQuantity, confirmedOutputCount } =
          summaries.get(task.id)!;
        return {
          ...task,
          ...taskOwners(task, users),
          finalOutput: {
            availableQuantity,
            inboundQuantity,
            pendingInboundQuantity,
            confirmedOutputCount,
          },
        };
      }),
    };
  }

  listOptions(
    query: Partial<TaskPagination> & { keyword?: string },
    visibility: TaskOptionFilter['visibility'],
  ): Promise<TaskPage<TaskOption>> {
    return this.repository.listOptions({
      ...pagination(query),
      keyword: query.keyword?.trim() || undefined,
      visibility,
    });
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

  async previewSteps(routeId: string): Promise<TaskStepDetail[]> {
    const route = await this.requireRoute(routeId);
    return route.steps.map(({ id, stepName, stepCode, remark }, index) => ({
      id,
      routeStepId: id,
      sopFileIds: [],
      sopFiles: [],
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

  async listOutputs(
    id: string,
    query: Partial<TaskPagination> & { receipt?: OutputReceiptFilter },
  ): Promise<ProductionOutputPage> {
    const task = await this.repository.find(id);
    return this.outputs.list('task', task, pagination(query), query.receipt);
  }

  suggestNumber(): Promise<string> {
    return this.repository.suggestNumber();
  }

  create(input: CreateTaskInput, context: TaskCommandContext): Promise<SavedTask> {
    return this.repository.executeOnce(context, 'create', { ...input }, () =>
      this.repository.create(context.actorId, input.taskNo, async () => {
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
      }),
    );
  }

  update(id: string, input: UpdateTaskInput, context: TaskActorContext): Promise<SavedTask> {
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
      );
    const materialDispositions = input.materialDispositions
      ?.map(({ demandId, disposition, version }) => ({ demandId, disposition, version }))
      .sort((a, b) => a.demandId.localeCompare(b.demandId));
    return this.repository.executeOnce(
      context,
      'update',
      {
        ...input,
        materialDispositions,
        id,
        stepSops: input.stepSops?.map(({ routeStepId, sopFileIds }) => ({
          routeStepId,
          sopFileIds,
        })),
      },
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
      stepSops,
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
      orderedRouteStepIds !== undefined ||
      stepSops !== undefined
    ) {
      if (plan.routeId === null && !routeStepIds && !orderedRouteStepIds && !stepSops) {
        steps = [];
      } else {
        if (!plan.routeId || !routeStepIds || !orderedRouteStepIds)
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '请在技术准备中一起保存路线、随卡工序和顺序',
          );
        const route = await this.requireRoute(plan.routeId);
        steps = prepareTaskSteps(route, routeStepIds, orderedRouteStepIds, stepSops);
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

  configureSteps(id: string, version: number, action: ConfigureSteps, context: TaskActorContext) {
    return this.repository.configureSteps(id, version, action, context, (task, orders) => {
      authorizeTaskAction(
        { userId: context.actorId, permissions: context.permissions },
        task,
        action,
      );
      assertTaskAction(task, action);
      currentOpenOrder(task, orders);
    });
  }

  runAction(
    id: string,
    version: number,
    input: TaskStateAction,
    context: TaskActorContext,
  ): Promise<SavedTask> {
    const action = normalizeAction(input);
    return this.repository.executeOnce(context, action.type, { id, version, ...action }, () =>
      this.repository.change(id, version, context.actorId, null, (task, orders) => {
        authorizeTaskAction(
          { userId: context.actorId, permissions: context.permissions },
          task,
          action,
        );
        return this.prepareAction(task, action, orders);
      }),
    );
  }

  private async prepareAction(
    task: TaskRecord,
    action: TaskStateAction,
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
      return { type: 'release', routeCode: null, steps: [] };
    }
    if (!task.routeId) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.routeRequired,
        '批量任务下达前请选择已启用的工艺路线',
      );
    }
    const route = await this.requireRoute(task.routeId);
    const steps = await this.repository.findSteps(task.id);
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
    return { type: 'release', routeCode: route.routeCode, steps };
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
    const ids = steps.flatMap((step) => step.sopFileIds);
    const files = ids.length ? await this.attachments.getTechnicalFileNames(ids, 'sop') : [];
    const byId = new Map(files.map((file) => [file.id, file]));
    return {
      ...displayTask(item, users, routes, summaries.get(item.id)!),
      workOrderType,
      workOrderAllocation,
      steps: steps.map((step) => ({
        ...step,
        sopFiles: step.sopFileIds.flatMap((id) => byId.get(id) ?? []),
      })),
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
  stepSops: TaskStepSopInput[] = [],
): TaskStepDraft[] {
  const byId = new Map(route.steps.map((step) => [step.id, step]));
  const available = new Set(byId.keys());
  requireTaskStepOrder(order, available);
  requireTaskSelection(required, available);
  const sops = new Map(stepSops.map(({ routeStepId, sopFileIds }) => [routeStepId, sopFileIds]));
  if (sops.size !== stepSops.length || stepSops.some((step) => !available.has(step.routeStepId))) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '请核对 SOP 所属的路线步骤，不能重复或指定其他路线的工序。',
    );
  }
  const selected = new Set(required);
  return order.map((id, index) => {
    const { processStepId, stepCode, stepName, remark } = byId.get(id)!;
    return {
      routeStepId: id,
      processStepId,
      stepCode,
      stepName,
      sopFileIds: sops.get(id),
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

function normalizeAction(action: TaskStateAction): TaskStateAction {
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

function taskOwners(task: TaskListRecord, users: ReadonlyMap<string, IdentityUserOption>) {
  const owner = task.ownerId ? users.get(task.ownerId) : undefined;
  return {
    marketOwnerName: task.marketOwnerId
      ? (users.get(task.marketOwnerId)?.displayName ?? null)
      : null,
    ownerName: owner?.displayName ?? null,
    ownerEnabled: owner?.enabled ?? null,
  };
}

function displayTask(
  task: TaskWithOrder,
  users: ReadonlyMap<string, IdentityUserOption>,
  routes: ReadonlyMap<string, string>,
  finalOutput: TaskDetail['finalOutput'],
) {
  const nameFor = (id: string | null) =>
    id === null ? null : (users.get(id)?.displayName ?? null);
  return {
    ...task,
    finalOutput,
    routeCode:
      task.status === 'draft' && task.routeId !== null
        ? (routes.get(task.routeId) ?? null)
        : task.routeCode,
    ...taskOwners(task, users),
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
