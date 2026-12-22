import { trackingReportCorrectionHours } from '@mes/contracts/production';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import type { TrackingPersonnelDirectory } from '../../../../identity/public.js';
import type { CorrectTrackingReportInput } from '../application/tracking.repository.js';
import {
  correctedTrackingQuantity,
  trackingStateConflict,
  trackingVisitAuditActions,
  type TrackingReport,
} from '../domain/tracking.js';
import { trackingReportCorrectionSql } from './mysql-tracking-query.js';

type LockedReport = RowDataPacket &
  Pick<
    TrackingReport,
    | 'visitId'
    | 'cardId'
    | 'completionKind'
    | 'operatorId'
    | 'operatorCode'
    | 'operatorName'
    | 'inputQuantity'
    | 'scrapQuantity'
    | 'adjustmentQuantity'
    | 'reportedQuantity'
  >;

interface Person {
  id: string;
  code: string;
  name: string;
}

type Quantities = Pick<TrackingReport, 'inputQuantity' | 'scrapQuantity' | 'adjustmentQuantity'>;

// 两个入口都已按任务、追踪卡顺序加锁并核对卡版本，外层办理完成后统一更新版本。
async function lockCompletedReport(
  db: PoolConnection,
  cardId: string,
  visitId: string,
): Promise<LockedReport> {
  const [[report]] = await db.execute<(LockedReport & { canCorrect: number })[]>(
    `SELECT v.id AS visitId, v.card_id AS cardId, v.completion_kind AS completionKind,
            r.operator_id AS operatorId, r.operator_code AS operatorCode, r.operator_name AS operatorName,
            r.input_quantity AS inputQuantity, r.scrap_quantity AS scrapQuantity,
            r.adjustment_quantity AS adjustmentQuantity, r.reported_quantity AS reportedQuantity,
            (${trackingReportCorrectionSql}) AS canCorrect
       FROM production_tracking_visit v JOIN production_work_report r ON r.visit_id = v.id
      WHERE v.id = CAST(? AS UNSIGNED) AND v.card_id = CAST(? AS UNSIGNED)
        AND r.report_type = 'tracking' AND r.completed_at IS NOT NULL FOR UPDATE`,
    [visitId, cardId],
  );
  if (!report) throw trackingStateConflict('只能更正已完成的报工，请刷新后核对。');
  if (!Number(report.canCorrect)) throw correctionExpired();
  return report;
}

function correctionExpired() {
  return trackingStateConflict(
    `该工序已完工满 ${trackingReportCorrectionHours} 小时，只能查看报工记录。`,
  );
}

function currentOperator(report: LockedReport): Person {
  if (!report.operatorId || report.operatorCode === null || report.operatorName === null) {
    throw trackingStateConflict('这笔报工缺少操作员，请先更正操作员。');
  }
  return { id: report.operatorId, code: report.operatorCode, name: report.operatorName };
}

export async function correctConfirmedReport(
  db: PoolConnection,
  personnel: TrackingPersonnelDirectory,
  cardId: string,
  visitId: string,
  input: CorrectTrackingReportInput,
  actorId: string,
): Promise<void> {
  const report = await lockCompletedReport(db, cardId, visitId);
  const quantitiesChanged =
    report.inputQuantity !== input.inputQuantity ||
    report.adjustmentQuantity !== input.adjustmentQuantity ||
    report.scrapQuantity !== input.scrapQuantity;
  if (quantitiesChanged && report.completionKind === 'scrapped') {
    throw trackingStateConflict('整盘报废的报工只能更正操作员。报废量有误时，请从原报废记录更正。');
  }
  if (!quantitiesChanged && input.operatorId === report.operatorId) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '请修改操作员、投入量、报废量或复点增减。',
    );
  }
  const leader = await personnel.requireActive(input.personnelId, db, 'leader');
  const operator =
    input.operatorId === report.operatorId
      ? currentOperator(report)
      : await personnel.requireActive(input.operatorId, db);
  await saveCorrection(db, report, input, {
    leader,
    operator,
    actorId,
    reason: input.reason,
    quantitiesChanged,
  });
}

export async function correctReportWithScrap(
  db: PoolConnection,
  cardId: string,
  visitId: string,
  scrapQuantity: number,
  leader: Person,
  actorId: string,
  reason: string,
): Promise<{
  previousReportedQuantity: number;
  reportedQuantity: number;
  previousScrapQuantity: number;
  scrapQuantity: number;
}> {
  const report = await lockCompletedReport(db, cardId, visitId);
  if (report.completionKind !== 'reported') {
    throw trackingStateConflict('只有已确认报工的工序可以同时更正报工记录。');
  }
  // 采用更正后的本站报废合计，防止已手工更正的报工重复扣减。
  const reportedQuantity =
    scrapQuantity === report.scrapQuantity
      ? report.reportedQuantity
      : await saveCorrection(
          db,
          report,
          { ...report, scrapQuantity },
          {
            leader,
            operator: currentOperator(report),
            actorId,
            reason,
            quantitiesChanged: false,
          },
        );
  return {
    previousReportedQuantity: report.reportedQuantity,
    reportedQuantity,
    previousScrapQuantity: report.scrapQuantity,
    scrapQuantity,
  };
}

async function saveCorrection(
  db: PoolConnection,
  report: LockedReport,
  { inputQuantity, scrapQuantity, adjustmentQuantity }: Quantities,
  {
    operator,
    leader,
    actorId,
    reason,
    quantitiesChanged,
  }: {
    operator: Person;
    leader: Person;
    actorId: string;
    reason: string;
    quantitiesChanged: boolean;
  },
): Promise<number> {
  const reportedQuantity = correctedTrackingQuantity({
    inputQuantity,
    scrapQuantity,
    adjustmentQuantity,
  });
  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE production_tracking_visit v JOIN production_work_report r ON r.visit_id = v.id
        SET v.operator_id = ?, v.operator_code = ?, v.operator_name = ?,
            r.operator_id = ?, r.operator_code = ?, r.operator_name = ?,
            r.input_quantity = ?, r.scrap_quantity = ?, r.adjustment_quantity = ?
      WHERE v.id = CAST(? AS UNSIGNED) AND ${trackingReportCorrectionSql}`,
    [
      operator.id,
      operator.code,
      operator.name,
      operator.id,
      operator.code,
      operator.name,
      inputQuantity,
      scrapQuantity,
      adjustmentQuantity,
      report.visitId,
    ],
  );
  if (updated.affectedRows === 0) throw correctionExpired();
  await writeTransactionalAudit(db, {
    actorId,
    action: trackingVisitAuditActions.correctReport,
    targetId: report.visitId,
    before: {
      operatorId: report.operatorId,
      operatorCode: report.operatorCode,
      operatorName: report.operatorName,
      inputQuantity: report.inputQuantity,
      scrapQuantity: report.scrapQuantity,
      adjustmentQuantity: report.adjustmentQuantity,
      reportedQuantity: report.reportedQuantity,
    },
    after: {
      cardId: report.cardId,
      operatorId: operator.id,
      operatorCode: operator.code,
      operatorName: operator.name,
      inputQuantity,
      scrapQuantity,
      adjustmentQuantity,
      reportedQuantity,
      // 仅标记组长从报工历史独立更正过数量，供更正报废时提示核对。
      quantitiesChanged,
      personnelId: leader.id,
      personnelCode: leader.code,
      personnelName: leader.name,
      reason,
    },
  });
  return reportedQuantity;
}
