import {
  incomingInspectionMethods,
  incomingInspectionQuantityMax,
  incomingInspectionTextMaxLength,
} from '@mes/contracts/procurement';
import {
  normalizeDateOnly,
  normalizeJsonTable,
  toBeijingISOString,
  type JsonTableData,
} from '@mes/utils';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';

export type IncomingInspectionMethod = (typeof incomingInspectionMethods)[number];

export interface IncomingInspectionHeader {
  supplierName: string;
  purchaseNo: string;
  receiptNo: string;
  materialName: string;
  materialCode: string;
  variantCode: string;
  unit: string;
}

export interface IncomingInspectionReportInput {
  inspectionMethod: IncomingInspectionMethod;
  qualifiedQuantity: number;
  unqualifiedQuantity: number;
  inspectedAt: string;
  expiresOn?: string | null;
  resultNote?: string | null;
  evidenceReference?: string | null;
  inspectionDetails: unknown;
  previousRecordId?: string | null;
  correctionReason?: string | null;
}

export interface IncomingInspectionReportSummary {
  id: string;
  reportNo: string;
  receiptLineId: string;
  previousRecordId: string | null;
  inspectionMethod: IncomingInspectionMethod;
  qualifiedQuantity: number;
  unqualifiedQuantity: number;
  inspectedQuantity: number;
  inspectedAt: string;
  createdBy: string;
  createdAt: string;
}

export interface IncomingInspectionReport extends IncomingInspectionReportSummary {
  header: IncomingInspectionHeader;
  expiresOn: string | null;
  resultNote: string | null;
  evidenceReference: string | null;
  correctionReason: string | null;
  inspectionDetails: JsonTableData;
}

export type NewIncomingInspectionReport = Omit<
  IncomingInspectionReport,
  'id' | 'reportNo' | 'createdAt' | 'inspectedQuantity'
>;

function invalidReport(message: string): never {
  throw new BusinessRuleError('invalid-input', 'INVALID_INSPECTION_REPORT', message);
}

function inspectionDateTime(value: string): string {
  let normalized: string;
  try {
    normalized = toBeijingISOString(value);
  } catch {
    return invalidReport('检验时间必须为包含时区的有效日期时间');
  }
  if (!/^[1-9]\d{3}-/.test(normalized)) invalidReport('检验时间超出支持范围');
  return normalized;
}

function expiryDate(value?: string | null): string | null {
  if (value === undefined || value === null || value === '') return null;
  let normalized: string;
  try {
    normalized = normalizeDateOnly(value);
  } catch {
    return invalidReport('有效期必须为 YYYY-MM-DD 格式的有效日期');
  }
  if (!/^[1-9]\d{3}-/.test(normalized)) invalidReport('有效期超出支持范围');
  return normalized;
}

function optionalText(value: string | null | undefined, label: string): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') return invalidReport(`${label}必须为文本`);
  const text = value.trim();
  if ([...text].length > incomingInspectionTextMaxLength) {
    return invalidReport(`${label}最多 ${incomingInspectionTextMaxLength} 字`);
  }
  return text || null;
}

export function readInspectionDetails(value: unknown): JsonTableData {
  const table = normalizeJsonTable(value);
  if (!table.columns.length || !table.rows.length) {
    throw new Error('检查记录至少需要一列和一行数据');
  }
  return table;
}

export function readInspectionHeader(value: unknown): IncomingInspectionHeader {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('来料报告缺少报告头资料');
  }
  const record = value as Record<string, unknown>;
  function field(name: keyof IncomingInspectionHeader, max: number): string {
    const text = record[name];
    if (typeof text !== 'string' || !text.trim() || [...text].length > max) {
      throw new Error('来料报告头资料无效');
    }
    return text;
  }
  return {
    supplierName: field('supplierName', 100),
    purchaseNo: field('purchaseNo', 100),
    receiptNo: field('receiptNo', 100),
    materialName: field('materialName', 200),
    materialCode: field('materialCode', 100),
    variantCode: field('variantCode', 122),
    unit: field('unit', 20),
  };
}

export function normalizeIncomingInspectionReport(
  receiptLineId: string,
  header: IncomingInspectionHeader,
  input: IncomingInspectionReportInput,
  actorId: string,
): NewIncomingInspectionReport {
  if (!incomingInspectionMethods.includes(input.inspectionMethod)) {
    invalidReport('来料检验仅支持全检或抽检');
  }
  const { qualifiedQuantity, unqualifiedQuantity } = input;
  if (
    !Number.isSafeInteger(qualifiedQuantity) ||
    !Number.isSafeInteger(unqualifiedQuantity) ||
    qualifiedQuantity < 0 ||
    unqualifiedQuantity < 0
  ) {
    invalidReport('合格数和不合格数须填写非负整数');
  }
  const inspectedQuantity = qualifiedQuantity + unqualifiedQuantity;
  if (inspectedQuantity < 1 || inspectedQuantity > incomingInspectionQuantityMax) {
    invalidReport('合格数与不合格数合计须为 1 至 99,999,999');
  }
  const previousRecordId = input.previousRecordId ?? null;
  if (previousRecordId !== null && !isDatabaseId(previousRecordId)) invalidReport('原报告编号无效');
  const correctionReason = optionalText(input.correctionReason, '修订原因');
  if (Boolean(previousRecordId) !== Boolean(correctionReason)) {
    invalidReport('修订报告须同时提供原报告和修订原因');
  }
  let inspectionDetails: JsonTableData;
  try {
    inspectionDetails = readInspectionDetails(input.inspectionDetails);
  } catch (error) {
    return invalidReport(error instanceof Error ? error.message : '检查记录无效');
  }
  return {
    receiptLineId,
    header: readInspectionHeader(header),
    inspectionMethod: input.inspectionMethod,
    qualifiedQuantity,
    unqualifiedQuantity,
    inspectedAt: inspectionDateTime(input.inspectedAt),
    expiresOn: expiryDate(input.expiresOn),
    resultNote: optionalText(input.resultNote, '异常说明'),
    evidenceReference: optionalText(input.evidenceReference, '检验凭据'),
    inspectionDetails,
    previousRecordId,
    correctionReason,
    createdBy: actorId,
  };
}
