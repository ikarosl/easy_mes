import { getPool, withTransaction } from '@mes/database';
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
  type CreateMaterialVariant,
  type CreatedMaterial,
  type MaterialFilter,
  type MaterialVariantWithSpecificationFiles,
  type UpdateMaterial,
} from '../application/material.repository.js';
import {
  materialErrorCodes,
  materialKind,
  materialVariantCode,
  type Material,
  type MaterialListItem,
  type MaterialVariant,
  type MaterialVariantFields,
  type MaterialVariantSpecificationChange,
} from '../domain/material.js';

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
  status: ProductStatus;
  remark: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

interface MaterialListRow extends MaterialRow {
  variant_count: string | number;
  matched_variant_id: string | null;
}

interface MaterialVariantRow extends RowDataPacket {
  id: string;
  material_id: string;
  material_code: string;
  material_name: string;
  major_version: number;
  minor_version: number;
  variant_code: string;
  specification_file_ids: unknown;
  status: ProductStatus;
  remark: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

const materialsWithCategory = 'materials AS m JOIN item_categories AS c ON c.id = m.category_id';
const materialColumns = `m.id, m.material_code, m.material_name, m.category_id, c.category_code,
  c.category_name, m.unit, m.acquire_method, m.spec_values, m.status, m.remark,
  m.version, m.created_at, m.updated_at`;
const variantsWithMaterial = 'material_variants AS v JOIN materials AS m ON m.id = v.material_id';
const variantColumns = `v.id, v.material_id, m.material_code, m.material_name, v.major_version,
  v.minor_version, v.variant_code, v.specification_file_ids, v.status, v.remark, v.version,
  v.created_at, v.updated_at`;

@Injectable()
export class MysqlMaterialRepository extends MaterialRepository {
  constructor(
    private readonly attachments: AttachmentService,
    private readonly references: AttachmentReferenceService,
  ) {
    super();
  }

