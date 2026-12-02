import { Injectable } from '@nestjs/common';
import { catalogPageFilter, normalizeOptionalRemark } from '../../application/catalog-input.js';
import type { CatalogPage } from '../../application/ports/product.repository.js';
import {
  orderRouteSteps,
  type ProcessRouteFields,
  type ProcessRouteListItem,
  type ProcessRouteOption,
  type ProcessRouteSteps,
} from '../domain/process-route.js';
import {
  ProcessRouteRepository,
  type ProcessRouteFilter,
  type ReplaceProcessRouteSteps,
  type SetProcessRouteStatus,
  type TaskRouteDefinition,
  type UpdateProcessRoute,
} from './process-route.repository.js';

@Injectable()
export class ProcessRouteService {
  constructor(private readonly routes: ProcessRouteRepository) {}

  list(query: Partial<ProcessRouteFilter>): Promise<CatalogPage<ProcessRouteListItem>> {
    return this.routes.list({
      ...catalogPageFilter(query),
      keyword: query.keyword?.trim() || undefined,
      status: query.status,
    });
  }

  listOptions(): Promise<ProcessRouteOption[]> {
    return this.routes.listOptions();
  }

  readEnabledForTask(id: string): Promise<TaskRouteDefinition> {
    return this.routes.readEnabledForTask(id);
  }

  findTaskRouteCodes(ids: readonly string[]): Promise<Map<string, string>> {
    return this.routes.findTaskRouteCodes(ids);
  }

  create(
    input: Omit<ProcessRouteFields, 'remark'> & { remark?: string | null },
    actorId: string,
  ): Promise<ProcessRouteListItem> {
    return this.routes.create(
      {
        routeCode: input.routeCode.trim(),
        routeName: input.routeName.trim(),
        remark: normalizeOptionalRemark(input.remark) ?? null,
      },
      actorId,
    );
  }

  update(id: string, input: UpdateProcessRoute, actorId: string): Promise<ProcessRouteListItem> {
    return this.routes.update(
      id,
      {
        version: input.version,
        routeCode: input.routeCode?.trim(),
        routeName: input.routeName?.trim(),
        remark: normalizeOptionalRemark(input.remark),
      },
      actorId,
    );
  }

  setStatus(
    id: string,
    input: SetProcessRouteStatus,
    actorId: string,
  ): Promise<ProcessRouteListItem> {
    return this.routes.setStatus(id, input, actorId);
  }

  delete(id: string, version: number, actorId: string): Promise<void> {
    return this.routes.delete(id, version, actorId);
  }

  listSteps(id: string): Promise<ProcessRouteSteps> {
    return this.routes.listSteps(id);
  }

  replaceSteps(
    id: string,
    input: ReplaceProcessRouteSteps,
    actorId: string,
  ): Promise<ProcessRouteSteps> {
    const items = orderRouteSteps(input.items).map((item) => ({
      ...item,
      remark: normalizeOptionalRemark(item.remark) ?? null,
    }));
    return this.routes.replaceSteps(id, { version: input.version, items }, actorId);
  }
}
