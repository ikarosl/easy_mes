import { getPool } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  ProductCategoryRepository,
  type CatalogPage,
  type CreateProductCategory,
  type ProductCategoryFilter,
  type ProductCategoryOptionFilter,
  type UpdateProductCategory,
} from '../application/ports/product.repository.js';
import {
  finishedProductKind,
  productCategoryKinds,
  productErrorCodes,
  productVersionConflict,
  type ProductCategory,
  type ProductCategoryKind,
  type ProductCategoryOption,
  type ProductStatus,
  type ProductStatusChange,
} from '../domain/product.js';
import { catalogLikePattern, queryCatalogPage, writeCatalog } from './mysql-product-catalog.js';

interface ProductCategoryOptionRow extends RowDataPacket {
  id: string;
  parent_id: string | null;
  category_code: string;
  category_name: string;
  item_kind: ProductCategoryKind;
  status: ProductStatus;
}

interface ProductCategoryRow extends ProductCategoryOptionRow {
  remark: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

const categoryOptionColumns = 'id, parent_id, category_code, category_name, item_kind, status';
const categoryColumns = `${categoryOptionColumns}, remark, version, created_at, updated_at`;
const supportedCategoryKindCondition = `item_kind IN (${productCategoryKinds.map(() => '?').join(', ')})`;

@Injectable()
export class MysqlProductCategoryRepository extends ProductCategoryRepository {
  list(filter: ProductCategoryFilter): Promise<CatalogPage<ProductCategory>> {
    const conditions = [
      filter.itemKind === undefined ? supportedCategoryKindCondition : 'item_kind = ?',
    ];
    const parameters: (string | number)[] =
      filter.itemKind === undefined ? [...productCategoryKinds] : [filter.itemKind];
    if (filter.categoryCode) {
      conditions.push("category_code LIKE ? ESCAPE '!'");
      parameters.push(catalogLikePattern(filter.categoryCode));
    }
    if (filter.categoryName) {
      conditions.push("category_name LIKE ? ESCAPE '!'");
      parameters.push(catalogLikePattern(filter.categoryName));
    }
    if (filter.status !== undefined) {
      conditions.push('status = ?');
      parameters.push(filter.status);
    }

    return queryCatalogPage(
      {
        columns: categoryColumns,
        from: 'item_categories',
        conditions,
        parameters,
        order: 'category_code, id',
      },
      filter,
      mapCategory,
    );
  }

  listOptions(filter: ProductCategoryOptionFilter): Promise<CatalogPage<ProductCategoryOption>> {
    const conditions = ['item_kind = ?'];
    const parameters: (string | number)[] = [filter.itemKind];
    if (filter.keyword) {
      conditions.push("(category_code LIKE ? ESCAPE '!' OR category_name LIKE ? ESCAPE '!')");
      const keyword = catalogLikePattern(filter.keyword);
      parameters.push(keyword, keyword);
    }
    if (filter.status !== undefined) {
      conditions.push('status = ?');
      parameters.push(filter.status);
    }

    return queryCatalogPage(
      {
        columns: categoryOptionColumns,
        from: 'item_categories',
        conditions,
        parameters,
        order: 'category_code, id',
      },
      filter,
      mapCategoryOption,
    );
  }

  get(id: string): Promise<ProductCategory> {
    return readCategory(getPool(), id);
  }

