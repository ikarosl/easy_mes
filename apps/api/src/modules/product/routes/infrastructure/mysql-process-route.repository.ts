import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { AttachmentReferenceService, AttachmentService } from '../../../attachment/public.js';
import type { CatalogPage } from '../../application/ports/product.repository.js';
import { productVersionConflict } from '../../domain/product.js';
import {
  catalogLikePattern,
  queryCatalogPage,
  writeCatalog,
} from '../../infrastructure/mysql-product-catalog.js';
import { ProcessStepService, type ProcessStepRouteDefinition } from '../../processes/public.js';
import {
  ProcessRouteRepository,
  type CreateProcessRoute,
  type ProcessRouteFilter,
  type ReplaceProcessRouteSteps,
  type SetProcessRouteStatus,
  type TaskRouteDefinition,
  type UpdateProcessRoute,
} from '../application/process-route.repository.js';
import {
  processRouteErrorCodes,
  requireDraftRoute,
  requireRouteStatusTransition,
  type ProcessRoute,
  type ProcessRouteListItem,
  type ProcessRouteOption,
  type ProcessRouteStatus,
  type ProcessRouteStep,
  type ProcessRouteStepInput,
  type ProcessRouteSteps,
} from '../domain/process-route.js';
import {
  hasEnabledRouteStep,
  readRouteStepNames,
  readRouteSteps,
  softDeleteRouteSteps,
  writeRouteStep,
  type ProcessRouteStepSnapshot,
} from './mysql-process-route-steps.js';

interface RouteIdRow extends RowDataPacket {
  id: string;
}

interface RouteOptionRow extends RouteIdRow {
  route_code: string;
  route_name: string;
}

interface RouteRow extends RouteOptionRow {
  status: ProcessRouteStatus;
  remark: string | null;
  version: number;
  updated_at: string;
}

const routeColumns = 'id, route_code, route_name, status, remark, version, updated_at';
const versionedRoute = 'id = CAST(? AS UNSIGNED) AND is_deleted = 0 AND version = ?';
const routeVersionUpdate = 'updated_by = CAST(? AS UNSIGNED), version = version + 1';

@Injectable()
export class MysqlProcessRouteRepository extends ProcessRouteRepository {
  constructor(
    private readonly standardSteps: ProcessStepService,
    private readonly attachments: AttachmentService,
    private readonly attachmentReferences: AttachmentReferenceService,
  ) {
    super();
  }

  readEnabledForTask(id: string): Promise<TaskRouteDefinition> {
    const pool = getPool();
    return withActiveConnection(pool, async (connection) => {
      if (connection === pool) throw new Error('须在保存任务的事务中核对所选路线');
      const [[route]] = await connection.execute<RouteOptionRow[]>(
        `SELECT id, route_code, route_name FROM process_routes
         WHERE id = CAST(? AS UNSIGNED) AND is_deleted = 0 AND status = 'enabled' FOR SHARE`,
        [id],
      );
      if (!route)
        throw new BusinessRuleError('conflict', 'TASK_ROUTE_UNAVAILABLE', '请选择已启用的工艺路线');
      const steps = await readRouteSteps(connection, id, true);
      return { id: route.id, routeCode: route.route_code, routeName: route.route_name, steps };
    });
  }

  async findTaskRouteCodes(ids: readonly string[]): Promise<Map<string, string>> {
    const uniqueIds = [...new Set(ids)];
    if (!uniqueIds.length) return new Map();
    return withActiveConnection(getPool(), async (connection) => {
      const [rows] = await connection.execute<
        (RowDataPacket & { id: string; route_code: string })[]
      >(
        `SELECT id, route_code FROM process_routes
         WHERE is_deleted = 0 AND id IN (${uniqueIds.map(() => '?').join(', ')})`,
        uniqueIds,
      );
      return new Map(rows.map((row) => [String(row.id), row.route_code]));
    });
  }

  list(filter: ProcessRouteFilter): Promise<CatalogPage<ProcessRouteListItem>> {
    const conditions = ['is_deleted = 0'];
    const parameters: string[] = [];
    if (filter.keyword) {
      const keyword = catalogLikePattern(filter.keyword);
      conditions.push("(route_code LIKE ? ESCAPE '!' OR route_name LIKE ? ESCAPE '!')");
      parameters.push(keyword, keyword);
    }
    if (filter.status !== undefined) {
      conditions.push('status = ?');
      parameters.push(filter.status);
    }
    return withTransaction(async (connection) => {
      const page = await queryCatalogPage(
        {
          columns: routeColumns,
          from: 'process_routes',
          conditions,
          parameters,
          order: 'created_at DESC, id DESC',
        },
        filter,
        mapRoute,
      );
      const stepNames = await readRouteStepNames(
        connection,
        page.items.map((route) => route.id),
      );
      return {
        ...page,
        items: page.items.map((route) => withStepSummary(route, stepNames.get(route.id) ?? [])),
      };
    });
  }

