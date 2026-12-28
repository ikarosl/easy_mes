import type { WorkOrderFinalOutput } from '../../application/ports/work-order.repository.js';
import type {
  TaskAction,
  TaskStatus,
  WorkOrderStatus,
  WorkOrderType,
} from '@mes/contracts/production';
import type {
  DemandDisposition,
  TaskMaterialStatus,
  TaskDraft,
  TaskPlan,
  TaskProductSnapshot,
  TaskRecord,
  TaskStep,
  TaskStepDraft,
  TaskWorkOrder,
} from '../domain/production-task.js';

import type { TaskVisibility } from '../domain/task-access.js';

export interface TaskPagination {
  page: number;
  pageSize: number;
}

export interface TaskPage<T> extends TaskPagination {
  items: T[];
  total: number;
}

export interface TaskSearchFilter extends TaskPagination {
  keyword?: string;
  productId?: string;
}

export interface TaskOptionFilter extends TaskPagination {
  keyword?: string;
  visibility: TaskVisibility;
}

export type TaskOption = Pick<TaskRecord, 'id' | 'taskNo' | 'productName' | 'productModel'>;

export interface TaskListFilter extends TaskSearchFilter {
  workOrderId?: string;
  ownerId?: string;
  status?: TaskStatus;
  preparation?: 'unassigned' | 'assigned';
  visibility?: TaskVisibility;
  taskType?: WorkOrderType;
}

export interface TaskWorkOrderAllocation {
  plannedQuantity: number;
  assignedQuantity: number;
  unit: string;
}

export type TaskWorkOrderOption = Omit<TaskWorkOrder, 'status' | 'productId'> &
  TaskWorkOrderAllocation & {
    productId: string;
  };

export interface TaskWithOrder extends TaskRecord {
  materialStatus: TaskMaterialStatus;
  workOrderNo: string | null;
  workOrderStatus: WorkOrderStatus | null;
}

export type TaskListRecord = Pick<
  TaskWithOrder,
  | 'id'
  | 'taskNo'
  | 'taskType'
  | 'workOrderId'
  | 'workOrderNo'
  | 'workOrderStatus'
  | 'productModel'
  | 'marketOwnerId'
  | 'productId'
  | 'productCode'
  | 'productName'
  | 'unit'
  | 'ownerId'
  | 'plannedQuantity'
  | 'planEndDate'
  | 'routeId'
  | 'status'
  | 'materialStatus'
  | 'releasedAt'
>;

interface TaskOwners {
  marketOwnerName: string | null;
  ownerName: string | null;
  ownerEnabled: boolean | null;
}

export interface TaskItem extends TaskListRecord, TaskOwners {
  finalOutput: Pick<
    WorkOrderFinalOutput,
    'availableQuantity' | 'inboundQuantity' | 'pendingInboundQuantity' | 'confirmedOutputCount'
  >;
}

export interface TaskDetail extends TaskWithOrder, TaskOwners {
  finalOutput: WorkOrderFinalOutput;
  releasedByName: string | null;
  startedByName: string | null;
  completedByName: string | null;
  cancelledByName: string | null;
  workOrderType: WorkOrderType | null;
  steps: TaskStepDetail[];
  workOrderAllocation: TaskWorkOrderAllocation | null;
}

export interface TaskStepDetail extends TaskStep {
  sopFiles: { id: string; originalName: string }[];
}

export interface TaskStoredDetail extends TaskWithOrder {
  workOrderType: WorkOrderType | null;
  steps: TaskStep[];
  workOrderAllocation: TaskWorkOrderAllocation | null;
}

export interface TaskCommandContext {
  actorId: string;
  key: string;
  requestId: string;
}

export type ConfigureSteps = Extract<TaskAction, { type: 'configure-steps' }>;
export type TaskStateAction = Exclude<TaskAction, ConfigureSteps>;
export type SavedTask = Pick<TaskRecord, 'id' | 'version' | 'taskNo' | 'workOrderId'>;
export type SavedTaskSteps = Pick<TaskRecord, 'id' | 'version'>;

export type TaskChange =
  | {
      type: 'update';
      taskNo: string;
      reason?: string;
      plan: TaskPlan;
      steps?: TaskStepDraft[];
      product: TaskProductSnapshot;
      workOrderId: string | null;
      materialDispositions?: DemandDisposition[];
    }
  | { type: 'assign-work-order'; workOrderId: string | null }
  | {
      type: 'correct-product';
      product: TaskProductSnapshot;
      materialDispositions?: DemandDisposition[];
    }
  | { type: 'release'; routeCode: string | null; steps: TaskStep[] }
  | (Extract<TaskAction, { type: 'reopen' }> & { status: 'pending' | 'doing' })
  | Exclude<TaskStateAction, { type: 'release' | 'reopen' }>;

export abstract class ProductionTaskRepository {
  abstract suggestNumber(): Promise<string>;
  abstract list(filter: TaskListFilter): Promise<TaskPage<TaskListRecord>>;
  abstract listOptions(filter: TaskOptionFilter): Promise<TaskPage<TaskOption>>;
  abstract listOpenWorkOrders(filter: TaskSearchFilter): Promise<TaskPage<TaskWorkOrderOption>>;
  abstract find(id: string): Promise<TaskStoredDetail>;

  abstract findSteps(id: string): Promise<TaskStep[]>;

  abstract executeOnce(
    context: TaskCommandContext,
    action: 'create' | 'update' | TaskStateAction['type'],
    input: object,
    work: () => Promise<SavedTask>,
  ): Promise<SavedTask>;

  abstract create(
    actorId: string,
    taskNo: string,
    prepare: () => Promise<TaskDraft>,
  ): Promise<SavedTask>;

  abstract configureSteps(
    id: string,
    version: number,
    action: ConfigureSteps,
    context: TaskCommandContext,
    authorize: (task: TaskRecord, orders: ReadonlyMap<string, TaskWorkOrder>) => void,
  ): Promise<SavedTaskSteps>;

  abstract change(
    id: string,
    version: number,
    actorId: string,
    targetOrderId: string | null,
    prepare: (
      before: TaskRecord,
      orders: ReadonlyMap<string, TaskWorkOrder>,
    ) => Promise<TaskChange>,
  ): Promise<SavedTask>;
}
