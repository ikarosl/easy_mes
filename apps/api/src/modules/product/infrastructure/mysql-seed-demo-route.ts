import type { RowDataPacket } from 'mysql2/promise';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import {
  CatalogDemoSeedError,
  insertDemoRecord,
  type ReadDemoActorId,
  withCatalogDemoTransaction,
} from './mysql-seed-demo-catalog.js';

const routeCode = 'DEMO-ASSEMBLY';
const routeAction = 'product.demo.route.initialize';
const steps = [
  { code: 'DEMO-ASSEMBLE', name: '演示装配' },
  { code: 'DEMO-INSPECT', name: '演示终检' },
];

export function seedDemoRoute(readActorId: ReadDemoActorId): Promise<boolean> {
  return withCatalogDemoTransaction('easy-mes-route-demo:', async (connection) => {
    const targets = await readSystemInitializationTargets(connection, routeAction);
    if (targets.length > 1)
      throw new CatalogDemoSeedError('演示路线初始化记录重复，请核对操作日志。');
    if (targets.length) {
      const [rows] = await connection.execute<RowDataPacket[]>(
        'SELECT id FROM process_routes WHERE id = ? AND is_deleted = 0',
        [targets[0]],
      );
      if (!rows.length) throw new CatalogDemoSeedError('演示路线的初始化记录仍在，请核对原路线。');
      return false;
    }
    const actorId = await readActorId(connection);
    if (!actorId) throw new CatalogDemoSeedError('请先初始化并启用初始管理员。');
    const routeId = await insertDemoRecord(
      connection,
      routeAction,
      routeCode,
      `INSERT INTO process_routes (route_code, route_name, status, created_by, updated_by)
       VALUES (?, '演示装配路线', 'enabled', ?, ?)`,
      [routeCode, actorId, actorId],
    );
    for (const [index, { code, name }] of steps.entries()) {
      const stepId = await insertDemoRecord(
        connection,
        'product.demo.process-step.initialize',
        code,
        'INSERT INTO process_steps (step_code, step_name, created_by, updated_by) VALUES (?, ?, ?, ?)',
        [code, name, actorId, actorId],
      );
      await connection.execute(
        `INSERT INTO process_route_steps
          (route_id, process_step_id, step_order, step_code_snapshot, step_name_snapshot, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [routeId, stepId, index + 1, code, name, actorId, actorId],
      );
    }
    return true;
  });
}
