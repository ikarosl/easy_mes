import {
  procurementMaxLength,
  incomingInspectionMethods,
  incomingInspectionQuantityMax,
} from '@mes/contracts/procurement';
import { jsonTableLimits, type JsonTableData } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateBy,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  IncomingInspectionHeader,
  IncomingInspectionMethod,
  IncomingInspectionReport,
  IncomingInspectionReportInput,
  IncomingInspectionReportSummary,
} from '../../../quality/public.js';
import { SupplierQueryDto } from '../../presentation/http/supplier.dto.js';

export class InspectionIdParamDto {
  @ApiProperty({ pattern: databaseIdPattern.source })
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class InspectionReceiptsQueryDto extends SupplierQueryDto {
  @ApiPropertyOptional({
    maxLength: procurementMaxLength.receiptNo,
    description: '按完整到货单号精确筛选',
  })
  @IsOptional()
  @IsString()
  @MaxTextLength(procurementMaxLength.receiptNo)
  receiptNo?: string;

  @ApiPropertyOptional({ description: '筛选已作废或有效到货。省略时查询全部。' })
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsOptional()
  @IsBoolean()
  voided?: boolean;
}

export class InspectionReportHistoryQueryDto extends PickType(SupplierQueryDto, [
  'page',
  'pageSize',
]) {}

class SavedInspectionColumnDto {
  @ApiProperty({ pattern: '^[A-Za-z][A-Za-z0-9_]{0,63}$' })
  key!: string;

  @ApiProperty({ minLength: 1 })
  label!: string;
}

const inspectionRows = {
  type: 'array' as const,
  minItems: 1,
  maxItems: jsonTableLimits.rows,
};

class SavedInspectionTableDto implements JsonTableData {
  @ApiProperty({ type: [SavedInspectionColumnDto], minItems: 1, maxItems: jsonTableLimits.columns })
  columns!: SavedInspectionColumnDto[];

  @ApiProperty({
    ...inspectionRows,
    items: { type: 'object', additionalProperties: { type: 'string' } },
  })
  rows!: Record<string, string>[];
}

class InspectionTableColumnDto extends PickType(SavedInspectionColumnDto, ['key']) {
  @ApiProperty({ minLength: 1, maxLength: jsonTableLimits.labelLength })
  label!: string;
}

export class InspectionTableDto implements JsonTableData {
  @ApiProperty({ type: [InspectionTableColumnDto], minItems: 1, maxItems: jsonTableLimits.columns })
  columns!: InspectionTableColumnDto[];

  @ApiProperty({
    ...inspectionRows,
    items: {
      type: 'object',
      additionalProperties: { type: 'string', maxLength: jsonTableLimits.cellLength },
    },
  })
  rows!: Record<string, string>[];
}

export class CreateIncomingInspectionReportDto implements IncomingInspectionReportInput {
  @ApiProperty({ enum: incomingInspectionMethods, enumName: 'IncomingInspectionMethod' })
  @IsIn(incomingInspectionMethods)
  inspectionMethod!: IncomingInspectionMethod;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: incomingInspectionQuantityMax })
  @IsInt()
  @Min(0)
  @Max(incomingInspectionQuantityMax)
  qualifiedQuantity!: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: incomingInspectionQuantityMax })
  @IsInt()
  @Min(0)
  @Max(incomingInspectionQuantityMax)
  unqualifiedQuantity!: number;

  @ApiProperty({ format: 'date-time' })
  @IsString()
  inspectedAt!: string;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @IsString()
  expiresOn?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: procurementMaxLength.inspectionRemark,
  })
  @IsOptional()
  @IsString()
  @MaxTextLength(procurementMaxLength.inspectionRemark)
  resultNote?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, pattern: databaseIdPattern.source })
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  previousRecordId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: procurementMaxLength.correctionReason,
  })
  @IsOptional()
  @IsString()
  @MaxTextLength(procurementMaxLength.correctionReason)
  correctionReason?: string | null;

  @ApiProperty({ type: InspectionTableDto })
  @IsObject()
  inspectionDetails!: InspectionTableDto;
}

class InspectionReportHeaderDto implements IncomingInspectionHeader {
  @ApiProperty() supplierName!: string;
  @ApiProperty() purchaseNo!: string;
  @ApiProperty() receiptNo!: string;
  @ApiProperty() materialName!: string;
  @ApiProperty() materialCode!: string;
  @ApiProperty() unit!: string;
}

export class InspectionReportSummaryDto implements IncomingInspectionReportSummary {
  @ApiProperty() id!: string;
  @ApiProperty() reportNo!: string;
  @ApiProperty() receiptLineId!: string;
  @ApiProperty({ type: String, nullable: true }) previousRecordId!: string | null;
  @ApiProperty({ enum: incomingInspectionMethods, enumName: 'IncomingInspectionMethod' })
  inspectionMethod!: IncomingInspectionMethod;
  @ApiProperty({ type: 'integer' }) qualifiedQuantity!: number;
  @ApiProperty({ type: 'integer' }) unqualifiedQuantity!: number;
  @ApiProperty({ type: 'integer' }) inspectedQuantity!: number;
  @ApiProperty({ format: 'date-time' }) inspectedAt!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class InspectionReportDto
  extends InspectionReportSummaryDto
  implements IncomingInspectionReport
{
  @ApiProperty({ type: InspectionReportHeaderDto }) header!: InspectionReportHeaderDto;
  @ApiProperty({ type: String, format: 'date', nullable: true }) expiresOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) resultNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) correctionReason!: string | null;
  @ApiProperty({ type: SavedInspectionTableDto }) inspectionDetails!: SavedInspectionTableDto;
}

export class InspectionReceiptLineDto extends InspectionReportHeaderDto {
  @ApiProperty() receiptId!: string;
  @ApiProperty() receiptLineId!: string;
  @ApiProperty({ format: 'date-time' }) receivedAt!: string;
  @ApiProperty({ type: 'integer' }) receivedQuantity!: number;
  @ApiProperty() isVoided!: boolean;
  @ApiProperty({ type: String, nullable: true }) voidReason!: string | null;
  @ApiProperty({ type: InspectionReportSummaryDto, nullable: true })
  currentReport!: InspectionReportSummaryDto | null;
  @ApiProperty({ type: 'integer' }) reportCount!: number;
}

class InspectionReceiptDto {
  @ApiProperty() receiptId!: string;
  @ApiProperty() receiptNo!: string;
  @ApiProperty() purchaseNo!: string;
  @ApiProperty() supplierName!: string;
  @ApiProperty({ format: 'date-time' }) receivedAt!: string;
  @ApiProperty() isVoided!: boolean;
  @ApiProperty({ type: 'integer' }) lineCount!: number;
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    nullable: true,
    description: '尚未保存首份报告的物料行数，已作废的到货单返回 null。',
  })
  pendingReportCount!: number | null;
}

class InspectionPageDto {
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
  @ApiProperty({ type: 'integer', minimum: 1 }) page!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100 }) pageSize!: number;
}

export class InspectionReceiptsPageDto extends InspectionPageDto {
  @ApiProperty({ type: [InspectionReceiptDto] }) items!: InspectionReceiptDto[];
}

export class InspectionReportPageDto extends InspectionPageDto {
  @ApiProperty({ type: [InspectionReportSummaryDto] }) items!: InspectionReportSummaryDto[];
  @ApiProperty({ type: String, nullable: true }) currentReportId!: string | null;
}
