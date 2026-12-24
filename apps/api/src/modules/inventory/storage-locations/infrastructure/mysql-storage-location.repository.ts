import { withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import type { InventoryPage } from '../../application/stock-queries.js';
import { searchText } from '../../../../common/persistence/mysql-search.js';
import { pageOf } from '../../infrastructure/queries/stock-page.js';
import { lastStockInsertId } from '../../infrastructure/stock-write-shared.js';
import {
  StorageLocationRepository,
  type StorageLocation,
  type StorageLocationInput,
  type StorageLocationSearch,
} from '../application/storage-location.repository.js';

const selectLocation =
  'SELECT CAST(id AS CHAR) AS id, name, enabled, version FROM inventory_storage_location';
type LocationRow = Omit<StorageLocation, 'enabled'> & { enabled: number };

function toLocation(row: LocationRow): StorageLocation {
  return { ...row, enabled: row.enabled === 1 };
}

function handleNameConflict(error: unknown): never {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ER_DUP_ENTRY'
  ) {
    throw new BusinessRuleError(
      'conflict',
      'STORAGE_LOCATION_NAME_TAKEN',
      '库位名称已存在，请核对已启用和已停用的库位',
    );
  }
  throw error;
}

@Injectable()
export class MysqlStorageLocationRepository extends StorageLocationRepository {
  list(query: StorageLocationSearch): Promise<InventoryPage<StorageLocation>> {
    const values: (string | number)[] = [];
    let sql = selectLocation + ' WHERE 1 = 1';
    if (query.enabled !== undefined) {
      sql += ' AND enabled = ?';
      values.push(Number(query.enabled));
    }
    sql += searchText(['name'], query.keyword, values);
    return withTransaction(async (db) => {
      const page = await pageOf<LocationRow>(db, sql, values, 'name, id', query);
      return { ...page, items: page.items.map(toLocation) };
    });
  }

  create({ name, enabled }: StorageLocationInput, actorId: string): Promise<{ id: string }> {
    return withTransaction(async (db) => {
      await db
        .execute('INSERT INTO inventory_storage_location (name, enabled) VALUES (?, ?)', [
          name,
          Number(enabled),
        ])
        .catch(handleNameConflict);
      const id = await lastStockInsertId(db);
      await writeTransactionalAudit(db, {
        actorId,
        action: 'inventory.storage-location.create',
        targetId: id,
        before: null,
        after: { id, name, enabled, version: 1 },
      });
      return { id };
    });
  }

  update(
    id: string,
    { name, enabled, version }: StorageLocationInput & { version: number },
    actorId: string,
  ): Promise<void> {
    return withTransaction(async (db) => {
      const [[row]] = await db.execute<(RowDataPacket & LocationRow)[]>(
        selectLocation + ' WHERE id = CAST(? AS UNSIGNED) FOR UPDATE',
        [id],
      );
      if (!row) {
        throw new BusinessRuleError('not-found', 'STORAGE_LOCATION_NOT_FOUND', '库位不存在');
      }
      const before = toLocation(row);
      if (before.version !== version) {
        throw new BusinessRuleError(
          'conflict',
          'CONCURRENT_MODIFICATION',
          '库位已变更，请刷新后核对名称和状态',
        );
      }
      if (before.name === name && before.enabled === enabled) return;
      await db
        .execute(
          `UPDATE inventory_storage_location SET name = ?, enabled = ?, version = version + 1
           WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [name, Number(enabled), id, version],
        )
        .catch(handleNameConflict);
      await writeTransactionalAudit(db, {
        actorId,
        action: 'inventory.storage-location.update',
        targetId: id,
        before,
        after: { id, name, enabled, version: version + 1 },
      });
    });
  }
}
