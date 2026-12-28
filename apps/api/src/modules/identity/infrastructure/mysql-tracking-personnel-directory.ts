import { Injectable } from '@nestjs/common';
import { personnelCategoryLabels, type PersonnelCategory } from '@mes/contracts/personnel';
import { DatabaseError, getPool, withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  TrackingPersonnelDirectory,
  type PersonnelCreated,
  type PersonnelInput,
  type PersonnelItem,
  type PersonnelQuery,
  type PersonnelOption,
  type PersonnelOptionQuery,
} from '../application/tracking-personnel-directory.js';

type PersonnelRow = RowDataPacket & PersonnelItem;
const optionColumns = 'CAST(id AS CHAR) id, code, name, category';
const selectPersonnel = `SELECT ${optionColumns}, status, version FROM identity_personnel`;
const selectOptions = `SELECT ${optionColumns} FROM identity_personnel`;

@Injectable()
export class MysqlTrackingPersonnelDirectory extends TrackingPersonnelDirectory {
  list(query: PersonnelQuery) {
    return this.queryPage<PersonnelItem>(selectPersonnel, query);
  }
  options(query: PersonnelOptionQuery) {
    return this.queryPage<PersonnelOption>(selectOptions, { ...query, status: 'active' });
  }
  private async queryPage<T extends PersonnelOption>(
    select: string,
    {
      page = 1,
      pageSize = 10,
      keyword,
      category,
      status,
      ids,
    }: PersonnelQuery & PersonnelOptionQuery,
  ) {
    const conditions: string[] = [],
      params: string[] = [];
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
    if (ids) {
      conditions.push(`id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})`);
      params.push(...ids);
    }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
    const ordered = select + where + ' ORDER BY code,id';
    // 已知 ID 全部能放在第一页时，直接用返回的行数，不必另查总数。
    if (ids && page === 1 && ids.length <= pageSize) {
      const [items] = await getPool().execute<(RowDataPacket & T)[]>(ordered, params);
      return { items, total: items.length, page, pageSize };
    }
    return withTransaction(async (db) => {
      const [[count]] = await db.execute<RowDataPacket[]>(
        'SELECT COUNT(*) total FROM identity_personnel' + where,
        params,
      );
      const total = Number(count.total);
      const [items] =
        page > Math.ceil(total / pageSize)
          ? [[]]
          : await db.query<(RowDataPacket & T)[]>(ordered + ' LIMIT ? OFFSET ?', [
              ...params,
              pageSize,
              (page - 1) * pageSize,
            ]);
      return { items, total, page, pageSize };
    });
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
  create(input: PersonnelInput, actorId: string): Promise<PersonnelCreated> {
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
      return { id: after.id };
    });
  }
  update(
    id: string,
    input: Pick<PersonnelInput, 'name' | 'category' | 'status'> & { version: number },
    actorId: string,
  ): Promise<void> {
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
    });
  }
}
