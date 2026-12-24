import {
  inventoryMaxLength,
  shipmentLinkStatuses,
  shipmentMaxLength,
} from '@mes/contracts/inventory';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  InventoryDraftLineDto,
  InventoryPageQueryDto,
  InventoryVersionDto,
  validStockDate,
} from '../../presentation/http/inventory.dto.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const optional = () => ValidateIf((_object: unknown, value: unknown) => value !== undefined);
const noField = { type: String, maxLength: inventoryMaxLength.keyword };

export class ShipmentTaskSearchDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({
    ...noField,
    description: '生产任务号，支持完整编号、前缀、八位日期或片段',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  taskNo?: string;
}
export class ShipmentOptionSearchDto extends InventoryPageQueryDto {
  @ApiProperty(idField) @validId() taskId!: string;
  @ApiPropertyOptional(noField)
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  shipmentNo?: string;
}
export class ShipmentSearchDto extends ShipmentOptionSearchDto {
  @ApiPropertyOptional({ enum: shipmentLinkStatuses })
  @IsOptional()
  @IsIn(shipmentLinkStatuses)
  linkStatus?: (typeof shipmentLinkStatuses)[number];
}
export class ShipmentOutboundSearchDto extends InventoryPageQueryDto {
  @ApiProperty(idField) @validId() taskId!: string;
  @ApiPropertyOptional(noField)
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  orderNo?: string;
}

const versionField = { type: Number, minimum: 1, maximum: 4294967295 };
class ShipmentFieldsDto extends PickType(InventoryDraftLineDto, ['quantity']) {
  @ApiProperty({ type: String, format: 'date-time' })
  @ValidateBy({
    name: 'shippedAt',
    validator: { validate: (value) => validStockDate(value, true) },
  })
  shippedAt!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: shipmentMaxLength.carrier })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(shipmentMaxLength.carrier)
  carrier?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: shipmentMaxLength.trackingNo })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(shipmentMaxLength.trackingNo)
  trackingNo?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: shipmentMaxLength.remark })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(shipmentMaxLength.remark)
  remark?: string | null;
}
export class CreateShipmentDto extends ShipmentFieldsDto {
  @ApiProperty(idField) @validId() taskId!: string;
  @ApiProperty(idField) @validId() productId!: string;
  @ApiPropertyOptional(idField) @optional() @validId() outboundId?: string;
  @ApiPropertyOptional(versionField)
  @optional()
  @IsInt()
  @Min(1)
  @Max(versionField.maximum)
  outboundVersion?: number;
}
export class LinkShipmentDto extends InventoryVersionDto {
  @ApiProperty(idField) @validId() outboundId!: string;
  @ApiProperty(versionField) @IsInt() @Min(1) @Max(versionField.maximum) outboundVersion!: number;
}
export class UpdateShipmentDto extends IntersectionType(InventoryVersionDto, ShipmentFieldsDto) {}

class PageDto {
  @ApiProperty({ type: Number }) total!: number;
  @ApiProperty({ type: Number }) page!: number;
  @ApiProperty({ type: Number }) pageSize!: number;
}
const dateField = { type: String, format: 'date-time' };
const optionalText = { type: String, nullable: true };

class ShipmentTaskDto {
  @ApiProperty(idField) taskId!: string;
  @ApiProperty({ type: String }) taskNo!: string;
  @ApiProperty(idField) productId!: string;
  @ApiProperty({ type: String }) productCode!: string;
  @ApiProperty({ type: String }) productName!: string;
  @ApiProperty({ type: String }) unit!: string;
  @ApiProperty({ type: Number }) plannedQuantity!: number;
}
class ShipmentOptionDto {
  @ApiProperty(idField) id!: string;
  @ApiProperty({ type: String }) shipmentNo!: string;
  @ApiProperty(idField) taskId!: string;
  @ApiProperty(idField) productId!: string;
  @ApiProperty({ type: String }) unit!: string;
  @ApiProperty({ type: Number }) quantity!: number;
  @ApiProperty(dateField) shippedAt!: string;
  @ApiProperty({ type: Number }) version!: number;
}
class ShipmentOutboundOptionDto {
  @ApiProperty(idField) id!: string;
  @ApiProperty({ type: String }) orderNo!: string;
  @ApiProperty(idField) taskId!: string;
  @ApiProperty(idField) productId!: string;
  @ApiProperty({ type: String }) unit!: string;
  @ApiProperty({ type: Number }) quantity!: number;
  @ApiProperty(dateField) confirmedAt!: string;
  @ApiProperty({ type: Number }) version!: number;
}
class ShipmentDto extends ShipmentOptionDto {
  @ApiProperty({ type: String }) taskNo!: string;
  @ApiProperty({ type: String }) productCode!: string;
  @ApiProperty({ type: String }) productName!: string;
  @ApiProperty(optionalText) carrier!: string | null;
  @ApiProperty(optionalText) trackingNo!: string | null;
  @ApiProperty(optionalText) remark!: string | null;
  @ApiProperty(dateField) createdAt!: string;
  @ApiProperty(idField) createdBy!: string;
  @ApiProperty(optionalText) createdByName!: string | null;
  @ApiProperty(dateField) updatedAt!: string;
  @ApiProperty(optionalText) outboundId!: string | null;
  @ApiProperty(optionalText) outboundNo!: string | null;
  @ApiProperty(optionalText) outboundStatus!: string | null;
  @ApiProperty({ ...dateField, nullable: true }) linkedAt!: string | null;
  @ApiProperty(optionalText) linkedBy!: string | null;
  @ApiProperty(optionalText) linkedByName!: string | null;
}
export class ShipmentTaskPageDto extends PageDto {
  @ApiProperty({ type: [ShipmentTaskDto] }) items!: ShipmentTaskDto[];
}
export class ShipmentOptionPageDto extends PageDto {
  @ApiProperty({ type: [ShipmentOptionDto] }) items!: ShipmentOptionDto[];
}
export class ShipmentOutboundOptionPageDto extends PageDto {
  @ApiProperty({ type: [ShipmentOutboundOptionDto] }) items!: ShipmentOutboundOptionDto[];
}
export class ShipmentPageDto extends PageDto {
  @ApiProperty({ type: [ShipmentDto] }) items!: ShipmentDto[];
  @ApiProperty({ type: String, description: '任务当前产品和单位的累计发货量，不随筛选变化' })
  shippedQuantity!: string;
  @ApiProperty({ type: String, description: '其中已关联且已确认出库的数量' })
  linkedQuantity!: string;
}
