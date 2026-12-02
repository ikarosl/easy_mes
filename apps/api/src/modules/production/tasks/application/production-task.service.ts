import type { TaskAction, TaskSopOverride } from '@mes/contracts/production';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  AttachmentReferenceService,
  AttachmentService,
  type AttachmentContent,
} from '../../../attachment/public.js';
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
  assertTaskAction,
  assertTaskCanBeEdited,
  assertTaskWorkOrderProduct,
  createTaskPlan,
  requireOpenTaskWorkOrder,
  requireTaskWorkOrder,
  taskErrorCodes,
  type CreateTaskInput,
  type TaskProductSnapshot,
  type TaskRecord,
  type TaskStepDraft,
  type TaskWorkOrder,
  type UpdateTaskInput,
} from '../domain/production-task.js';
import {
  ProductionTaskRepository,
  type TaskAssignmentCandidate,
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

@Injectable()
export class ProductionTaskService {
  constructor(
    private readonly repository: ProductionTaskRepository,
    private readonly identity: IdentityService,
    private readonly products: ProductService,
    private readonly routes: ProcessRouteService,
    private readonly attachments: AttachmentService,
    private readonly attachmentReferences: AttachmentReferenceService,
  ) {}

  async list(
    query: Partial<Omit<TaskListFilter, 'assignmentCandidateFor'>>,
  ): Promise<TaskPage<TaskItem>> {
    const page = await this.repository.list({
      ...query,
      ...pagination(query),
      keyword: query.keyword?.trim() || undefined,
    });
    const users = await this.resolveUsers(page.items);
    const routes = await this.resolveDraftRouteCodes(page.items);
    return { ...page, items: page.items.map((task) => displayTask(task, users, routes)) };
  }

  async listAssignmentCandidates(
    query: Partial<TaskPagination> & { workOrderId: string; keyword?: string },
  ): Promise<TaskPage<TaskAssignmentCandidate>> {
    const page = await this.repository.list({
      ...pagination(query),
      assignmentCandidateFor: query.workOrderId,
      keyword: query.keyword?.trim() || undefined,
    });
    return {
      ...page,
      items: page.items.map(
        ({ id, taskNo, plannedQuantity, unit, status, version, workOrderId, workOrderNo }) => ({
          id,
          taskNo,
          plannedQuantity,
          unit,
          status,
          version,
          workOrderId,
          workOrderNo,
        }),
      ),
    };
  }

  listOwnerOptions(query: Partial<IdentityUserOptionFilter>): Promise<IdentityUserOptionPage> {
    return this.identity.listUserOptions(query);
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

  async listOutputs(id: string, query: Partial<TaskPagination>): Promise<TaskPage<never>> {
    await this.repository.find(id);
    return { ...pagination(query), items: [], total: 0 };
  }

  async readStepSop(id: string, stepId: string): Promise<AttachmentContent> {
    const task = await this.repository.find(id);
    const step = task.steps.find((item) => item.id === stepId);
    const fileId = step?.overrideSopFileId ?? step?.defaultSopFileId;
    const objectKey = step?.overrideSopFileId
      ? step.overrideSopObjectKey
      : step?.defaultSopObjectKey;
    if (!fileId || !objectKey) {
      throw new BusinessRuleError(
        'not-found',
        'PRODUCTION_TASK_SOP_NOT_FOUND',
        '该任务工序没有可下载的 SOP',
      );
    }
    return this.attachments.readHistoricalSnapshot({ fileId, objectKey });
  }

  create(input: CreateTaskInput, context: TaskCommandContext): Promise<TaskDetail> {
    const workOrderId = input.workOrderId ?? null;
    const request = {
      ...input,
      workOrderId,
      routeId: input.routeId ?? null,
      planStartDate: input.planStartDate ?? null,
      planEndDate: input.planEndDate ?? null,
      remark: input.remark?.trim() || null,
    };
    return this.repository.executeOnce(context, 'create', request, async () => {
      const task = await this.repository.create(context.actorId, workOrderId, async (candidate) => {
        const order = workOrderId === null ? undefined : requireOpenTaskWorkOrder(candidate);
        const plan = createTaskPlan({ ...request, taskType: request.taskType ?? order?.orderType });
        const productId = request.productId ?? order?.productId;
        if (!productId) {
          throw new BusinessRuleError(
            'invalid-input',
            taskErrorCodes.productRequired,
            '请选择成品',
          );
        }
        if (order) assertTaskWorkOrderProduct(productId, order);
        await this.requireEnabledOwner(plan.ownerId);
        const selectedProduct = await this.requireProduct(productId);
        const product =
          order === undefined
            ? selectedProduct
            : {
                productId,
                productCode: order.productCode ?? selectedProduct.productCode,
                productName: order.productName,
                unit: order.unit,
              };
        if (plan.routeId) await this.routes.readEnabledForTask(plan.routeId);
        return { ...plan, ...product, workOrderId };
      });
      return this.displayDetail(task);
    });
  }

  update(id: string, input: UpdateTaskInput, actorId: string): Promise<TaskDetail> {
    return this.repository.change(
      id,
      input.version,
      actorId,
      null,
      async (before, orders) => {
        const order = currentOpenOrder(before, orders);
        const productId = input.productId ?? before.productId;
        const plan = createTaskPlan(input, before);
        assertTaskCanBeEdited(before, plan, productId);
        if (order) assertTaskWorkOrderProduct(productId, order);
        await this.requireEnabledOwner(plan.ownerId);
        const product =
          productId === before.productId
            ? taskProductSnapshot(before)
            : await this.requireProduct(productId);
        if (plan.routeId !== null && plan.routeId !== before.routeId) {
          await this.routes.readEnabledForTask(plan.routeId);
        }
        return { type: 'update', plan, product };
      },
      (task) => this.displayDetail(task),
    );
  }

  runAction(
    id: string,
    version: number,
    input: TaskAction,
    context: TaskCommandContext,
  ): Promise<TaskDetail> {
    const action = normalizeAction(input);
    const targetOrderId = action.type === 'assign-work-order' ? action.workOrderId : null;
    return this.repository.executeOnce(context, action.type, { id, version, ...action }, () =>
      this.repository.change(
        id,
        version,
        context.actorId,
        targetOrderId,
        (task, orders) => this.prepareAction(task, action, orders),
        async (task) => {
          if (action.type === 'release') await this.bindSops(task, context.actorId);
          return this.displayDetail(task);
        },
      ),
    );
  }

  private async prepareAction(
    task: TaskRecord,
    action: TaskAction,
    orders: ReadonlyMap<string, TaskWorkOrder>,
  ): Promise<TaskChange> {
    assertTaskAction(task, action);
    if (action.type !== 'correct-product') currentOpenOrder(task, orders);
    switch (action.type) {
      case 'assign-work-order': {
        if (task.workOrderId === action.workOrderId) {
          throw new BusinessRuleError(
            'conflict',
            taskErrorCodes.invalidState,
            '所属工单未变化，请选择其他工单或解除关联',
          );
        }
        if (action.workOrderId !== null) {
          const target = requireOpenTaskWorkOrder(orders.get(action.workOrderId));
          assertTaskWorkOrderProduct(task.productId, target);
        }
        return action;
      }
      case 'correct-product': {
        if (task.workOrderId !== null) {
          const order = requireTaskWorkOrder(orders.get(task.workOrderId));
          assertTaskWorkOrderProduct(action.productId, order);
        }
        return {
          type: action.type,
          product: await this.requireProduct(action.productId),
          reason: action.reason,
        };
      }
      case 'release':
        await this.requireEnabledOwner(task.ownerId);
        await this.requireProduct(task.productId);
        return this.prepareRelease(task, action.stepOverrides ?? []);
      case 'reopen':
        return { ...action, status: task.startedAt === null ? 'pending' : 'doing' };
      default:
        return action;
    }
  }

  private async prepareRelease(
    task: TaskRecord,
    overrides: readonly TaskSopOverride[],
  ): Promise<Extract<TaskChange, { type: 'release' }>> {
    if (task.taskType === 'research') {
      if (task.routeId !== null || overrides.length > 0) {
        throw new BusinessRuleError(
          'invalid-input',
          'VALIDATION_ERROR',
          '研发任务无需设置工艺路线及工序 SOP',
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
    const overridesByStep = new Map(
      overrides.map((override) => [override.routeStepId, override.sopFileId]),
    );
    if (
      overridesByStep.size !== overrides.length ||
      overrides.some(({ routeStepId }) => !routeStepIds.has(routeStepId))
    ) {
      throw new BusinessRuleError(
        'invalid-input',
        'VALIDATION_ERROR',
        '请为路线内启用的工序各指定一份 SOP',
      );
    }
    const fileIds = [
      ...route.steps.flatMap((step) => step.sopFileId ?? []),
      ...overridesByStep.values(),
    ];
    const files =
      fileIds.length === 0 ? [] : await this.attachments.requireAvailable(fileIds, 'sop');
    const filesById = new Map(files.map((file) => [file.id, file]));
    const steps: TaskStepDraft[] = route.steps.map((step) => {
      const defaultSop = step.sopFileId === null ? undefined : filesById.get(step.sopFileId);
      const overrideId = overridesByStep.get(step.id);
      const overrideSop = overrideId === undefined ? undefined : filesById.get(overrideId);
      return {
        routeStepId: step.id,
        stepOrder: step.stepOrder,
        stepCode: step.stepCode,
        stepName: step.stepName,
        description: step.description,
        defaultSopFileId: defaultSop?.id ?? null,
        defaultSopName: step.sopFileName ?? defaultSop?.fileName ?? null,
        defaultSopObjectKey: defaultSop?.objectKey ?? null,
        overrideSopFileId: overrideSop?.id ?? null,
        overrideSopName: overrideSop?.fileName ?? null,
        overrideSopObjectKey: overrideSop?.objectKey ?? null,
        remark: step.remark,
      };
    });
    return { type: 'release', routeCode: route.routeCode, steps };
  }

  private async bindSops(task: TaskStoredDetail, actorId: string): Promise<void> {
    for (const step of task.steps) {
      if (step.defaultSopFileId !== null) {
        await this.attachmentReferences.bindReference(
          'production_batch_step',
          step.id,
          'default_sop',
          step.defaultSopFileId,
          actorId,
        );
      }
      if (step.overrideSopFileId !== null) {
        await this.attachmentReferences.bindReference(
          'production_batch_step',
          step.id,
          'actual_sop',
          step.overrideSopFileId,
          actorId,
        );
      }
    }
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

  private async requireEnabledOwner(id: string): Promise<void> {
    if (!(await this.identity.lockEnabledUser(id))) {
      throw new BusinessRuleError(
        'invalid-input',
        taskErrorCodes.ownerUnavailable,
        '所选任务负责人不存在或已停用，请重新选择启用账号',
      );
    }
  }

  private async displayDetail(task: TaskStoredDetail): Promise<TaskDetail> {
    const { steps, workOrderAllocation, ...item } = task;
    const users = await this.resolveUsers([item]);
    const routes = await this.resolveDraftRouteCodes([item]);
    return {
      ...displayTask(item, users, routes),
      workOrderAllocation,
      steps: steps.map(
        ({ defaultSopObjectKey: _default, overrideSopObjectKey: _override, ...step }) => step,
      ),
    };
  }

  private resolveUsers(tasks: readonly TaskRecord[]): Promise<Map<string, IdentityUserOption>> {
    const ids = tasks.flatMap((task) => [
      task.ownerId,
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
  if (action.type === 'release') {
    return {
      ...action,
      stepOverrides: (action.stepOverrides ?? []).map(({ routeStepId, sopFileId }) => ({
        routeStepId,
        sopFileId,
      })),
    };
  }
  if (!('reason' in action)) return action;
  const reason = action.reason.trim();
  if (!reason) throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写操作原因');
  return { ...action, reason };
}

function displayTask(
  task: TaskWithOrder,
  users: ReadonlyMap<string, IdentityUserOption>,
  routes: ReadonlyMap<string, string>,
): TaskItem {
  const nameFor = (id: string | null) =>
    id === null ? null : (users.get(id)?.displayName ?? null);
  return {
    ...task,
    routeCode:
      task.status === 'draft' && task.routeId !== null
        ? (routes.get(task.routeId) ?? null)
        : task.routeCode,
    ownerName: nameFor(task.ownerId),
    ownerEnabled: users.get(task.ownerId)?.enabled ?? null,
    releasedByName: nameFor(task.releasedBy),
    startedByName: nameFor(task.startedBy),
    completedByName: nameFor(task.completedBy),
    cancelledByName: nameFor(task.cancelledBy),
    materialStatus: 'unconfigured',
  };
}

function pagination(query: Partial<TaskPagination>): TaskPagination {
  return {
    page: query.page ?? workOrderPageDefaults.page,
    pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
  };
}
