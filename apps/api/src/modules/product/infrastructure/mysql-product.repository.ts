import { getPool, withActiveConnection } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  ProductRepository,
  type CatalogPage,
  type CreateProduct,
  type ProductFilter,
  type UpdateProduct,
  type WorkOrderProductOption,
  type WorkOrderProductOptionFilter,
  type WorkOrderProductOptionPage,
} from '../application/ports/product.repository.js';
import {
  finishedProductKind,
  productErrorCodes,
  productVersionConflict,
  type Product,
  type ProductAcquireMethod,
  type ProductStatus,
  type ProductStatusChange,
} from '../domain/product.js';
import { normalizeProductSpecValues } from '../domain/product-spec-values.js';
import { catalogLikePattern, queryCatalogPage, writeCatalog } from './mysql-product-catalog.js';
import { requireEnabledProductCategory } from './mysql-product-category.repository.js';

interface WorkOrderProductRow extends RowDataPacket {
  id: string;
  item_code: string;
  product_name: string;
  unit: string;
}

interface ProductRow extends WorkOrderProductRow {
  category_id: string;
  category_code: string;
  category_name: string;
  item_kind: typeof finishedProductKind;
  acquire_method: ProductAcquireMethod;
  spec_values: unknown;
  status: ProductStatus;
  remark: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

const productsWithCategory = 'products AS p JOIN item_categories AS c ON c.id = p.category_id';
const workOrderProductColumns = 'p.id, p.item_code, p.product_name, p.unit';
const productColumns = `${workOrderProductColumns}, p.category_id, c.category_code, c.category_name,
  c.item_kind, p.acquire_method, p.spec_values, p.status, p.remark, p.version, p.created_at, p.updated_at`;
const productKeywordCondition =
  "(p.item_code LIKE ? ESCAPE '!' OR p.product_name LIKE ? ESCAPE '!')";
const finishedProductCondition = 'c.item_kind = ?';
const workOrderSelectionCondition =
  "p.acquire_method = 'self_made' AND p.status = 1 AND c.status = 1";

@Injectable()
export class MysqlProductRepository extends ProductRepository {
  list(filter: ProductFilter): Promise<CatalogPage<Product>> {
    const conditions = [finishedProductCondition];
    const parameters: (string | number)[] = [finishedProductKind];
    if (filter.keyword) {
      conditions.push(productKeywordCondition);
      const keyword = catalogLikePattern(filter.keyword);
      parameters.push(keyword, keyword);
    }
    if (filter.categoryId !== undefined) {
      conditions.push('p.category_id = CAST(? AS UNSIGNED)');
      parameters.push(filter.categoryId);
    }
    if (filter.acquireMethod !== undefined) {
      conditions.push('p.acquire_method = ?');
      parameters.push(filter.acquireMethod);
    }
    if (filter.status !== undefined) {
      conditions.push('p.status = ?');
      parameters.push(filter.status);
    }

    return queryCatalogPage(
      {
        columns: productColumns,
        from: productsWithCategory,
        conditions,
        parameters,
        order: 'p.product_name, p.category_id, p.item_code, p.id',
      },
      filter,
      mapProduct,
    );
  }

  get(id: string): Promise<Product> {
    return readProduct(getPool(), id);
  }

