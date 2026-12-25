import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type {
  CurrentIncomingInspectionReport,
  IncomingInspectionReportPage,
  IncomingInspectionReportRepository,
} from '../application/incoming-inspection-reports.js';
import {
  readInspectionDetails,
  readInspectionHeader,
  type IncomingInspectionMethod,
  type IncomingInspectionReport,
  type IncomingInspectionReportSummary,
  type NewIncomingInspectionReport,
} from '../domain/incoming-inspection-report.js';

interface ReportSummaryRow extends RowDataPacket {
  id: string;
  receipt_line_id: string;
  previous_record_id: string | null;
  report_no: string;
  inspection_method: IncomingInspectionMethod;
  qualified_quantity: number;
  unqualified_quantity: number;
  inspected_at: string;
  created_by: string;
  created_at: string;
}

interface ReportRow extends ReportSummaryRow {
  header_snapshot: unknown;
  expires_on: string | null;
  result_note: string | null;
  correction_reason: string | null;
  inspection_details: unknown;
}

interface ReportIdentityRow extends RowDataPacket {
  id: string;
  report_no: string;
}

const summaryFields = `
  CAST(id AS CHAR) AS id, CAST(receipt_line_id AS CHAR) AS receipt_line_id,
  CAST(previous_record_id AS CHAR) AS previous_record_id, report_no, inspection_method,
  qualified_quantity, unqualified_quantity, inspected_at, CAST(created_by AS CHAR) AS created_by,
  created_at
`;

function reportSummary(row: ReportSummaryRow): IncomingInspectionReportSummary {
  return {
    id: row.id,
    receiptLineId: row.receipt_line_id,
    previousRecordId: row.previous_record_id,
    reportNo: row.report_no,
    inspectionMethod: row.inspection_method,
    qualifiedQuantity: row.qualified_quantity,
    unqualifiedQuantity: row.unqualified_quantity,
    inspectedQuantity: row.qualified_quantity + row.unqualified_quantity,
    inspectedAt: beijingWallDateTimeToISOString(row.inspected_at),
    createdBy: row.created_by,
    createdAt: beijingWallDateTimeToISOString(row.created_at),
  };
}

export class MysqlIncomingInspectionReports implements IncomingInspectionReportRepository {
  async insert(record: NewIncomingInspectionReport): Promise<string> {
    return withActiveConnection(getPool(), async (db) => {
      if ('getConnection' in db) {
        throw new Error('保存来料报告需要已锁定到货来源的事务');
      }
      // 当日报告按相同顺序取得编号锁，再锁定报告范围。
      const reportNo = await allocateBusinessNumber(db, 'incoming_inspection_report');
      // 到货场景已锁定主单与行。锁定读可以看见等待来源锁期间已提交的报告。
      const [[current]] = await db.execute<ReportIdentityRow[]>(
        `SELECT CAST(id AS CHAR) AS id, report_no
         FROM quality_incoming_inspection_report
         WHERE receipt_line_id = CAST(? AS UNSIGNED)
         ORDER BY created_at DESC, quality_incoming_inspection_report.id DESC LIMIT 1 FOR UPDATE`,
        [record.receiptLineId],
      );
      if ((current?.id ?? null) !== record.previousRecordId) {
        throw new BusinessRuleError(
          'conflict',
          'CONCURRENT_MODIFICATION',
          '当前报告已变化，请刷新报告历史并核对后再修订。',
        );
      }
      await db.execute(
        `INSERT INTO quality_incoming_inspection_report
          (report_no, receipt_line_id, previous_record_id, correction_reason, inspection_method,
           qualified_quantity, unqualified_quantity, inspected_at, expires_on, result_note,
           inspection_details, header_snapshot, created_by)
         VALUES (?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, ?, ?, ?,
                 CAST(? AS UNSIGNED))`,
        [
          reportNo,
          record.receiptLineId,
          record.previousRecordId,
          record.correctionReason,
          record.inspectionMethod,
          record.qualifiedQuantity,
          record.unqualifiedQuantity,
          record.inspectedAt.slice(0, 23).replace('T', ' '),
          record.expiresOn,
          record.resultNote,
          JSON.stringify(record.inspectionDetails),
          JSON.stringify(record.header),
          record.createdBy,
        ],
      );
      const [[saved]] = await db.execute<(RowDataPacket & { id: string })[]>(
        'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
      );
      if (!isDatabaseId(saved?.id)) throw new Error('未能读取已保存的来料报告 ID');
      await writeTransactionalAudit(db, {
        actorId: record.createdBy,
        action: current
          ? 'quality.incoming_inspection.revise'
          : 'quality.incoming_inspection.create',
        targetId: saved.id,
        before: current ? { id: current.id, reportNo: current.report_no } : null,
        after: {
          reportNo,
          receiptLineId: record.receiptLineId,
          previousRecordId: record.previousRecordId,
        },
      });
      return saved.id;
    });
  }

