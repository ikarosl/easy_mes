import { withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  type SavedSupplier,
  type SupplierListFilter,
  type SupplierPage,
  SupplierRepository,
  type UpdateSupplierCommand,
} from '../application/ports/supplier.repository.js';
import { type Supplier, supplierErrorCodes } from '../domain/supplier.js';

interface SupplierRow extends RowDataPacket {
  id: string;
  supplier_name: string;
  version: number;
  created_at: string;
  updated_at: string;
}

interface CountRow extends RowDataPacket {
  total: string;
}

const selectSuppliers =
  'SELECT id, supplier_name, version, created_at, updated_at FROM procurement_supplier';

@Injectable()
export class MysqlSupplierRepository extends SupplierRepository {
  list(filter: SupplierListFilter): Promise<SupplierPage> {
    const { keyword, page, pageSize } = filter;
    const where = keyword ? "WHERE supplier_name LIKE ? ESCAPE '!'" : '';
    const parameters = keyword ? [`%${keyword.replace(/[!%_]/g, '!$&')}%`] : [];

    return withTransaction(async (connection) => {
      const [[count]] = await connection.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM procurement_supplier ${where}`,
        parameters,
      );
      const total = Number(count.total);
      let items: Supplier[] = [];
      if (page <= Math.ceil(total / pageSize)) {
        const [rows] = await connection.execute<SupplierRow[]>(
          `${selectSuppliers} ${where} ORDER BY supplier_name, id LIMIT ? OFFSET ?`,
          [...parameters, pageSize, (page - 1) * pageSize],
        );
        items = rows.map(mapSupplier);
      }
      return { items, total, page, pageSize };
    });
  }

  create(supplierName: string, actorId: string): Promise<SavedSupplier> {
    return withTransaction(async (connection) => {
      await writeSupplier(
        connection,
        'INSERT INTO procurement_supplier (supplier_name) VALUES (?)',
        [supplierName],
      );
      const [[row]] = await connection.execute<SupplierRow[]>(
        `${selectSuppliers} WHERE id = LAST_INSERT_ID()`,
      );
      const after = mapSupplier(row);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'supplier.create',
        targetId: after.id,
        before: null,
        after,
      });
      return { id: after.id, supplierName: after.supplierName };
    });
  }

  update(id: string, command: UpdateSupplierCommand, actorId: string): Promise<SavedSupplier> {
    return withTransaction(async (connection) => {
      const before = await readSupplierById(connection, id, true);
      if (before.version !== command.version) throw versionConflictError();

      const result = await writeSupplier(
        connection,
        `UPDATE procurement_supplier SET supplier_name = ?, version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [command.supplierName, id, command.version],
      );
      if (result.affectedRows !== 1) throw versionConflictError();

      const after = await readSupplierById(connection, id, false);
      await writeTransactionalAudit(connection, {
        actorId,
        action: 'supplier.update',
        targetId: id,
        before,
        after,
      });
      return { id: after.id, supplierName: after.supplierName };
    });
  }
}

async function readSupplierById(
  connection: PoolConnection,
  id: string,
  lock: boolean,
): Promise<Supplier> {
  const [[row]] = await connection.execute<SupplierRow[]>(
    `${selectSuppliers} WHERE id = CAST(? AS UNSIGNED)${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!row) throw new BusinessRuleError('not-found', supplierErrorCodes.notFound, '供应商不存在');
  return mapSupplier(row);
}

async function writeSupplier(
  connection: PoolConnection,
  statement: string,
  parameters: (string | number)[],
): Promise<ResultSetHeader> {
  try {
    const [result] = await connection.execute<ResultSetHeader>(statement, parameters);
    return result;
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ER_DUP_ENTRY'
    ) {
      throw new BusinessRuleError(
        'conflict',
        supplierErrorCodes.nameTaken,
        '供应商名称已存在，请使用其他名称',
      );
    }
    throw error;
  }
}

function versionConflictError(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    supplierErrorCodes.concurrentModification,
    '供应商已被修改，请刷新后核对最新版本',
  );
}

function mapSupplier(row: SupplierRow): Supplier {
  return {
    id: String(row.id),
    supplierName: row.supplier_name,
    version: row.version,
    createdAt: row.created_at.replace(' ', 'T') + '+08:00',
    updatedAt: row.updated_at.replace(' ', 'T') + '+08:00',
  };
}
