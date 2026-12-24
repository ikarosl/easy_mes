import { Injectable } from '@nestjs/common';
import { personnelCategoryLabels, type PersonnelCategory } from '@mes/contracts/personnel';
import { DatabaseError, withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  TrackingPersonnelDirectory,
  type PersonnelInput,
  type PersonnelItem,
  type PersonnelQuery,
  type PersonnelOption,
} from '../application/tracking-personnel-directory.js';

type PersonnelRow = RowDataPacket & PersonnelItem;
const selectPersonnel =
  'SELECT CAST(id AS CHAR) id, code, name, category, status, version FROM identity_personnel';

@Injectable()
export class MysqlTrackingPersonnelDirectory extends TrackingPersonnelDirectory {
  list({ page = 1, pageSize = 10, ids, keyword, category, status }: PersonnelQuery) {
    const conditions: string[] = [],
      params: string[] = [];
    if (ids) {
      if (!ids.length) return Promise.resolve({ items: [], total: 0, page, pageSize });
      conditions.push(`id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})`);
      params.push(...ids);
    }
    if (keyword) {
      const pattern = '%' + keyword.replace(/[!_%]/g, '!$&') + '%';
      conditions.push("(code LIKE ? ESCAPE '!' OR name LIKE ? ESCAPE '!')");
      params.push(pattern, pattern);
    }
    if (category) {
      conditions.push('category=?');
      params.push(category);
    }
    if (status) {
      conditions.push('status=?');
      params.push(status);
    }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
    return withTransaction(async (db) => {
      if (ids && ids.length <= pageSize) {
        const [rows] = await db.execute<PersonnelRow[]>(
          selectPersonnel + where + ' ORDER BY code,id',
          params,
        );
        return { items: page === 1 ? rows : [], total: rows.length, page, pageSize };
      }
      const [[count]] = await db.execute<RowDataPacket[]>(
        'SELECT COUNT(*) total FROM identity_personnel' + where,
        params,
      );
      const total = Number(count.total);
      const [items] =
        page > Math.ceil(total / pageSize)
          ? [[]]
          : await db.query<PersonnelRow[]>(
              selectPersonnel + where + ' ORDER BY code,id LIMIT ? OFFSET ?',
              [...params, pageSize, (page - 1) * pageSize],
            );
      return { items, total, page, pageSize };
    });
  }
  async options(query: Omit<PersonnelQuery, 'status'>) {
    const page = await this.list({ ...query, status: 'active' });
    return {
      ...page,
      items: page.items.map(({ id, code, name, category }) => ({ id, code, name, category })),
    };
  }
  async requireActive(
    id: string,
    db: PoolConnection,
    category?: PersonnelCategory,
  ): Promise<PersonnelOption> {
    const [[row]] = await db.execute<PersonnelRow[]>(
      selectPersonnel + ' WHERE id=CAST(? AS UNSIGNED) FOR SHARE',
      [id],
    );
    if (row?.status !== 'active' || (category !== undefined && row.category !== category))
      throw new BusinessRuleError(
        'invalid-input',
        'PERSONNEL_UNAVAILABLE',
        category === undefined
          ? '登记人员已停用或不存在，请重新选择'
          : `请选择启用的${personnelCategoryLabels[category]}`,
      );
    return { id: row.id, code: row.code, name: row.name, category: row.category };
  }
  create(input: PersonnelInput, actorId: string) {
    return withTransaction(async (db) => {
      try {
        await db.execute(
          'INSERT INTO identity_personnel (code,name,category,status) VALUES (?,?,?,?)',
          [input.code, input.name, input.category, input.status],
        );
      } catch (error) {
        if (error instanceof DatabaseError && error.code === 'ER_DUP_ENTRY')
          throw new BusinessRuleError('conflict', 'PERSONNEL_CODE_TAKEN', '人员编号已存在');
        throw error;
      }
      const [[after]] = await db.execute<PersonnelRow[]>(
        selectPersonnel + ' WHERE id=LAST_INSERT_ID()',
      );
      await writeTransactionalAudit(db, {
        actorId,
        action: 'personnel.create',
        targetId: after.id,
        before: null,
        after,
      });
      return after;
    });
  }
  update(
    id: string,
    input: Pick<PersonnelInput, 'name' | 'category' | 'status'> & { version: number },
    actorId: string,
  ) {
    return withTransaction(async (db) => {
      const [[before]] = await db.execute<PersonnelRow[]>(
        selectPersonnel + ' WHERE id=CAST(? AS UNSIGNED) FOR UPDATE',
        [id],
      );
      if (!before)
        throw new BusinessRuleError('not-found', 'PERSONNEL_NOT_FOUND', '现场人员不存在');
      if (before.version !== input.version)
        throw new BusinessRuleError(
          'conflict',
          'CONCURRENT_MODIFICATION',
          '现场人员资料已变更，请刷新后重试',
        );
      await db.execute(
        'UPDATE identity_personnel SET name=?,category=?,status=?,version=version+1 WHERE id=CAST(? AS UNSIGNED)',
        [input.name, input.category, input.status, id],
      );
      const after = {
        ...before,
        name: input.name,
        category: input.category,
        status: input.status,
        version: input.version + 1,
      };
      await writeTransactionalAudit(db, {
        actorId,
        action: 'personnel.update',
        targetId: id,
        before,
        after,
      });
      return after;
    });
  }
}