  async readById(id: string): Promise<IncomingInspectionReport> {
    const [[row]] = await getPool().execute<ReportRow[]>(
      `SELECT ${summaryFields}, header_snapshot, expires_on, result_note,
              correction_reason, inspection_details
       FROM quality_incoming_inspection_report WHERE id = CAST(? AS UNSIGNED)`,
      [id],
    );
    if (!row)
      throw new BusinessRuleError('not-found', 'INSPECTION_REPORT_NOT_FOUND', '来料报告不存在。');
    return {
      ...reportSummary(row),
      header: readInspectionHeader(row.header_snapshot),
      expiresOn: row.expires_on,
      resultNote: row.result_note,
      correctionReason: row.correction_reason,
      inspectionDetails: readInspectionDetails(row.inspection_details, 'saved'),
    };
  }

  async listByReceiptLine(
    receiptLineId: string,
    page: number,
    pageSize: number,
  ): Promise<IncomingInspectionReportPage> {
    return withTransaction(async (db) => {
      const [[count]] = await db.execute<(RowDataPacket & { total: number | string })[]>(
        `SELECT COUNT(*) AS total FROM quality_incoming_inspection_report
         WHERE receipt_line_id = CAST(? AS UNSIGNED)`,
        [receiptLineId],
      );
      const total = Number(count?.total ?? 0);
      const [[current]] = await db.execute<(RowDataPacket & { id: string })[]>(
        `SELECT CAST(id AS CHAR) AS id FROM quality_incoming_inspection_report
         WHERE receipt_line_id = CAST(? AS UNSIGNED)
         ORDER BY created_at DESC, quality_incoming_inspection_report.id DESC LIMIT 1`,
        [receiptLineId],
      );
      const offset = (page - 1) * pageSize;
      const [rows] =
        offset < total
          ? await db.execute<ReportSummaryRow[]>(
              `SELECT ${summaryFields} FROM quality_incoming_inspection_report
             WHERE receipt_line_id = CAST(? AS UNSIGNED)
             ORDER BY created_at DESC, quality_incoming_inspection_report.id DESC LIMIT ? OFFSET ?`,
              [receiptLineId, pageSize, offset],
            )
          : [[]];
      return {
        items: rows.map(reportSummary),
        total,
        page,
        pageSize,
        currentReportId: current?.id ?? null,
      };
    });
  }

  async findReportedLines(receiptLineIds: readonly string[]): Promise<Set<string>> {
    if (!receiptLineIds.length) return new Set();
    const placeholders = receiptLineIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    const [rows] = await getPool().execute<(RowDataPacket & { lineId: string })[]>(
      `SELECT DISTINCT CAST(receipt_line_id AS CHAR) AS lineId
       FROM quality_incoming_inspection_report WHERE receipt_line_id IN (${placeholders})`,
      [...receiptLineIds],
    );
    return new Set(rows.map((row) => row.lineId));
  }

  async readCurrentByReceiptLines(
    receiptLineIds: readonly string[],
  ): Promise<Map<string, CurrentIncomingInspectionReport>> {
    if (!receiptLineIds.length) return new Map();
    const placeholders = receiptLineIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    const [rows] = await getPool().execute<
      (ReportSummaryRow & { report_count: number | string })[]
    >(
      `WITH ranked AS (
         SELECT id, receipt_line_id, previous_record_id, report_no, inspection_method,
                qualified_quantity, unqualified_quantity, inspected_at, created_by, created_at,
                ROW_NUMBER() OVER (PARTITION BY receipt_line_id ORDER BY created_at DESC, id DESC) AS rank_in_line,
                COUNT(*) OVER (PARTITION BY receipt_line_id) AS report_count
         FROM quality_incoming_inspection_report
         WHERE receipt_line_id IN (${placeholders})
       )
       SELECT ${summaryFields}, report_count FROM ranked WHERE rank_in_line = 1`,
      [...receiptLineIds],
    );
    return new Map(
      rows.map((row) => [
        row.receipt_line_id,
        { report: reportSummary(row), reportCount: Number(row.report_count) },
      ]),
    );
  }
}