  async listOptions(): Promise<ProcessRouteOption[]> {
    const [rows] = await getPool().execute<RouteOptionRow[]>(
      `SELECT id, route_code, route_name FROM process_routes
       WHERE is_deleted = 0 AND status = 'enabled' ORDER BY route_code, id`,
    );
    return rows.map((row) => ({
      id: row.id,
      routeCode: row.route_code,
      routeName: row.route_name,
      status: 'enabled',
    }));
  }

  create(input: CreateProcessRoute, actorId: string): Promise<ProcessRouteListItem> {
    return writeCatalog(async (connection) => {
      await connection.execute(
        `INSERT INTO process_routes (route_code, route_name, remark, created_by, updated_by)
         VALUES (?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
        [input.routeCode, input.routeName, input.remark, actorId, actorId],
      );
      const [[{ id }]] = await connection.execute<RouteIdRow[]>('SELECT LAST_INSERT_ID() AS id');
      const after = await readRoute(connection, id);
      const steps = input.items
        ? await this.saveSteps(connection, id, [], input.items, actorId)
        : [];
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'route.create',
        targetId: id,
        before: null,
        after: input.items ? { ...after, items: steps } : after,
      });
      return withStepSummary(
        after,
        steps.map((step) => step.stepName),
      );
    }, routeCodeTaken);
  }

  update(id: string, input: UpdateProcessRoute, actorId: string): Promise<ProcessRouteListItem> {
    return writeCatalog(async (connection) => {
      const before = await lockRoute(connection, id, input.version);
      requireDraftRoute(before.status);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE process_routes SET route_code = ?, route_name = ?, remark = ?, ${routeVersionUpdate}
         WHERE ${versionedRoute}`,
        [
          input.routeCode ?? before.routeCode,
          input.routeName ?? before.routeName,
          input.remark === undefined ? before.remark : input.remark,
          actorId,
          id,
          input.version,
        ],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readRoute(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'route.update',
        targetId: id,
        before,
        after,
      });
      const stepNames = await readRouteStepNames(connection, [id]);
      return withStepSummary(after, stepNames.get(id) ?? []);
    }, routeCodeTaken);
  }