  create(input: CreateProduct, actorId: string): Promise<Product> {
    return writeCatalog(async (connection) => {
      await requireEnabledProductCategory(connection, input.categoryId, '只能选择已启用的成品分类');
      await connection.execute(
        `INSERT INTO products
         (item_code, product_name, category_id, unit, acquire_method, spec_values, status, remark, created_by, updated_by)
         VALUES (?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
        [
          input.itemCode,
          input.productName,
          input.categoryId,
          input.unit,
          input.acquireMethod,
          JSON.stringify(input.specValues),
          input.status,
          input.remark,
          actorId,
          actorId,
        ],
      );
      const after = await readProduct(connection, null);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'product.create',
        targetId: after.id,
        before: null,
        after,
      });
      return after;
    }, productCodeTaken);
  }

  update(id: string, input: UpdateProduct, actorId: string): Promise<Product> {
    return writeCatalog(async (connection) => {
      const before = await readProduct(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      const categoryId = input.categoryId ?? before.categoryId;
      await requireEnabledProductCategory(connection, categoryId, '只能选择已启用的成品分类');

      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE products SET product_name = ?, category_id = CAST(? AS UNSIGNED), acquire_method = ?,
         spec_values = ?, remark = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [
          input.productName ?? before.productName,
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
      const after = await readProduct(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'product.update',
        targetId: id,
        before,
        after,
      });
      return after;
    });
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<Product> {
    return writeCatalog(async (connection) => {
      const before = await readProduct(connection, id, true);
      if (before.version !== input.version) throw productVersionConflict();
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE products SET status = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [input.status, actorId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readProduct(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'product.status',
        targetId: id,
        before,
        after,
      });
      return after;
    });
  }

  listWorkOrderProductOptions(
    filter: WorkOrderProductOptionFilter,
  ): Promise<WorkOrderProductOptionPage> {
    const conditions = [finishedProductCondition];
    const parameters: (string | number)[] = [finishedProductKind];
    if (filter.purpose !== 'history') conditions.push(workOrderSelectionCondition);
    if (filter.keyword) {
      conditions.push(productKeywordCondition);
      const keyword = catalogLikePattern(filter.keyword);
      parameters.push(keyword, keyword);
    }

    return queryCatalogPage(
      {
        columns: workOrderProductColumns,
        from: productsWithCategory,
        conditions,
        parameters,
        order: 'p.item_code, p.id',
      },
      filter,
      mapWorkOrderProduct,
    );
  }

  lockWorkOrderProduct(id: string): Promise<WorkOrderProductOption | null> {
    const pool = getPool();
    return withActiveConnection(pool, (connection) => {
      if (connection === pool) throw new Error('必须在保存工单的事务内核对成品');
      return readWorkOrderProductForShare(connection, id);
    });
  }
}

export async function readWorkOrderProductForShare(
  connection: Pick<PoolConnection, 'execute'>,
  id: string,
): Promise<WorkOrderProductOption | null> {
  const [[row]] = await connection.execute<WorkOrderProductRow[]>(
    `SELECT ${workOrderProductColumns} FROM ${productsWithCategory}
     WHERE p.id = CAST(? AS UNSIGNED) AND ${finishedProductCondition} AND ${workOrderSelectionCondition}
     FOR SHARE`,
    [id, finishedProductKind],
  );
  return row ? mapWorkOrderProduct(row) : null;
}

async function readProduct(
  connection: Pool | PoolConnection,
  id: string | null,
  lock = false,
): Promise<Product> {
  const lookupId = id === null ? 'LAST_INSERT_ID()' : 'CAST(? AS UNSIGNED)';
  const [[row]] = await connection.execute<ProductRow[]>(
    `SELECT ${productColumns} FROM ${productsWithCategory}
     WHERE p.id = ${lookupId} AND c.item_kind = ? ${lock ? 'FOR UPDATE OF p' : ''}`,
    id === null ? [finishedProductKind] : [id, finishedProductKind],
  );
  if (!row) throw new BusinessRuleError('not-found', productErrorCodes.notFound, '成品不存在');
  return mapProduct(row);
}

function productCodeTaken(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    productErrorCodes.codeTaken,
    '成品编码已存在，请使用其他编码',
  );
}

function mapWorkOrderProduct(row: WorkOrderProductRow): WorkOrderProductOption {
  return { id: String(row.id), code: row.item_code, name: row.product_name, unit: row.unit };
}

function mapProduct(row: ProductRow): Product {
  const specValues: unknown =
    typeof row.spec_values === 'string' ? JSON.parse(row.spec_values) : row.spec_values;
  return {
    id: String(row.id),
    itemCode: row.item_code,
    productName: row.product_name,
    unit: row.unit,
    categoryId: String(row.category_id),
    categoryCode: row.category_code,
    categoryName: row.category_name,
    itemKind: row.item_kind,
    acquireMethod: row.acquire_method,
    specValues: normalizeProductSpecValues(specValues),
    status: row.status,
    remark: row.remark,
    version: row.version,
    createdAt: row.created_at.replace(' ', 'T') + '+08:00',
    updatedAt: row.updated_at.replace(' ', 'T') + '+08:00',
  };
}
