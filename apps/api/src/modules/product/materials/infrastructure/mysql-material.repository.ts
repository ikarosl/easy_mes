import { getPool } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { AttachmentReferenceService, AttachmentService } from '../../../attachment/public.js';
import type { CatalogPage, ProductEditor } from '../../application/ports/product.repository.js';
import {
  productVersionConflict,
  type ProductAcquireMethod,
  type ProductStatus,
  type ProductStatusChange,
} from '../../domain/product.js';
import { normalizeProductSpecValues } from '../../domain/product-spec-values.js';
import {
  requireSpecificationFilePermission,
  sameSpecificationFileIds,
} from '../../domain/product-specification-files.js';
import {
  catalogLikePattern,
  queryCatalogPage,
  writeCatalog,
} from '../../infrastructure/mysql-product-catalog.js';
import { requireEnabledCatalogCategory } from '../../infrastructure/mysql-product-category.repository.js';
import {
  includeSpecificationFiles,
  readSpecificationFileIds,
} from '../../infrastructure/mysql-specification-files.js';
import {
  MaterialRepository,
  type CreateMaterial,
  type MaterialFilter,
  type MaterialWithFiles,
  type UpdateMaterial,
} from '../application/material.repository.js';
import { materialErrorCodes, materialKind, type Material } from '../domain/material.js';

interface MaterialRow extends RowDataPacket {
  id: string;
  material_code: string;
  material_name: string;
  category_id: string;
  category_code: string;
  category_name: string;
  unit: string;
  acquire_method: ProductAcquireMethod;
  spec_values: unknown;
  specification_file_ids: unknown;
  status: ProductStatus;
  remark: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

const materialsWithCategory = 'materials AS m JOIN item_categories AS c ON c.id = m.category_id';
const materialColumns = `m.id, m.material_code, m.material_name, m.category_id, c.category_code,
  c.category_name, m.unit, m.acquire_method, m.spec_values, m.specification_file_ids, m.status, m.remark,
  m.version, m.created_at, m.updated_at`;
@Injectable()
export class MysqlMaterialRepository extends MaterialRepository {
  constructor(
    private readonly attachments: AttachmentService,
    private readonly references: AttachmentReferenceService,
  ) {
    super();
  }

  async list(filter: MaterialFilter): Promise<CatalogPage<MaterialWithFiles>> {
    const conditions = ['c.item_kind = ?'];
    const parameters: (string | number)[] = [materialKind];
    if (filter.keyword) {
      conditions.push("(m.material_code LIKE ? ESCAPE '!' OR m.material_name LIKE ? ESCAPE '!')");
      const keyword = catalogLikePattern(filter.keyword);
      parameters.push(keyword, keyword);
    }
    if (filter.codePrefix) {
      conditions.push("m.material_code LIKE ? ESCAPE '!'");
      parameters.push(catalogLikePattern(filter.codePrefix).slice(1));
    }
    if (filter.materialCode !== undefined) {
      conditions.push('m.material_code = ?');
      parameters.push(filter.materialCode);
    }
    if (filter.categoryId !== undefined) {
      conditions.push('m.category_id = CAST(? AS UNSIGNED)');
      parameters.push(filter.categoryId);
    }
    if (filter.acquireMethod !== undefined) {
      conditions.push('m.acquire_method = ?');
      parameters.push(filter.acquireMethod);
    }
    if (filter.status !== undefined) {
      conditions.push('m.status = ?');
      parameters.push(filter.status);
    }

    const page = await queryCatalogPage(
      {
        columns: materialColumns,
        from: materialsWithCategory,
        conditions,
        parameters,
        order: filter.keyword
          ? '(m.material_code = ?) DESC, m.material_code, m.id'
          : 'm.material_code, m.id',
        orderParameters: filter.keyword ? [filter.keyword] : [],
      },
      filter,
      mapMaterial,
    );
    return { ...page, items: await includeSpecificationFiles(this.attachments, page.items) };
  }

  async get(id: string): Promise<MaterialWithFiles> {
    return this.withSpecificationFiles(await readMaterial(getPool(), id));
  }