  create(input: CreateProductCategory, actorId: string): Promise<ProductCategory> {
    return writeCatalog(async (connection) => {
      if (input.parentId !== null) {
        await requireEnabledParentCategory(connection, input.parentId, input.itemKind);
      }
      await connection.execute(
        `INSERT INTO item_categories
         (parent_id, category_code, category_name, item_kind, status, remark, created_by, updated_by)
         VALUES (CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
        [
          input.parentId,
          input.categoryCode,
          input.categoryName,
          input.itemKind,
          input.status,
          input.remark,
          actorId,
          actorId,
        ],
      );
      const after = await readCategory(connection, null);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'category.create',
        targetId: after.id,
        before: null,
        after,
      });
      return after;
    }, categoryCodeTaken);
  }

  update(id: string, input: UpdateProductCategory, actorId: string): Promise<ProductCategory> {
    return writeCatalog(async (connection) => {
      const before = await readCategory(connection, id, 'FOR UPDATE');
      if (before.version !== input.version) throw productVersionConflict();
      const parentId = input.parentId === undefined ? before.parentId : input.parentId;
      await assertAcyclicParent(connection, id, parentId, before.itemKind);

      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE item_categories SET parent_id = CAST(? AS UNSIGNED), category_code = ?, category_name = ?,
         remark = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [
          parentId,
          input.categoryCode ?? before.categoryCode,
          input.categoryName ?? before.categoryName,
          input.remark === undefined ? before.remark : input.remark,
          actorId,
          id,
          input.version,
        ],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readCategory(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'category.update',
        targetId: id,
        before,
        after,
      });
      return after;
    }, categoryCodeTaken);
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<ProductCategory> {
    return writeCatalog(async (connection) => {
      const before = await readCategory(connection, id, 'FOR UPDATE');
      if (before.version !== input.version) throw productVersionConflict();
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE item_categories SET status = ?, updated_by = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [input.status, actorId, id, input.version],
      );
      if (result.affectedRows !== 1) throw productVersionConflict();
      const after = await readCategory(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'category.status',
        targetId: id,
        before,
        after,
      });
      return after;
    });
  }
}

async function readCategory(
  connection: Pool | PoolConnection,
  id: string | null,
  lock: 'FOR UPDATE' | 'FOR SHARE' | '' = '',
): Promise<ProductCategory> {
  const lookupId = id === null ? 'LAST_INSERT_ID()' : 'CAST(? AS UNSIGNED)';
  const [[row]] = await connection.execute<ProductCategoryRow[]>(
    `SELECT ${categoryColumns} FROM item_categories
     WHERE id = ${lookupId} AND ${supportedCategoryKindCondition} ${lock}`,
    id === null ? [...productCategoryKinds] : [id, ...productCategoryKinds],
  );
  if (!row) {
    throw new BusinessRuleError('not-found', productErrorCodes.categoryNotFound, '分类不存在');
  }
  return mapCategory(row);
}

export async function requireEnabledCatalogCategory(
  connection: PoolConnection,
  id: string,
  itemKind: ProductCategoryKind,
): Promise<void> {
  const category = await readCategory(connection, id, 'FOR SHARE');
  if (category.itemKind !== itemKind || category.status !== 1) {
    const label = itemKind === finishedProductKind ? '成品' : '物料';
    throw invalidCategory(`只能选择已启用的${label}分类`);
  }
}

async function requireEnabledParentCategory(
  connection: PoolConnection,
  id: string,
  itemKind: ProductCategoryKind,
): Promise<ProductCategory> {
  const category = await readCategory(connection, id, 'FOR SHARE');
  if (category.itemKind !== itemKind) throw invalidCategory('父子分类必须属于相同对象类型');
  if (category.status !== 1) throw invalidCategory('只能选择已启用的父分类');
  return category;
}

async function assertAcyclicParent(
  connection: PoolConnection,
  id: string,
  parentId: string | null,
  itemKind: ProductCategoryKind,
): Promise<void> {
  if (parentId === null) return;
  if (parentId === id) throw invalidCategory('不能将当前分类设为自己的父分类');

  const parent = await requireEnabledParentCategory(connection, parentId, itemKind);
  const visited = new Set([id, parentId]);
  let ancestorId = parent.parentId;
  // 锁定途经的分类，防止两次并发移动各自通过检查后形成循环。
  while (ancestorId !== null) {
    if (visited.has(ancestorId)) throw invalidCategory('父分类不能指向当前分类的下级');
    visited.add(ancestorId);
    const ancestor = await readCategory(connection, ancestorId, 'FOR SHARE');
    ancestorId = ancestor.parentId;
  }
}

function invalidCategory(message: string): BusinessRuleError {
  return new BusinessRuleError('conflict', productErrorCodes.invalidCategory, message);
}

function categoryCodeTaken(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    productErrorCodes.categoryCodeTaken,
    '分类编码已存在，请使用其他编码',
  );
}

function mapCategoryOption(row: ProductCategoryOptionRow): ProductCategoryOption {
  return {
    id: String(row.id),
    parentId: row.parent_id === null ? null : String(row.parent_id),
    categoryCode: row.category_code,
    categoryName: row.category_name,
    itemKind: row.item_kind,
    status: row.status,
  };
}

function mapCategory(row: ProductCategoryRow): ProductCategory {
  return {
    ...mapCategoryOption(row),
    remark: row.remark,
    version: row.version,
    createdAt: row.created_at.replace(' ', 'T') + '+08:00',
    updatedAt: row.updated_at.replace(' ', 'T') + '+08:00',
  };
}
