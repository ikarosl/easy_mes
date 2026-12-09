import type { CatalogPage, CatalogPageFilter } from '../../application/ports/product.repository.js';
import type {
  ProcessRouteFields,
  ProcessRouteListItem,
  ProcessRouteOption,
  ProcessRouteStatus,
  ProcessRouteStatusTarget,
  ProcessRouteStep,
  ProcessRouteStepInput,
  ProcessRouteSteps,
} from '../domain/process-route.js';

export interface ProcessRouteFilter extends CatalogPageFilter {
  keyword?: string;
  status?: ProcessRouteStatus;
}

export type CreateProcessRoute = ProcessRouteFields & { items?: ProcessRouteStepInput[] };

export type UpdateProcessRoute = Partial<ProcessRouteFields> & { version: number };

export type TaskRouteDefinition = Pick<ProcessRouteOption, 'id' | 'routeCode' | 'routeName'> & {
  steps: ProcessRouteStep[];
};

export interface SetProcessRouteStatus {
  version: number;
  status: ProcessRouteStatusTarget;
}

export interface ReplaceProcessRouteSteps {
  version: number;
  items: ProcessRouteStepInput[];
}

export abstract class ProcessRouteRepository {
  abstract list(filter: ProcessRouteFilter): Promise<CatalogPage<ProcessRouteListItem>>;
  abstract listOptions(): Promise<ProcessRouteOption[]>;
  abstract readEnabledForTask(id: string): Promise<TaskRouteDefinition>;
  abstract findTaskRouteCodes(ids: readonly string[]): Promise<Map<string, string>>;
  abstract create(input: CreateProcessRoute, actorId: string): Promise<ProcessRouteListItem>;
  abstract update(
    id: string,
    input: UpdateProcessRoute,
    actorId: string,
  ): Promise<ProcessRouteListItem>;
  abstract setStatus(
    id: string,
    input: SetProcessRouteStatus,
    actorId: string,
  ): Promise<ProcessRouteListItem>;
  abstract delete(id: string, version: number, actorId: string): Promise<void>;
  abstract listSteps(id: string): Promise<ProcessRouteSteps>;
  abstract replaceSteps(
    id: string,
    input: ReplaceProcessRouteSteps,
    actorId: string,
  ): Promise<ProcessRouteSteps>;
}
