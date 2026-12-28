import type { IdentityPrincipal } from '../../../identity/public.js';
import type {
  TaskCommandContext,
  TaskPage,
  TaskPagination,
} from '../../tasks/application/production-task.repository.js';
import type {
  LatestTaskCost,
  NewTaskCost,
  SaveTaskCost,
  TaskCostItem,
  TaskCostRecord,
  TaskCostVersion,
} from '../domain/task-cost.js';

export interface CostCommandContext extends TaskCommandContext {
  actor: IdentityPrincipal;
}

export abstract class TaskCostRepository {
  abstract read<T>(taskId: string, project: (latest: LatestTaskCost) => Promise<T>): Promise<T>;
  abstract save(
    taskId: string,
    input: SaveTaskCost,
    context: CostCommandContext,
    prepare: (latest: TaskCostVersion | null) => Promise<NewTaskCost>,
  ): Promise<{ id: string }>;
  abstract list(taskId: string, page: TaskPagination): Promise<TaskPage<TaskCostItem>>;
  abstract get(taskId: string, costId: string): Promise<TaskCostRecord>;
}