  list(filter: MaterialFilter): Promise<CatalogPage<MaterialListItem>> {
    const conditions = ['c.item_kind = ?'];
    const parameters: (string | number)[] = [materialKind];
    let from = materialsWithCategory;
    let matchedVariantId = 'NULL';
    if (filter.keyword) {
      from += ` LEFT JOIN material_variants AS matched
                ON matched.variant_code = ? AND matched.material_id = m.id`;
      matchedVariantId = 'matched.id';
      parameters.unshift(filter.keyword);
      conditions.push(`(m.material_code LIKE ? ESCAPE '!' OR m.material_name LIKE ? ESCAPE '!'
        OR EXISTS (SELECT 1 FROM material_variants AS search_variant
          WHERE search_variant.material_id = m.id AND search_variant.variant_code LIKE ? ESCAPE '!'))`);
      const keyword = catalogLikePattern(filter.keyword);
      parameters.push(keyword, keyword, keyword);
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

    return queryCatalogPage(
      {
        columns: `${materialColumns}, ${matchedVariantId} AS matched_variant_id,
          (SELECT COUNT(*) FROM material_variants AS v WHERE v.material_id = m.id) AS variant_count`,
        from,
        conditions,
        parameters,
        order: filter.keyword
          ? 'matched.id IS NULL, m.material_code, m.id'
          : 'm.material_code, m.id',
      },
      filter,
      (row: MaterialListRow) => ({
        ...mapMaterial(row),
        variantCount: Number(row.variant_count),
        matchedVariantId: row.matched_variant_id,
      }),
    );
  }

  get(id: string): Promise<Material> {
    return readMaterial(getPool(), id);
  }

  create(input: CreateMaterial, actor: ProductEditor): Promise<CreatedMaterial> {
    return writeCatalog(
      async (connection) => {
        await requireEnabledCatalogCategory(connection, input.categoryId, materialKind);
        await connection.execute(
          `INSERT INTO materials
          (material_code, material_name, category_id, unit, acquire_method, spec_values, remark, created_by, updated_by)
         VALUES (?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
          [
            input.materialCode,
            input.materialName,
            input.categoryId,
            input.unit,
            input.acquireMethod,
            JSON.stringify(input.specValues),
            input.remark,
            actor.userId,
            actor.userId,
          ],
        );
        const material = await readMaterial(connection, null, true);
        await writeTransactionalAudit(connection, {
          actorId: actor.userId,
          action: 'material.create',
          targetId: material.id,
          before: null,
          after: material,
        });
        const variant = await this.insertVariant(connection, material, input.firstVariant, actor);
        return { material, variant: await this.withSpecificationFiles(variant) };
      },
      () =>
        new BusinessRuleError(
          'conflict',
          materialErrorCodes.codeTaken,
          `基础编码“${input.materialCode}”已存在，请核对物料后新增版本`,
        ),
    );
  }

  update(id: string, input: UpdateMaterial, actorId: string): Promise<Material> {
    return writeCatalog(async (connection) => {
      const before = await readMaterial(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      const categoryId = input.categoryId ?? before.categoryId;
      await requireEnabledCatalogCategory(connection, categoryId, materialKind);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE materials SET material_name = ?, category_id = CAST(? AS UNSIGNED), acquire_method = ?,
         spec_values = ?, remark = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [
          input.materialName ?? before.materialName,
          categoryId,
          input.acquireMethod ?? before.acquireMethod,
          JSON.stringify(input.specValues ?? before.specValues),
          input.remark === undefined ? before.remark : input.remark,
          actorId,
          id,
          input.version,
        ],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readMaterial(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'material.update',
        targetId: id,
        before,
        after,
      });
      return after;
    });
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<Material> {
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
      return after;
    });
  }

  listVariants(materialId: string): Promise<MaterialVariantWithSpecificationFiles[]> {
    return withTransaction(async (connection) => {
      await readMaterial(connection, materialId);
      const [rows] = await connection.execute<MaterialVariantRow[]>(
        `SELECT ${variantColumns} FROM ${variantsWithMaterial}
         WHERE v.material_id = CAST(? AS UNSIGNED) ORDER BY v.major_version, v.minor_version, v.id`,
        [materialId],
      );
      return includeSpecificationFiles(this.attachments, rows.map(mapVariant));
    });
  }

  createVariant(
    input: CreateMaterialVariant,
    actor: ProductEditor,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    return writeCatalog(async (connection) => {
      const material = await readMaterial(connection, input.materialId, true);
      if (material.status !== 1) {
        throw new BusinessRuleError(
          'conflict',
          materialErrorCodes.notEnabled,
          '请先启用该物料再新增版本',
        );
      }
      return this.withSpecificationFiles(
        await this.insertVariant(connection, material, input, actor),
      );
    });
  }

  setVariantSpecification(
    id: string,
    input: MaterialVariantSpecificationChange,
    actor: ProductEditor,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    return writeCatalog(async (connection) => {
      const before = await readVariant(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      const ids = input.specificationFileIds;
      if (ids === undefined || sameSpecificationFileIds(ids, before.specificationFileIds)) {
        return this.withSpecificationFiles(before);
      }
      requireSpecificationFilePermission(actor.permissions);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE material_variants SET specification_file_ids = ?, updated_by = CAST(? AS UNSIGNED),
         version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [JSON.stringify(ids), actor.userId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      await this.references.setReferences(
        'material_variant',
        id,
        'specification',
        ids,
        actor.userId,
      );
      const after = await readVariant(connection, id);
      await writeTransactionalAudit(connection, {
        actorId: actor.userId,
        action: 'material-variant.specification',
        targetId: id,
        before,
        after,
      });
      return this.withSpecificationFiles(after);
    });
  }

  setVariantStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    return writeCatalog(async (connection) => {
      const before = await readVariant(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      if (before.status === input.status) return this.withSpecificationFiles(before);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE material_variants SET status = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [input.status, actorId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readVariant(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'material-variant.status',
        targetId: id,
        before,
        after,
      });
      return this.withSpecificationFiles(after);
    });
  }

  private async insertVariant(
    connection: PoolConnection,
    material: Material,
    input: MaterialVariantFields,
    actor: ProductEditor,
  ): Promise<MaterialVariant> {
    const variantCode = materialVariantCode(material.materialCode, input);
    const ids = input.specificationFileIds;
    if (ids.length) requireSpecificationFilePermission(actor.permissions);
    try {
      await connection.execute(
        `INSERT INTO material_variants
          (material_id, major_version, minor_version, variant_code, specification_file_ids, remark, created_by, updated_by)
         VALUES (CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
        [
          material.id,
          input.majorVersion,
          input.minorVersion,
          variantCode,
          ids.length ? JSON.stringify(ids) : null,
          input.remark,
          actor.userId,
          actor.userId,
        ],
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'ER_DUP_ENTRY'
      ) {
        throw new BusinessRuleError(
          'conflict',
          materialErrorCodes.variantCodeTaken,
          `完整编码“${variantCode}”已存在`,
        );
      }
      throw error;
    }
    const variant = await readVariant(connection, null, true);
    if (ids.length) {
      await this.references.setReferences(
        'material_variant',
        variant.id,
        'specification',
        ids,
        actor.userId,
      );
    }
    await writeTransactionalAudit(connection, {
      actorId: actor.userId,
      action: 'material-variant.create',
      targetId: variant.id,
      before: null,
      after: variant,
    });
    return variant;
  }

  private async withSpecificationFiles(
    variant: MaterialVariant,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    const [result] = await includeSpecificationFiles(this.attachments, [variant]);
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

async function readVariant(
  connection: PoolConnection,
  id: string | null,
  lock = false,
): Promise<MaterialVariant> {
  const lookup = id === null ? 'LAST_INSERT_ID()' : 'CAST(? AS UNSIGNED)';
  const [[row]] = await connection.execute<MaterialVariantRow[]>(
    `SELECT ${variantColumns} FROM ${variantsWithMaterial} WHERE v.id = ${lookup} ${lock ? 'FOR UPDATE OF v' : ''}`,
    id === null ? [] : [id],
  );
  if (!row)
    throw new BusinessRuleError('not-found', materialErrorCodes.variantNotFound, '物料版本不存在');
  return mapVariant(row);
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
    status: row.status,
    remark: row.remark,
    version: row.version,
    createdAt: row.created_at.replace(' ', 'T') + '+08:00',
    updatedAt: row.updated_at.replace(' ', 'T') + '+08:00',
  };
}

function mapVariant(row: MaterialVariantRow): MaterialVariant {
  return {
    id: row.id,
    materialId: row.material_id,
    materialCode: row.material_code,
    materialName: row.material_name,
    majorVersion: row.major_version,
    minorVersion: row.minor_version,
    variantCode: row.variant_code,
    specificationFileIds: readSpecificationFileIds(row.specification_file_ids),
    status: row.status,
    remark: row.remark,
    version: row.version,
    createdAt: row.created_at.replace(' ', 'T') + '+08:00',
    updatedAt: row.updated_at.replace(' ', 'T') + '+08:00',
  };
}
