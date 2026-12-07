import { inventoryMaxLines } from '@mes/contracts/inventory';
import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  InventoryDraftLineDto,
  InventoryPageQueryDto,
} from '../../presentation/http/inventory.dto.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ProductionStockSearchDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({ type: String, maxLength: 200 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  keyword?: string;
}

export class ProductionStockCandidateSearchDto extends ProductionStockSearchDto {
  @ApiProperty(idField) @validId() taskId!: string;
}

class ProductionStockLineDto extends PickType(InventoryDraftLineDto, ['quantity', 'remark']) {}
class ProductionIssueLineDto extends ProductionStockLineDto {
  @ApiProperty(idField) @validId() allocationId!: string;
}
class ProductionReturnLineDto extends ProductionStockLineDto {
  @ApiProperty(idField) @validId() originalIssueDetailId!: string;
}

class ProductionStockDraftDto extends PickType(InventoryDraftLineDto, ['remark']) {
  @ApiProperty(idField) @validId() taskId!: string;
}

export class ProductionIssueDto extends ProductionStockDraftDto {
  @ApiProperty({ type: [ProductionIssueLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @ValidateNested({ each: true })
  @Type(() => ProductionIssueLineDto)
  lines!: ProductionIssueLineDto[];
}

export class ProductionReturnDto extends ProductionStockDraftDto {
  @ApiProperty({ type: [ProductionReturnLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @ValidateNested({ each: true })
  @Type(() => ProductionReturnLineDto)
  lines!: ProductionReturnLineDto[];
}

class ProductionStockPageDto {
  @ApiProperty({ type: Number }) total!: number;
  @ApiProperty({ type: Number }) page!: number;
  @ApiProperty({ type: Number }) pageSize!: number;
}

class ProductionStockTaskOptionDto {
  @ApiProperty(idField) taskId!: string;
  @ApiProperty({ type: String }) taskNo!: string;
  @ApiProperty({ ...idField, nullable: true }) workOrderId!: string | null;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty(idField) productId!: string;
  @ApiProperty({ type: String }) productCode!: string;
  @ApiProperty({ type: String }) productName!: string;
}

class ProductionStockCandidateDto {
  @ApiProperty(idField) batchId!: string;
  @ApiProperty({ type: String }) batchCode!: string;
  @ApiProperty(idField) materialVariantId!: string;
  @ApiProperty({ type: String }) code!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String }) unit!: string;
  @ApiProperty({ type: String }) availableQuantity!: string;
}

class ProductionIssueCandidateDto extends ProductionStockCandidateDto {
  @ApiProperty(idField) allocationId!: string;
  @ApiProperty(idField) demandId!: string;
}

class ProductionReturnCandidateDto extends ProductionStockCandidateDto {
  @ApiProperty(idField) originalIssueDetailId!: string;
  @ApiProperty(idField) originalIssueOrderId!: string;
  @ApiProperty({ type: String }) originalIssueOrderNo!: string;
  @ApiProperty({ type: Number }) originalIssueLineNo!: number;
  @ApiProperty({ type: String }) issuedQuantity!: string;
  @ApiProperty({ type: String }) returnedQuantity!: string;
  @ApiProperty({ type: String }) pendingReturnQuantity!: string;
}

export class ProductionStockTaskOptionPageDto extends ProductionStockPageDto {
  @ApiProperty({ type: [ProductionStockTaskOptionDto] }) items!: ProductionStockTaskOptionDto[];
}

export class ProductionIssueCandidatePageDto extends ProductionStockPageDto {
  @ApiProperty({ type: [ProductionIssueCandidateDto] }) items!: ProductionIssueCandidateDto[];
}

export class ProductionReturnCandidatePageDto extends ProductionStockPageDto {
  @ApiProperty({ type: [ProductionReturnCandidateDto] }) items!: ProductionReturnCandidateDto[];
}
