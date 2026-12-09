import { getPool, withActiveConnection } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { AttachmentReferenceService, AttachmentService } from '../../../attachment/public.js';
import type { CatalogPage, ProductEditor } from '../../application/ports/product.repository.js';
import {
  productVersionConflict,
  type ProductStatus,
  type ProductStatusChange,
} from '../../domain/product.js';
import {
  catalogLikePattern,
  queryCatalogPage,
  writeCatalog,
} from '../../infrastructure/mysql-product-catalog.js';
import {
  ProcessStepRepository,
  type ProcessStepFilter,
  type ProcessStepSopChange,
  type UpdateProcessStep,
} from '../application/process-step.repository.js';
import {
  processStepErrorCodes,
  requireProcessStepStatusPermission,
  type ProcessStep,
  type ProcessStepFields,
  type ProcessStepOption,
  type ProcessStepRouteDefinition,
  type ProcessStepWithSop,
} from '../domain/process-step.js';

interface ProcessStepOptionRow extends RowDataPacket {
  id: string;
  step_code: string;
  step_name: string;
  description: string | null;
  default_sop_file_id: string | null;
}

interface ProcessStepRow extends ProcessStepOptionRow {
  step_type: ProcessStepFields['stepType'];
  status: ProductStatus;
  remark: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

const optionColumns = 'id, step_code, step_name, description, default_sop_file_id';
const stepColumns = `${optionColumns}, step_type, status, remark, version, created_at, updated_at`;
const stepOrder = 'step_code, id';

@Injectable()
export class MysqlProcessStepRepository extends ProcessStepRepository {
  constructor(
    private readonly attachments: AttachmentService,
    private readonly references: AttachmentReferenceService,
  ) {
    super();
  }

  async list(filter: ProcessStepFilter): Promise<CatalogPage<ProcessStepWithSop>> {
    const conditions = ['1 = 1'];
    const parameters: (string | number)[] = [];
    if (filter.keyword) {
      const keyword = catalogLikePattern(filter.keyword);
      conditions.push("(step_code LIKE ? ESCAPE '!' OR step_name LIKE ? ESCAPE '!')");
      parameters.push(keyword, keyword);
    }
    if (filter.status !== undefined) {
      conditions.push('status = ?');
      parameters.push(filter.status);
    }
    if (filter.stepType) {
      conditions.push('step_type = ?');
      parameters.push(filter.stepType);
    }
    const page = await queryCatalogPage(
      { columns: stepColumns, from: 'process_steps', conditions, parameters, order: stepOrder },
      filter,
      mapProcessStep,
    );
    return { ...page, items: await this.includeSopFiles(page.items) };
  }

  async listOptions(): Promise<ProcessStepOption[]> {
    const [rows] = await getPool().execute<ProcessStepOptionRow[]>(
      `SELECT ${optionColumns} FROM process_steps WHERE status = 1 AND step_type = 'regular' ORDER BY ${stepOrder}`,
    );
    return this.includeSopFiles(rows.map(mapProcessStepOption));
  }

  async get(id: string): Promise<ProcessStepWithSop> {
    const [step] = await this.includeSopFiles([await readProcessStep(getPool(), id)]);
    return step;
  }

