import { withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { ProductBomService } from '../../../product/public.js';
import type { WorkOrderCreateContext } from '../../application/ports/work-order.repository.js';
import { workOrderVersionMax } from '../../domain/work-order.js';
import {
  readWorkOrder,
  workOrderVersionConflict,
} from '../../infrastructure/mysql-work-order.repository.js';
import {
  WorkOrderBomRepository,
  type WorkOrderBomState,
} from '../application/work-order-bom.repository.js';
import type {
  UpdateWorkOrderBom,
  WorkOrderBomSnapshotLine,
  WorkOrderBomUpdateResult,
} from '../domain/work-order-bom.js';

@Injectable()
export class MysqlWorkOrderBomRepository extends WorkOrderBomRepository {
  constructor(private readonly productBom: ProductBomService) {
    super();
  }

  read<TResult>(
    id: string,
    project: (current: WorkOrderBomState) => Promise<TResult>,
  ): Promise<TResult> {
    return withTransaction(async (connection) => {
      const order = await readWorkOrder(connection, id);
      const lines = await readLines(connection, id);
      return project({ order, lines });
    });
  }

  update(
    id: string,
    input: UpdateWorkOrderBom,
    context: WorkOrderCreateContext,
    prepare: (current: WorkOrderBomState) => Promise<WorkOrderBomSnapshotLine[]>,
  ): Promise<WorkOrderBomUpdateResult> {
    return executeIdempotently(
      {
        ...context,
        scope: 'production.work-order.bom.update.v1',
        input: { id, ...input },
        decodeResult: decodeUpdateResult,
      },
      () =>
        withTransaction(async (connection) => {
          const order = await readWorkOrder(connection, id, true);
          if (order.version !== input.version) throw workOrderVersionConflict();
          // 所有选版写入先锁工单。整份清单读同一事务视图，避免锁空清单的索引间隙。
          const before = await readLines(connection, id);
          const after = await prepare({ order, lines: before });
          await saveLines(connection, id, after);
          const [updated] = await connection.execute<ResultSetHeader>(
            `UPDATE production_work_order SET version = version + 1
           WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
            [id, input.version],
          );
          if (updated.affectedRows !== 1) throw workOrderVersionConflict();

          const version = order.version + 1;
          const variants = await this.productBom.getBomMaterialVariants(
            [...before, ...after].map((line) => line.materialVariantId),
          );
          const byId = new Map(variants.map((item) => [item.materialVariantId, item]));
          const describe = (line: WorkOrderBomSnapshotLine) => {
            const variant = byId.get(line.materialVariantId);
            if (!variant) throw new Error('找不到工单选版记录对应的物料版本');
            return { ...line, materialCode: variant.materialCode, variantCode: variant.variantCode };
          };
          await writeTransactionalAudit(connection, {
            actorId: context.actorId,
            action: 'work-order.bom.update',
            targetId: id,
            before: { version: order.version, lines: before.map(describe) },
            after: { version, lines: after.map(describe) },
          });
          return { workOrderId: id, version };
        }),
    );
  }
}

async function readLines(
  connection: PoolConnection,
  id: string,
): Promise<WorkOrderBomSnapshotLine[]> {
  const [rows] = await connection.execute<(RowDataPacket & WorkOrderBomSnapshotLine)[]>(
    `SELECT CAST(material_id AS CHAR) AS materialId,
       CAST(material_variant_id AS CHAR) AS materialVariantId, quantity_per_unit AS quantityPerUnit
     FROM production_work_order_bom_line
     WHERE work_order_id = CAST(? AS UNSIGNED) ORDER BY material_id`,
    [id],
  );
  return rows.map(({ materialId, materialVariantId, quantityPerUnit }) => ({
    materialId,
    materialVariantId,
    quantityPerUnit,
  }));
}

async function saveLines(
  connection: PoolConnection,
  id: string,
  lines: WorkOrderBomSnapshotLine[],
): Promise<void> {
  await connection.query(
    `INSERT INTO production_work_order_bom_line
       (work_order_id, material_id, material_variant_id, quantity_per_unit)
     VALUES ? AS incoming
     ON DUPLICATE KEY UPDATE material_variant_id = incoming.material_variant_id`,
    [
      lines.map(({ materialId, materialVariantId, quantityPerUnit }) => [
        id,
        materialId,
        materialVariantId,
        quantityPerUnit,
      ]),
    ],
  );
}

function decodeUpdateResult(value: unknown): WorkOrderBomUpdateResult {
  if (
    value === null ||
    typeof value !== 'object' ||
    !('workOrderId' in value) ||
    !isDatabaseId(value.workOrderId) ||
    !('version' in value) ||
    typeof value.version !== 'number' ||
    !Number.isInteger(value.version) ||
    value.version < 1 ||
    value.version > workOrderVersionMax
  ) {
    throw new Error('工单 BOM 保存结果格式无效');
  }
  return { workOrderId: value.workOrderId, version: value.version };
}
