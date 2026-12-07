import { inventoryMaxLines, inventoryMaxQuantity } from '@mes/contracts/inventory';
import { materialRequestKinds, type MaterialRequestKind } from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  InventoryPageQueryDto,
  InventoryVersionDto,
} from '../../presentation/http/inventory.dto.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const quantityField = { type: Number, minimum: 1, maximum: inventoryMaxQuantity };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const optional = () => ValidateIf((_object: unknown, value: unknown) => value !== undefined);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class MaterialAllocationDemandQueryDto extends InventoryPageQueryDto {
  @ApiPropertyOptional(idField) @optional() @validId() taskId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() workOrderId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() demandId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() materialVariantId?: string;
  @ApiPropertyOptional({ type: String, maxLength: 200 })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  keyword?: string;
}

export class MaterialAllocationQueryDto extends MaterialAllocationDemandQueryDto {
  @ApiPropertyOptional(idField) @optional() @validId() batchId?: string;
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
  @ApiProperty(quantityField) @IsInt() @Min(1) @Max(inventoryMaxQuantity) quantity!: number;
  @ApiPropertyOptional({ type: String, maxLength: 2000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

class MaterialAllocationDemandDto {
  @ApiProperty() demandId!: string;
  @ApiProperty({ enum: [...materialRequestKinds], enumName: 'MaterialRequestKind' })
  requestKind!: MaterialRequestKind;
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) workOrderId!: string | null;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty() materialVariantId!: string;
  @ApiProperty() variantCode!: string;
  @ApiProperty() materialName!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() version!: number;
  @ApiProperty() requestedQuantity!: number;
  @ApiProperty() issuedQuantity!: number;
  @ApiProperty() outstandingQuantity!: number;
  @ApiProperty() reservedQuantity!: number;
  @ApiProperty() availableToAllocateQuantity!: number;
}

class MaterialAllocationDto {
  @ApiProperty() id!: string;
  @ApiProperty() demandId!: string;
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty() variantCode!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() batchId!: string;
  @ApiProperty() batchCode!: string;
  @ApiProperty() allocatedQuantity!: number;
  @ApiProperty() issuedQuantity!: number;
  @ApiProperty() releasedQuantity!: number;
  @ApiProperty() reservedQuantity!: number;
  @ApiProperty() pendingQuantity!: number;
  @ApiProperty() availableToReleaseQuantity!: number;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, nullable: true }) releasedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) releasedAt!: string | null;
  @ApiProperty() version!: number;
}

class MaterialAllocationPageDto {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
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
