import type { TaskMaterialIssue } from '../../../inventory/public.js';
import type {
  TaskCommandContext,
  TaskPage,
  TaskPagination,
} from '../../tasks/application/production-task.repository.js';
import type { TaskRecord } from '../../tasks/domain/production-task.js';
import type {
  AddTaskMaterials,
  CloseTaskMaterial,
  ConfirmTaskMaterials,
  RetainedWorkOrderMaterial,
  TaskMaterialDemandGroup,
  TaskMaterialCloseResult,
  TaskMaterialDemandLine,
  MaterialDemandStatus,
  TaskMaterialRequestResult,
} from '../domain/task-material-demand.js';

export type TaskMaterialTask = Pick<
  TaskRecord,
  | 'id'
  | 'status'
  | 'productId'
  | 'workOrderId'
  | 'plannedQuantity'
  | 'version'
  | 'taskNo'
  | 'productName'
  | 'unit'
>;

export type StoredTaskMaterialDemand = Omit<TaskMaterialDemandLine, 'materialName'>;
export interface TaskMaterialDemandGroupPage extends TaskPage<TaskMaterialDemandGroup> {
  initialConfirmed: boolean;
}

export type CreateTaskMaterialRequest =
  | ({ kind: 'initial' } & ConfirmTaskMaterials)
  | ({ kind: 'manual_addition' } & AddTaskMaterials);

export interface PreparedTaskMaterialLine {
  materialId: string;
  materialCode: string;
  unit: string;
  quantityPerUnit: number | null;
  requestedQuantity: number;
}

export abstract class TaskMaterialDemandRepository {
  abstract read<T>(
    taskId: string,
    project: (task: TaskMaterialTask, initialConfirmed: boolean) => Promise<T>,
  ): Promise<T>;
  abstract checkTask(taskId: string): Promise<void>;
  abstract list(taskId: string, page: TaskPagination): Promise<TaskPage<StoredTaskMaterialDemand>>;
  abstract summary(taskId: string): Promise<{
    task: TaskMaterialTask;
    demands: StoredTaskMaterialDemand[];
    issues: TaskMaterialIssue[];
  }>;
  abstract listGroups(taskId: string, page: TaskPagination): Promise<TaskMaterialDemandGroupPage>;
  abstract listGroupDemands(
    taskId: string,
    requestId: string,
    page: TaskPagination,
    status?: MaterialDemandStatus,
  ): Promise<TaskPage<StoredTaskMaterialDemand>>;
  abstract listRetainedForWorkOrder(
    workOrderId: string,
    page: TaskPagination,
  ): Promise<TaskPage<RetainedWorkOrderMaterial>>;
  abstract create(
    taskId: string,
    input: CreateTaskMaterialRequest,
    context: TaskCommandContext,
    prepare: (
      task: TaskMaterialTask,
      initialConfirmed: boolean,
    ) => Promise<PreparedTaskMaterialLine[]>,
  ): Promise<TaskMaterialRequestResult>;
  abstract close(
    taskId: string,
    demandId: string,
    input: CloseTaskMaterial,
    context: TaskCommandContext,
  ): Promise<TaskMaterialCloseResult>;
}