  setStatus(
    id: string,
    { version, status }: SetProcessRouteStatus,
    actorId: string,
  ): Promise<ProcessRouteListItem> {
    return writeCatalog(async (connection) => {
      const before = await lockRoute(connection, id, version);
      requireRouteStatusTransition(before.status, status);
      if (status === 'enabled' && !(await hasEnabledRouteStep(connection, id))) {
        throw new BusinessRuleError(
          'conflict',
          processRouteErrorCodes.stepsRequired,
          '工艺路线至少包含一个启用的工序才能启用',
        );
      }

      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE process_routes SET status = ?, ${routeVersionUpdate} WHERE ${versionedRoute}`,
        [status, actorId, id, version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readRoute(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'route.status',
        targetId: id,
        before,
        after,
      });
      const stepNames = await readRouteStepNames(connection, [id]);
      return withStepSummary(after, stepNames.get(id) ?? []);
    });
  }

  delete(id: string, version: number, actorId: string): Promise<void> {
    return writeCatalog(async (connection) => {
      const before = await lockRoute(connection, id, version);
      requireDraftRoute(before.status);
      const steps = await readRouteSteps(connection, id);
      await this.setStepReferences(steps, [], actorId);
      await softDeleteRouteSteps(connection, id, actorId);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE process_routes SET is_deleted = 1, deleted_by = CAST(? AS UNSIGNED),
           deleted_at = CURRENT_TIMESTAMP(3), ${routeVersionUpdate} WHERE ${versionedRoute}`,
        [actorId, actorId, id, version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'route.delete',
        targetId: id,
        before,
        after: { isDeleted: true, version: version + 1 },
      });
    });
  }

  listSteps(id: string): Promise<ProcessRouteSteps> {
    return withTransaction(async (connection) => {
      const route = await readRoute(connection, id);
      return { version: route.version, items: await readRouteSteps(connection, id) };
    });
  }

  replaceSteps(
    id: string,
    { version, items }: ReplaceProcessRouteSteps,
    actorId: string,
  ): Promise<ProcessRouteSteps> {
    return writeCatalog(async (connection) => {
      const route = await lockRoute(connection, id, version);
      requireDraftRoute(route.status);
      const before = await readRouteSteps(connection, id);
      const after = await this.saveSteps(connection, id, before, items, actorId);

      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE process_routes SET ${routeVersionUpdate} WHERE ${versionedRoute}`,
        [actorId, id, version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const response = { version: version + 1, items: after };
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'route.steps.replace',
        targetId: id,
        before: { version, items: before },
        after: response,
      });
      return response;
    });
  }

  private async saveSteps(
    connection: PoolConnection,
    id: string,
    before: ProcessRouteStep[],
    items: ProcessRouteStepInput[],
    actorId: string,
  ): Promise<ProcessRouteStep[]> {
    const snapshots = await this.snapshotSteps(items);
    if (before.length) await softDeleteRouteSteps(connection, id, actorId, snapshots.length);
    for (const snapshot of snapshots) {
      await writeRouteStep(connection, id, snapshot, actorId);
    }
    const after = await readRouteSteps(connection, id);
    await this.setStepReferences(before, after, actorId);
    return after;
  }

  private async snapshotSteps(items: ProcessRouteStepInput[]): Promise<ProcessRouteStepSnapshot[]> {
    const standardStepIds = [...new Set(items.map((item) => item.processStepId))].sort();
    const standardSteps = new Map<string, ProcessStepRouteDefinition>();
    for (const id of standardStepIds) {
      standardSteps.set(id, await this.standardSteps.requireEnabledForRoute(id));
    }
    const resolved = items.map((item) => {
      const step = standardSteps.get(item.processStepId)!;
      return { item, step, sopFileId: item.sopFileId ?? step.defaultSopFileId };
    });
    const sopIds = resolved.flatMap(({ sopFileId }) => (sopFileId === null ? [] : [sopFileId]));
    const sops = await this.attachments.requireAvailable(sopIds, 'sop');
    const sopById = new Map(sops.map((sop) => [sop.id, sop]));
    return resolved.map(({ item, step, sopFileId }) => {
      const sop = sopFileId === null ? null : sopById.get(sopFileId);
      if (sopFileId !== null && !sop?.versionNo) {
        throw new BusinessRuleError(
          'conflict',
          processRouteErrorCodes.invalidSop,
          '路线引用的 SOP 缺少文件版本，请选择有效的 SOP',
        );
      }
      return {
        processStepId: step.id,
        stepOrder: item.stepOrder,
        stepCode: step.stepCode,
        stepName: step.stepName,
        description: step.description,
        sopFileId,
        sopFileName: sop?.fileName ?? null,
        sopObjectKey: sop?.objectKey ?? null,
        sopFileVersionNo: sop?.versionNo ?? null,
        status: item.status ?? 1,
        remark: item.remark ?? null,
      };
    });
  }

  private async setStepReferences(
    before: ProcessRouteStep[],
    after: ProcessRouteStep[],
    actorId: string,
  ): Promise<void> {
    const afterIds = new Set(after.map((step) => step.id));
    const beforeWithFile = new Set(
      before.filter((step) => step.sopFileId !== null).map((step) => step.id),
    );
    for (const id of beforeWithFile) {
      if (!afterIds.has(id)) {
        await this.attachmentReferences.setReference(
          'product_route_step',
          id,
          'sop',
          null,
          actorId,
        );
      }
    }
    for (const step of after) {
      if (step.sopFileId !== null || beforeWithFile.has(step.id)) {
        await this.attachmentReferences.setReference(
          'product_route_step',
          step.id,
          'sop',
          step.sopFileId,
          actorId,
        );
      }
    }
  }
}

function mapRoute(row: RouteRow): ProcessRoute {
  return {
    id: row.id,
    routeCode: row.route_code,
    routeName: row.route_name,
    status: row.status,
    remark: row.remark,
    version: row.version,
    updatedAt: beijingWallDateTimeToISOString(row.updated_at),
  };
}

function withStepSummary(route: ProcessRoute, stepNames: string[]): ProcessRouteListItem {
  return {
    ...route,
    processSummary: stepNames.length === 0 ? null : stepNames.join(' → '),
    stepCount: stepNames.length,
  };
}

async function readRoute(
  connection: PoolConnection,
  id: string,
  lock = false,
): Promise<ProcessRoute> {
  const [[row]] = await connection.execute<RouteRow[]>(
    `SELECT ${routeColumns} FROM process_routes
     WHERE id = CAST(? AS UNSIGNED) AND is_deleted = 0${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!row)
    throw new BusinessRuleError('not-found', processRouteErrorCodes.notFound, '工艺路线不存在');
  return mapRoute(row);
}

async function lockRoute(
  connection: PoolConnection,
  id: string,
  version: number,
): Promise<ProcessRoute> {
  const route = await readRoute(connection, id, true);
  if (route.version !== version) throw productVersionConflict();
  return route;
}

function routeCodeTaken(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    processRouteErrorCodes.codeTaken,
    '工艺路线编码已被使用，请换用其他编码',
  );
}
