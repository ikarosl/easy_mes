import {
  inventoryMaxLength,
  inventoryMaxLines,
  inventoryMaxQuantity,
  materialAllocationDisplayStatuses,
  type MaterialAllocationDisplayStatus,
} from '@mes/contracts/inventory';
import { materialRequestKinds, type MaterialRequestKind } from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  InventoryBatchQueryDto,
  InventoryPageQueryDto,
  InventoryVersionDto,
} from '../../presentation/http/inventory.dto.js';
import type { MaterialAllocationIssueOrder } from '../application/material-allocation.repository.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const quantityField = { type: Number, minimum: 1, maximum: inventoryMaxQuantity };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const optional = () => ValidateIf((_object: unknown, value: unknown) => value !== undefined);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class MaterialAllocationScopeDto extends InventoryPageQueryDto {
  @ApiPropertyOptional(idField) @optional() @validId() workOrderId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() demandId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() materialId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() batchId?: string;
}

export class MaterialAllocationTaskQueryDto extends MaterialAllocationScopeDto {
  @ApiPropertyOptional(idField) @optional() @validId() taskId?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '生产任务号，支持完整编号、前缀、八位日期或片段',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  taskNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '工单号，支持完整编号、前缀、八位日期或片段',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  workOrderNo?: string;
  @ApiPropertyOptional({ type: Boolean, default: false, description: '仅列出仍有待分配需求的任务' })
  @optional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  onlyPending?: boolean;
}

export class MaterialAllocationDemandQueryDto extends IntersectionType(
  MaterialAllocationScopeDto,
  PickType(InventoryBatchQueryDto, ['batchCode']),
) {
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword, description: '物料编码或名称' })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  itemKeyword?: string;
  @ApiProperty(idField) @validId() taskId!: string;
}

export class MaterialAllocationQueryDto extends MaterialAllocationDemandQueryDto {
  @ApiPropertyOptional(idField) @optional() @validId() allocationId?: string;
}

export class MaterialAllocationIdDto {
  @ApiProperty(idField) @validId() id!: string;
}

class MaterialAllocationDemandVersionDto extends InventoryVersionDto {
  @ApiProperty(idField) @validId() taskId!: string;
  @ApiProperty(idField) @validId() demandId!: string;
}

class AllocateMaterialLineDto {
  @ApiProperty(idField) @validId() batchId!: string;
  @ApiProperty(quantityField) @IsInt() @Min(1) @Max(inventoryMaxQuantity) quantity!: number;
}

export class AllocateMaterialDto extends MaterialAllocationDemandVersionDto {
  @ApiProperty({ type: [AllocateMaterialLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @ValidateNested({ each: true })
  @Type(() => AllocateMaterialLineDto)
  lines!: AllocateMaterialLineDto[];
}

export class ReleaseMaterialAllocationDto extends MaterialAllocationDemandVersionDto {
  @ApiPropertyOptional({ type: String, maxLength: inventoryMaxLength.reason })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.reason)
  reason?: string;
}

class MaterialAllocationTaskDto {
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) workOrderId!: string | null;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty() productCode!: string;
  @ApiProperty() productName!: string;
  @ApiProperty() pendingDemandCount!: number;
}

class MaterialAllocationDemandDto {
  @ApiProperty() demandId!: string;
  @ApiProperty({ enum: [...materialRequestKinds], enumName: 'MaterialRequestKind' })
  requestKind!: MaterialRequestKind;
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) workOrderId!: string | null;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty() materialId!: string;
  @ApiProperty() materialCode!: string;
  @ApiProperty() materialName!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() version!: number;
  @ApiProperty() requestedQuantity!: number;
  @ApiProperty() issuedQuantity!: number;
  @ApiProperty() outstandingQuantity!: number;
  @ApiProperty() reservedQuantity!: number;
  @ApiProperty() availableToAllocateQuantity!: number;
}

class MaterialAllocationIssueOrderDto implements MaterialAllocationIssueOrder {
  @ApiProperty() id!: string;
  @ApiProperty() orderNo!: string;
  @ApiProperty({ enum: ['pending_picking', 'completed'] })
  status!: MaterialAllocationIssueOrder['status'];
}

class MaterialAllocationDto {
  @ApiProperty() id!: string;
  @ApiProperty() demandId!: string;
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty() materialCode!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() batchId!: string;
  @ApiProperty() batchCode!: string;
  @ApiProperty() allocatedQuantity!: number;
  @ApiProperty() issuedQuantity!: number;
  @ApiProperty({
    enum: [...materialAllocationDisplayStatuses],
    enumName: 'MaterialAllocationDisplayStatus',
  })
  status!: MaterialAllocationDisplayStatus;
  @ApiProperty({ type: MaterialAllocationIssueOrderDto, nullable: true })
  issueOrder!: MaterialAllocationIssueOrderDto | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) releasedAt!: string | null;
  @ApiProperty() version!: number;
}

class MaterialAllocationPageDto {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class MaterialAllocationTaskPageDto extends MaterialAllocationPageDto {
  @ApiProperty({ type: [MaterialAllocationTaskDto] }) items!: MaterialAllocationTaskDto[];
}

export class MaterialAllocationDemandPageDto extends MaterialAllocationPageDto {
  @ApiProperty({ type: [MaterialAllocationDemandDto] }) items!: MaterialAllocationDemandDto[];
}

export class MaterialAllocationRowsPageDto extends MaterialAllocationPageDto {
  @ApiProperty({ type: [MaterialAllocationDto] }) items!: MaterialAllocationDto[];
}

export class AllocateMaterialResultDto {
  @ApiProperty({ type: [String] }) ids!: string[];
}
