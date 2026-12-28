import { permissionMatches } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { processRoutePermissions } from '../public-permissions.js';
import { catalogPageFilter, normalizeOptionalRemark } from '../../application/catalog-input.js';
import type { CatalogPage, ProductEditor } from '../../application/ports/product.repository.js';
import {
  orderRouteSteps,
  type ProcessRouteStepInput,
  type ProcessRouteListItem,
  type ProcessRouteOption,
  type ProcessRouteSteps,
} from '../domain/process-route.js';
import {
  ProcessRouteRepository,
  type CreateProcessRoute,
  type ProcessRouteFilter,
  type SavedProcessRoute,
  type SavedProcessRouteSteps,
  type ProcessRouteStatusResult,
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
    input: Omit<CreateProcessRoute, 'remark'> & { remark?: string | null },
    actor: ProductEditor,
  ): Promise<SavedProcessRoute> {
    if (input.items && !permissionMatches(actor.permissions, processRoutePermissions.manageSteps)) {
      throw new BusinessRuleError('forbidden', 'FORBIDDEN', '新增路线时带入工序需要配置工序权限');
    }
    return this.routes.create(
      {
        routeCode: input.routeCode.trim(),
        routeName: input.routeName.trim(),
        remark: normalizeOptionalRemark(input.remark) ?? null,
        items: input.items && normalizeSteps(input.items),
      },
      actor.userId,
    );
  }

  update(id: string, input: UpdateProcessRoute, actorId: string): Promise<SavedProcessRoute> {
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
  ): Promise<ProcessRouteStatusResult> {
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
  ): Promise<SavedProcessRouteSteps> {
    return this.routes.replaceSteps(
      id,
      { version: input.version, items: normalizeSteps(input.items) },
      actorId,
    );
  }
}

function normalizeSteps(items: ProcessRouteStepInput[]): ProcessRouteStepInput[] {
  return orderRouteSteps(items).map((item) => ({
    ...item,
    remark: normalizeOptionalRemark(item.remark) ?? null,
  }));
}