  create(input: ProcessStepFields, actorId: string): Promise<ProcessStepWithSop> {
    return writeCatalog(async (db) => {
      await db.execute(
        `INSERT INTO process_steps (step_code, step_name, step_type, description, status, remark, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
        [
          input.stepCode,
          input.stepName,
          input.stepType,
          input.description,
          input.status,
          input.remark,
          actorId,
          actorId,
        ],
      );
      return this.auditAndIncludeSop(
        db,
        await readProcessStep(db, null),
        null,
        actorId,
        'process-step.create',
      );
    }, processStepCodeTaken);
  }

  update(id: string, input: UpdateProcessStep, actor: ProductEditor): Promise<ProcessStepWithSop> {
    return writeCatalog(async (db) => {
      const before = await lockForUpdate(db, id, input.version);
      const status = input.status ?? before.status;
      requireProcessStepStatusPermission(before.status, status, actor.permissions);
      const stepType = input.stepType ?? before.stepType;
      if (stepType !== before.stepType && stepType === 'auxiliary') {
        const [references] = await db.execute<RowDataPacket[]>(
          'SELECT id FROM process_route_steps WHERE process_step_id = CAST(? AS UNSIGNED) AND is_deleted = 0 LIMIT 1',
          [id],
        );
        if (references.length) {
          throw new BusinessRuleError(
            'conflict',
            'PROCESS_STEP_IN_ROUTE',
            '工序已用于工艺路线，请单独新增辅助工序',
          );
        }
      }
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE process_steps
         SET step_code = ?, step_name = ?, step_type = ?, description = ?, status = ?, remark = ?,
             updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [
          input.stepCode ?? before.stepCode,
          input.stepName ?? before.stepName,
          stepType,
          input.description === undefined ? before.description : input.description,
          status,
          input.remark === undefined ? before.remark : input.remark,
          actor.userId,
          id,
          input.version,
        ],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      return this.auditAndIncludeSop(
        db,
        await readProcessStep(db, id),
        before,
        actor.userId,
        'process-step.update',
      );
    }, processStepCodeTaken);
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<ProcessStepWithSop> {
    return writeCatalog(async (db) => {
      const before = await lockForUpdate(db, id, input.version);
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE process_steps
         SET status = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [input.status, actorId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      return this.auditAndIncludeSop(
        db,
        await readProcessStep(db, id),
        before,
        actorId,
        'process-step.status',
      );
    });
  }

  async requireCurrentVersion(id: string, version: number): Promise<void> {
    const step = await readProcessStep(getPool(), id);
    if (step.version !== version) throw productVersionConflict();
  }

  setDefaultSop(
    id: string,
    input: ProcessStepSopChange,
    actorId: string,
    action: 'process-step.upload-sop' | 'process-step.default-sop',
  ): Promise<ProcessStepWithSop> {
    return writeCatalog(async (db) => {
      const before = await lockForUpdate(db, id, input.version);
      await this.references.setReference(
        'product_process_step',
        id,
        'default_sop',
        input.fileId,
        actorId,
      );
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE process_steps
         SET default_sop_file_id = CAST(? AS UNSIGNED),
             updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [input.fileId, actorId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      return this.auditAndIncludeSop(db, await readProcessStep(db, id), before, actorId, action);
    });
  }

  async listAuxiliarySteps() {
    const [rows] = await getPool().execute<
      (RowDataPacket & { id: string; stepCode: string; stepName: string })[]
    >(
      `SELECT id, step_code AS stepCode, step_name AS stepName FROM process_steps
       WHERE status = 1 AND step_type = 'auxiliary' ORDER BY ${stepOrder}`,
    );
    return rows;
  }

  requireEnabled(
    id: string,
    type: ProcessStepFields['stepType'],
  ): Promise<ProcessStepRouteDefinition> {
    const pool = getPool();
    return withActiveConnection(pool, async (db) => {
      if (db === pool) throw new Error('必须在办理事务内核对标准工序');
      const [[row]] = await db.execute<ProcessStepOptionRow[]>(
        `SELECT ${optionColumns} FROM process_steps
         WHERE id = CAST(? AS UNSIGNED) AND status = 1 AND step_type = ? FOR SHARE`,
        [id, type],
      );
      if (!row) {
        throw new BusinessRuleError(
          'not-found',
          processStepErrorCodes.notAvailable,
          type === 'regular' ? '请选择已启用的常规工序' : '请选择已启用的辅助工序',
        );
      }
      return mapProcessStepOption(row);
    });
  }

  private async auditAndIncludeSop(
    db: PoolConnection,
    after: ProcessStep,
    before: ProcessStep | null,
    actorId: string,
    action: string,
  ): Promise<ProcessStepWithSop> {
    await writeTransactionalAudit(db, { actorId, action, targetId: after.id, before, after });
    const [step] = await this.includeSopFiles([after]);
    return step;
  }

  private async includeSopFiles<T extends ProcessStepRouteDefinition>(
    steps: T[],
  ): Promise<(T & Pick<ProcessStepOption, 'sopFileName' | 'sopFileVersionNo'>)[]> {
    const ids = steps.flatMap((step) => step.defaultSopFileId ?? []);
    const files = await this.attachments.getManyTechnicalFiles(ids);
    const sopFiles = new Map(
      files.filter((file) => file.fileType === 'sop').map((file) => [file.id, file]),
    );
    return steps.map((step) => {
      const file = step.defaultSopFileId === null ? undefined : sopFiles.get(step.defaultSopFileId);
      return {
        ...step,
        sopFileName: file?.fileName ?? null,
        sopFileVersionNo: file?.versionNo ?? null,
      };
    });
  }
}

async function lockForUpdate(
  db: PoolConnection,
  id: string,
  version: number,
): Promise<ProcessStep> {
  const step = await readProcessStep(db, id, true);
  if (step.version !== version) throw productVersionConflict();
  return step;
}

async function readProcessStep(
  db: Pool | PoolConnection,
  id: string | null,
  lock = false,
): Promise<ProcessStep> {
  const lookupId = id === null ? 'LAST_INSERT_ID()' : 'CAST(? AS UNSIGNED)';
  const [[row]] = await db.execute<ProcessStepRow[]>(
    `SELECT ${stepColumns} FROM process_steps WHERE id = ${lookupId}${lock ? ' FOR UPDATE' : ''}`,
    id === null ? [] : [id],
  );
  if (!row) {
    throw new BusinessRuleError('not-found', processStepErrorCodes.notFound, '标准工序不存在');
  }
  return mapProcessStep(row);
}

function mapProcessStepOption(row: ProcessStepOptionRow): ProcessStepRouteDefinition {
  return {
    id: String(row.id),
    stepCode: row.step_code,
    stepName: row.step_name,
    description: row.description,
    defaultSopFileId: row.default_sop_file_id === null ? null : String(row.default_sop_file_id),
  };
}

function mapProcessStep(row: ProcessStepRow): ProcessStep {
  return {
    ...mapProcessStepOption(row),
    stepType: row.step_type,
    status: row.status,
    remark: row.remark,
    version: row.version,
    createdAt: beijingWallDateTimeToISOString(row.created_at),
    updatedAt: beijingWallDateTimeToISOString(row.updated_at),
  };
}

function processStepCodeTaken(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    processStepErrorCodes.codeTaken,
    '工序编码已存在，请使用其他编码',
  );
}
