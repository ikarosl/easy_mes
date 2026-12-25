import { incomingInspectionQuantityMax, procurementMaxLength } from '@mes/contracts/procurement';
import { textLength } from '@mes/contracts/text';
import { normalizeJsonTable, toBeijingISOString, type JsonTableData } from '@mes/utils';
import type {
  CreateIncomingInspectionReportDto,
  IncomingInspectionMethod,
  InspectionReportDto,
} from '../../api/generated/api.schemas';

export const incomingInspectionReportTitle = '进料检验报告';

export interface IncomingInspectionDraft {
  inspectionMethod: IncomingInspectionMethod;
  qualifiedQuantity?: number | null;
  unqualifiedQuantity?: number | null;
  inspectedAt: string;
  expiresOn: string;
  resultNote: string;
  previousRecordId: string | null;
  correctionReason: string;
  inspectionDetails: JsonTableData;
}

const inspectionColumnLabels = {
  inspectionItem: '检验项目',
  acceptanceRequirement: '验收要求',
  inspectionTool: '检验工具',
  contentDescription: '检验内容描述',
  inspectionResult: '检验结果',
};

export function initialIncomingInspectionDraft(
  report?: InspectionReportDto,
): IncomingInspectionDraft {
  return {
    inspectionMethod: report?.inspectionMethod ?? 'full',
    qualifiedQuantity: report?.qualifiedQuantity,
    unqualifiedQuantity: report?.unqualifiedQuantity,
    inspectedAt: report?.inspectedAt ?? toBeijingISOString(Date.now()),
    expiresOn: report?.expiresOn ?? '',
    resultNote: report?.resultNote ?? '',
    previousRecordId: report?.id ?? null,
    correctionReason: '',
    inspectionDetails: report
      ? normalizeJsonTable(report.inspectionDetails, 'saved')
      : {
          columns: Object.entries(inspectionColumnLabels).map(([key, label]) => ({ key, label })),
          rows: ['外观', '包装要求', '材料证明', '数量'].map((inspectionItem) => ({
            inspectionItem,
            acceptanceRequirement: '',
            inspectionTool: '目视',
            contentDescription: '',
            inspectionResult: '',
          })),
        },
  };
}

export function incomingInspectionQuantities(draft: IncomingInspectionDraft) {
  const { qualifiedQuantity, unqualifiedQuantity } = draft;
  if (
    qualifiedQuantity == null ||
    unqualifiedQuantity == null ||
    !Number.isSafeInteger(qualifiedQuantity) ||
    !Number.isSafeInteger(unqualifiedQuantity) ||
    qualifiedQuantity < 0 ||
    unqualifiedQuantity < 0
  )
    return null;
  const inspectedQuantity = qualifiedQuantity + unqualifiedQuantity;
  if (inspectedQuantity < 1 || inspectedQuantity > incomingInspectionQuantityMax) return null;
  return { qualifiedQuantity, unqualifiedQuantity, inspectedQuantity };
}

export function prepareIncomingInspectionDetails(value: JsonTableData): JsonTableData {
  const table = normalizeJsonTable(value);
  if (!table.columns.length || !table.rows.length) throw new Error('请至少保留一列和一行检查记录');
  return table;
}

export function incomingInspectionPayload(
  draft: IncomingInspectionDraft,
): CreateIncomingInspectionReportDto {
  const quantities = incomingInspectionQuantities(draft);
  if (!quantities) throw new Error('请填写合格数和不合格数，合计须为 1 至 99,999,999。');
  const inspectedAt = draft.inspectedAt;
  if (!inspectedAt || !/^[1-9]\d{3}-/.test(inspectedAt)) throw new Error('请选择有效的检验时间。');
  const correctionReason = draft.correctionReason.trim() || null;
  if (draft.previousRecordId && !correctionReason) throw new Error('请填写修订原因。');
  if (textLength(draft.resultNote) > procurementMaxLength.inspectionRemark) {
    throw new Error(`备注最多填写 ${procurementMaxLength.inspectionRemark} 个字符。`);
  }
  if (correctionReason && textLength(correctionReason) > procurementMaxLength.correctionReason) {
    throw new Error(`修订原因最多填写 ${procurementMaxLength.correctionReason} 个字符。`);
  }
  return {
    inspectionMethod: draft.inspectionMethod,
    qualifiedQuantity: quantities.qualifiedQuantity,
    unqualifiedQuantity: quantities.unqualifiedQuantity,
    inspectedAt,
    expiresOn: draft.expiresOn || null,
    resultNote: draft.resultNote.trim() || null,
    previousRecordId: draft.previousRecordId,
    correctionReason,
    inspectionDetails: prepareIncomingInspectionDetails(draft.inspectionDetails),
  };
}
