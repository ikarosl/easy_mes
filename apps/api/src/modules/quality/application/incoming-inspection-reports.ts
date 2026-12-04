import { Injectable } from '@nestjs/common';
import {
  normalizeIncomingInspectionReport,
  type IncomingInspectionHeader,
  type IncomingInspectionReport,
  type IncomingInspectionReportInput,
  type IncomingInspectionReportSummary,
  type NewIncomingInspectionReport,
} from '../domain/incoming-inspection-report.js';

export interface IncomingInspectionReportPage {
  items: IncomingInspectionReportSummary[];
  total: number;
  page: number;
  pageSize: number;
  currentReportId: string | null;
}

export interface CurrentIncomingInspectionReport {
  report: IncomingInspectionReportSummary;
  reportCount: number;
}

export abstract class IncomingInspectionReportRepository {
  abstract insert(record: NewIncomingInspectionReport): Promise<string>;
  abstract readById(id: string): Promise<IncomingInspectionReport>;
  abstract listByReceiptLine(
    receiptLineId: string,
    page: number,
    pageSize: number,
  ): Promise<IncomingInspectionReportPage>;
  abstract findReportedLines(receiptLineIds: readonly string[]): Promise<Set<string>>;
  abstract readCurrentByReceiptLines(
    receiptLineIds: readonly string[],
  ): Promise<Map<string, CurrentIncomingInspectionReport>>;
}

@Injectable()
export class IncomingInspectionReports {
  constructor(private readonly reports: IncomingInspectionReportRepository) {}

  /** 由采购在锁定有效到货单及到货行的事务中调用。 */
  save(
    receiptLineId: string,
    header: IncomingInspectionHeader,
    input: IncomingInspectionReportInput,
    actorId: string,
  ): Promise<string> {
    return this.reports.insert(
      normalizeIncomingInspectionReport(receiptLineId, header, input, actorId),
    );
  }

  readById(id: string): Promise<IncomingInspectionReport> {
    return this.reports.readById(id);
  }

  listByReceiptLine(
    receiptLineId: string,
    { page = 1, pageSize = 10 }: { page?: number; pageSize?: number },
  ): Promise<IncomingInspectionReportPage> {
    return this.reports.listByReceiptLine(receiptLineId, page, pageSize);
  }

  findReportedLines(receiptLineIds: readonly string[]): Promise<Set<string>> {
    return this.reports.findReportedLines(receiptLineIds);
  }

  readCurrentByReceiptLines(
    receiptLineIds: readonly string[],
  ): Promise<Map<string, CurrentIncomingInspectionReport>> {
    return this.reports.readCurrentByReceiptLines(receiptLineIds);
  }
}
