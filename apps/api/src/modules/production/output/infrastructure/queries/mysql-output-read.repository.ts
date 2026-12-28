import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import { IdentityService } from '../../../../identity/public.js';
import { readOutputInbounds } from '../../../../inventory/public.js';
import type {
  WorkOrderFinalOutput,
  WorkOrderPagination,
} from '../../../application/ports/work-order.repository.js';
import {
  OutputReadRepository,
  type OutputOwner,
  type OutputReceiptFilter,
  type OutputScope,
  type ProductionOutputPage,
  type ProductionOutputRecord,
} from '../../application/output-read.repository.js';

interface OutputTotalsRow extends RowDataPacket {
  ownerId: string;
  available: string;
  received: string;
  outputCount: string;
  tasks: string | number;
}

type OutputRow = RowDataPacket &
  Pick<
    ProductionOutputRecord,
    | 'id'
    | 'taskId'
    | 'taskNo'
    | 'cardId'
    | 'cardNo'
    | 'remark'
    | 'productId'
    | 'productCode'
    | 'productName'
    | 'unit'
    | 'quantity'
    | 'version'
    | 'status'
    | 'confirmedBy'
    | 'confirmedAt'
    | 'revokedBy'
    | 'revokedAt'
    | 'revokeReason'
  >;

const outputFrom = 'FROM production_output o JOIN production_task t ON t.id = o.task_id';
const currentOutput = "o.status = 'confirmed' AND o.product_id = t.product_id AND o.unit = t.unit";
const ownerColumn = { task: 'o.task_id', workOrder: 't.work_order_id' };

function summary(owner: OutputOwner, row?: OutputTotalsRow): WorkOrderFinalOutput {
  const availableQuantity = Number(row?.available ?? 0);
  const inboundQuantity = Number(row?.received ?? 0);
  return {
    availableQuantity,
    inboundQuantity,
    pendingInboundQuantity: availableQuantity - inboundQuantity,
    plannedShortfallQuantity: row ? owner.plannedQuantity - availableQuantity : null,
    finalizedBatchCount: Number(row?.tasks ?? 0),
    confirmedOutputCount: Number(row?.outputCount ?? 0),
  };
}

@Injectable()
export class MysqlOutputReadRepository extends OutputReadRepository {
  constructor(private readonly identity: IdentityService) {
    super();
  }

  async summaries(scope: OutputScope, owners: readonly OutputOwner[]) {
    if (!owners.length) return new Map<string, WorkOrderFinalOutput>();
    const ownerId = ownerColumn[scope];
    // 按任务分组时，每个有产出的分组都只包含一个任务。
    const taskCount = scope === 'task' ? '1' : 'COUNT(DISTINCT o.task_id)';
    // 已更正产品的历史产出仍在明细里。汇总只相加同一产品、同一单位的有效产出。
    const [rows] = await withTransaction((db) =>
      db.execute<OutputTotalsRow[]>(
        `SELECT CAST(${ownerId} AS CHAR) AS ownerId, SUM(o.quantity) AS available,
          SUM(IF(d.production_output_id IS NULL, 0, o.quantity)) AS received,
          COUNT(*) AS outputCount, ${taskCount} AS tasks
        ${outputFrom}
        LEFT JOIN inbound_detail d ON d.production_output_id = o.id
        WHERE ${ownerId} IN (${owners.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
          AND ${currentOutput}
        GROUP BY ${ownerId}`,
        owners.map((owner) => owner.id),
      ),
    );
    const totals = new Map(rows.map((row) => [row.ownerId, row]));
    return new Map(owners.map((owner) => [owner.id, summary(owner, totals.get(owner.id))]));
  }

  list(
    scope: OutputScope,
    owner: OutputOwner,
    page: WorkOrderPagination,
    receipt?: OutputReceiptFilter,
  ): Promise<ProductionOutputPage> {
    return withTransaction(async (db) => {
      // 任务详情保留全部历史。生产汇总只核对计入当前累计产出的记录。
      let source = `${outputFrom} WHERE ${ownerColumn[scope]} = CAST(? AS UNSIGNED)`;
      if (receipt) source += ` AND ${currentOutput}`;
      if (receipt === 'received' || receipt === 'pending') {
        source += ` AND ${receipt === 'pending' ? 'NOT ' : ''}EXISTS (
          SELECT 1 FROM inbound_detail d WHERE d.production_output_id = o.id)`;
      }
      const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
        `SELECT COUNT(*) AS total ${source}`,
        [owner.id],
      );
      const total = Number(count.total);
      const finalOutput =
        total || receipt ? (await this.summaries(scope, [owner])).get(owner.id)! : summary(owner);
      if (page.page > Math.ceil(total / page.pageSize))
        return { ...page, total, finalOutput, items: [] };
      const [rows] = await db.query<OutputRow[]>(
        `SELECT o.id, o.task_id AS taskId, t.task_no AS taskNo, o.card_id AS cardId, o.card_no AS cardNo, o.remark,
          o.product_id AS productId, o.product_code AS productCode, o.product_name AS productName,
          o.unit, o.quantity, o.version, o.status, o.confirmed_by AS confirmedBy, o.confirmed_at AS confirmedAt,
          o.revoked_by AS revokedBy, o.revoked_at AS revokedAt, o.revoke_reason AS revokeReason
         ${source} ORDER BY o.confirmed_at DESC, o.id DESC LIMIT ? OFFSET ?`,
        [owner.id, page.pageSize, (page.page - 1) * page.pageSize],
      );
      const receipts = await readOutputInbounds(rows.map(({ id }) => id));
      const users = await this.identity.findUserOptions(
        rows.flatMap((row) =>
          row.revokedBy ? [row.confirmedBy, row.revokedBy] : [row.confirmedBy],
        ),
      );
      const items = rows.map((row): ProductionOutputRecord => {
        const receipt = receipts.get(row.id);
        return {
          ...row,
          confirmedAt: beijingWallDateTimeToISOString(row.confirmedAt),
          confirmedByName: users.get(row.confirmedBy)?.displayName ?? null,
          revokedAt: row.revokedAt ? beijingWallDateTimeToISOString(row.revokedAt) : null,
          revokedByName: row.revokedBy ? (users.get(row.revokedBy)?.displayName ?? null) : null,
          inboundOrderId: receipt?.orderId ?? null,
          inboundOrderNo: receipt?.orderNo ?? null,
          batchId: receipt?.batchId ?? null,
          batchCode: receipt?.batchCode ?? null,
          inboundAt: receipt?.confirmedAt ?? null,
        };
      });
      return { ...page, total, finalOutput, items };
    });
  }
}