  create(input: CreateMaterial, actor: ProductEditor): Promise<MaterialWithFiles> {
    const ids = input.specificationFileIds;
    if (ids.length) requireSpecificationFilePermission(actor.permissions);
    return writeCatalog(
      async (connection) => {
        await requireEnabledCatalogCategory(connection, input.categoryId, materialKind);
        await connection.execute(
          `INSERT INTO materials
          (material_code, material_name, category_id, unit, acquire_method, spec_values, specification_file_ids, remark, created_by, updated_by)
         VALUES (?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
          [
            input.materialCode,
            input.materialName,
            input.categoryId,
            input.unit,
            input.acquireMethod,
            JSON.stringify(input.specValues),
            ids.length ? JSON.stringify(ids) : null,
            input.remark,
            actor.userId,
            actor.userId,
          ],
        );
        const material = await readMaterial(connection, null, true);
        if (ids.length)
          await this.references.setReferences(
            'material',
            material.id,
            'specification',
            ids,
            actor.userId,
          );
        await writeTransactionalAudit(connection, {
          actorId: actor.userId,
          action: 'material.create',
          targetId: material.id,
          before: null,
          after: material,
        });
        return this.withSpecificationFiles(material);
      },
      () =>
        new BusinessRuleError(
          'conflict',
          materialErrorCodes.codeTaken,
          `物料编码“${input.materialCode}”已存在，请使用其他编码`,
        ),
    );
  }

  update(id: string, input: UpdateMaterial, actor: ProductEditor): Promise<MaterialWithFiles> {
    const actorId = actor.userId;
    return writeCatalog(async (connection) => {
      const before = await readMaterial(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      const ids = input.specificationFileIds ?? before.specificationFileIds;
      const filesChanged = !sameSpecificationFileIds(ids, before.specificationFileIds);
      if (filesChanged) requireSpecificationFilePermission(actor.permissions);
      const categoryId = input.categoryId ?? before.categoryId;
      await requireEnabledCatalogCategory(connection, categoryId, materialKind);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE materials SET material_name = ?, category_id = CAST(? AS UNSIGNED), acquire_method = ?,
         spec_values = ?, specification_file_ids = ?, remark = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [
          input.materialName ?? before.materialName,
          categoryId,
          input.acquireMethod ?? before.acquireMethod,
          JSON.stringify(input.specValues ?? before.specValues),
          ids.length ? JSON.stringify(ids) : null,
          input.remark === undefined ? before.remark : input.remark,
          actorId,
          id,
          input.version,
        ],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      if (filesChanged)
        await this.references.setReferences('material', id, 'specification', ids, actorId);
      const after = await readMaterial(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'material.update',
        targetId: id,
        before,
        after,
      });
      return this.withSpecificationFiles(after);
    });
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<MaterialWithFiles> {
    return writeCatalog(async (connection) => {
      const before = await readMaterial(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE materials SET status = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [input.status, actorId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readMaterial(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'material.status',
        targetId: id,
        before,
        after,
      });
      return this.withSpecificationFiles(after);
    });
  }

  private async withSpecificationFiles(material: Material): Promise<MaterialWithFiles> {
    const [result] = await includeSpecificationFiles(this.attachments, [material]);
    return result;
  }
}

async function readMaterial(
  connection: Pool | PoolConnection,
  id: string | null,
  lock = false,
): Promise<Material> {
  const lookup = id === null ? 'LAST_INSERT_ID()' : 'CAST(? AS UNSIGNED)';
  const [[row]] = await connection.execute<MaterialRow[]>(
    `SELECT ${materialColumns} FROM ${materialsWithCategory}
     WHERE m.id = ${lookup} AND c.item_kind = ? ${lock ? 'FOR UPDATE OF m' : ''}`,
    id === null ? [materialKind] : [id, materialKind],
  );
  if (!row) throw new BusinessRuleError('not-found', materialErrorCodes.notFound, '物料不存在');
  return mapMaterial(row);
}

function mapMaterial(row: MaterialRow): Material {
  const specValues: unknown =
    typeof row.spec_values === 'string' ? JSON.parse(row.spec_values) : row.spec_values;
  return {
    id: row.id,
    materialCode: row.material_code,
    materialName: row.material_name,
    categoryId: row.category_id,
    categoryCode: row.category_code,
    categoryName: row.category_name,
    unit: row.unit,
    acquireMethod: row.acquire_method,
    specValues: normalizeProductSpecValues(specValues),
    specificationFileIds: readSpecificationFileIds(row.specification_file_ids),
    status: row.status,
    remark: row.remark,
    version: row.version,
    createdAt: row.created_at.replace(' ', 'T') + '+08:00',
    updatedAt: row.updated_at.replace(' ', 'T') + '+08:00',
  };
}
