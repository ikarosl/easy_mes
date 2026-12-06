import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../common/idempotency/mysql-idempotency.js';
import {
  ProductBomRepository,
  type BomMaterialFilter,
  type BomMaterialVariantFilter,
  type ProductBomUpdateContext,
} from '../application/ports/product-bom.repository.js';
import type { CatalogPage } from '../application/ports/product.repository.js';
import type {
  BomMaterialVariantOption,
  ProductBom,
  ProductBomLine,
  ProductBomLineInput,
  ProductBomMaterial,
  UpdateProductBom,
} from '../domain/product-bom.js';
import { productErrorCodes, productVersionConflict } from '../domain/product.js';
import {
  bomMaterialColumns,
  bomMaterialSelectionCondition,
  bomMaterialsWithCategory,
  databaseIdPlaceholders,
  getBomMaterialVariants,
  listBomMaterialOptions,
  listBomMaterialVariantOptions,
  lockBomMaterialIds,
  mapBomMaterial,
} from './mysql-bom-material-options.js';
import { writeCatalog } from './mysql-product-catalog.js';
import { decodeProductBomResult } from './product-bom-result.js';

interface BomLineRow extends RowDataPacket, Omit<ProductBomLine, 'selectable'> {
  selectable: number | string;
}

interface ProductVersionRow extends RowDataPacket {
  version: number;
}

@Injectable()
export class MysqlProductBomRepository extends ProductBomRepository {
  getProductBom(productId: string): Promise<ProductBom> {
    return withTransaction((connection) => readProductBom(connection, productId));
  }

  lockProductBom(productId: string): Promise<ProductBom> {
    const pool = getPool();
    return withActiveConnection(pool, (connection) => {
      if (connection === pool) throw new Error('必须在业务事务内锁定成品 BOM');
      return readProductBom(connection, productId, 'share');
    });
  }

  updateProductBom(
    productId: string,
    input: UpdateProductBom,
    context: ProductBomUpdateContext,
  ): Promise<ProductBom> {
    const lines = input.lines.map(({ materialId, quantityPerUnit }) => ({
      materialId,
      quantityPerUnit,
    }));
    const work = () =>
      writeCatalog(async (connection) => {
        const before = await readProductBom(connection, productId, 'update');
        if (before.version !== input.version) throw productVersionConflict();

        const previousQuantities = new Map(
          before.lines.map((line) => [line.materialId, line.quantityPerUnit]),
        );
        const requestedMaterialIds = new Set(lines.map((line) => line.materialId));
        const removedIds = before.lines
          .filter((line) => !requestedMaterialIds.has(line.materialId))
          .map((line) => line.materialId);
        const changedLines = lines.filter(
          (line) => previousQuantities.get(line.materialId) !== line.quantityPerUnit,
        );
        await requireBomMaterials(connection, lines);
        await writeBomLines(connection, productId, removedIds, changedLines);

        const [result] = await connection.execute<ResultSetHeader>(
          `UPDATE products SET updated_by = CAST(? AS UNSIGNED), version = version + 1
           WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [context.actorId, productId, input.version],
        );
        if (result.affectedRows !== 1) throw productVersionConflict();

        const after = await readProductBom(connection, productId, 'update');
        await writeTransactionalAudit(connection, {
          actorId: context.actorId,
          action: 'product.bom.update',
          targetId: productId,
          before,
          after,
        });
        return after;
      });

    if (context.key === undefined) return work();
    return executeIdempotently(
      {
        ...context,
        key: context.key,
        scope: 'product.bom.update.v1',
        input: { productId, version: input.version, lines },
        decodeResult: decodeProductBomResult,
      },
      work,
    );
  }

  listBomMaterialOptions(filter: BomMaterialFilter): Promise<CatalogPage<ProductBomMaterial>> {
    return listBomMaterialOptions(filter);
  }

  listBomMaterialVariantOptions(
    filter: BomMaterialVariantFilter,
  ): Promise<CatalogPage<BomMaterialVariantOption>> {
    return listBomMaterialVariantOptions(filter);
  }

  getBomMaterialVariants(ids: readonly string[]): Promise<BomMaterialVariantOption[]> {
    return getBomMaterialVariants(ids, false);
  }

  lockBomMaterialVariants(ids: readonly string[]): Promise<BomMaterialVariantOption[]> {
    return getBomMaterialVariants(ids, true);
  }
}

async function readProductBom(
  connection: Pick<PoolConnection, 'execute'>,
  productId: string,
  lock?: 'share' | 'update',
): Promise<ProductBom> {
  const productLock = lock === 'update' ? 'FOR UPDATE' : lock === 'share' ? 'FOR SHARE' : '';
  const [[product]] = await connection.execute<ProductVersionRow[]>(
    `SELECT version FROM products WHERE id = CAST(? AS UNSIGNED) ${productLock}`,
    [productId],
  );
  if (!product) throw new BusinessRuleError('not-found', productErrorCodes.notFound, '成品不存在');

  const [rows] = await connection.execute<BomLineRow[]>(
    `SELECT b.id, ${bomMaterialColumns}, b.quantity_per_unit AS quantityPerUnit,
      (${bomMaterialSelectionCondition}) AS selectable
     FROM ${bomMaterialsWithCategory}
     JOIN product_bom_line AS b ON b.material_id = m.id
     WHERE b.product_id = CAST(? AS UNSIGNED)
     ORDER BY b.id ${lock ? 'FOR SHARE' : ''}`,
    [productId],
  );
  return {
    productId,
    version: product.version,
    lines: rows.map((row) => ({
      ...mapBomMaterial(row),
      id: row.id,
      quantityPerUnit: row.quantityPerUnit,
      selectable: Number(row.selectable) === 1,
    })),
  };
}

async function requireBomMaterials(
  connection: PoolConnection,
  lines: readonly ProductBomLineInput[],
): Promise<void> {
  const available = await lockBomMaterialIds(
    connection,
    lines.map((line) => line.materialId),
  );
  if (available.size !== lines.length) {
    throw new BusinessRuleError(
      'invalid-input',
      'INVALID_BOM_MATERIAL',
      '有基础物料或直属分类已停用，或物料不存在，请刷新后重新选择',
    );
  }
}

async function writeBomLines(
  connection: PoolConnection,
  productId: string,
  removedIds: readonly string[],
  changedLines: readonly ProductBomLineInput[],
): Promise<void> {
  if (removedIds.length > 0) {
    await connection.execute(
      `DELETE FROM product_bom_line WHERE product_id = CAST(? AS UNSIGNED)
       AND material_id IN (${databaseIdPlaceholders(removedIds)})`,
      [productId, ...removedIds],
    );
  }
  if (changedLines.length > 0) {
    const values = changedLines.map(() => '(CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?)');
    await connection.execute(
      `INSERT INTO product_bom_line (product_id, material_id, quantity_per_unit)
       VALUES ${values.join(', ')} AS incoming
       ON DUPLICATE KEY UPDATE quantity_per_unit = incoming.quantity_per_unit`,
      changedLines.flatMap((line) => [productId, line.materialId, line.quantityPerUnit]),
    );
  }
}
