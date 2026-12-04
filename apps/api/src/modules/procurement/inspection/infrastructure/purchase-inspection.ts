import { Injectable } from '@nestjs/common';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import {
  IncomingInspectionReports,
  type IncomingInspectionReportInput,
} from '../../../quality/public.js';
import { documentCommand } from '../../application/document-command.js';
import {
  listReceiptInspectionLines,
  listReceiptInspectionSources,
  lockValidReceiptLine,
  readReceiptInspectionSource,
  type ReceiptInspectionSource,
} from '../../receipts/public.js';

function inspectionSource(line: ReceiptInspectionSource) {
  const {
    receiptId,
    receiptLineId,
    receiptNo,
    purchaseNo,
    supplierName,
    receivedQuantity,
    materialName,
    materialCode,
    variantCode,
    unit,
    receivedAt,
    isVoided,
    voidReason,
  } = line;
  return {
    receiptId,
    receiptLineId,
    receiptNo,
    purchaseNo,
    supplierName,
    receivedQuantity,
    materialName,
    materialCode,
    variantCode,
    unit,
    receivedAt,
    isVoided,
    voidReason,
  };
}

@Injectable()
export class PurchaseInspection {
  constructor(private readonly reports: IncomingInspectionReports) {}

  listReceipts(query: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    receiptNo?: string;
    voided?: boolean;
  }) {
    return listReceiptInspectionSources(query);
  }

  async listReceiptLines(receiptId: string) {
    const lines = await listReceiptInspectionLines(receiptId);
    return this.presentLines(lines);
  }

  async readReceiptLine(receiptLineId: string) {
    const line = await readReceiptInspectionSource(receiptLineId);
    const current = (await this.reports.readCurrentByReceiptLines([receiptLineId])).get(
      receiptLineId,
    );
    return {
      ...inspectionSource(line),
      currentReport: current?.report ?? null,
      reportCount: current?.reportCount ?? 0,
    };
  }

  private async presentLines(lines: ReceiptInspectionSource[]) {
    const current = await this.reports.readCurrentByReceiptLines(
      lines.map((line) => line.receiptLineId),
    );
    return lines.map((line) => ({
      ...inspectionSource(line),
      currentReport: current.get(line.receiptLineId)?.report ?? null,
      reportCount: current.get(line.receiptLineId)?.reportCount ?? 0,
    }));
  }

  async reportHistory(receiptLineId: string, query: { page?: number; pageSize?: number }) {
    await readReceiptInspectionSource(receiptLineId);
    return this.reports.listByReceiptLine(receiptLineId, query);
  }

  readReport(reportId: string) {
    return this.reports.readById(reportId);
  }

  save(
    receiptLineId: string,
    input: IncomingInspectionReportInput,
    actorId: string,
    request: ApiRequest,
  ) {
    return documentCommand(
      'quality.incoming_inspection.save',
      actorId,
      request,
      { receiptLineId, ...input },
      async (db) => {
        const source = await lockValidReceiptLine(db, receiptLineId);
        return this.reports.save(receiptLineId, source, input, actorId);
      },
    );
  }
}
