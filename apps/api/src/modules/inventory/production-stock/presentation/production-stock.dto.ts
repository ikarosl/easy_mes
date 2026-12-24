import { inventoryMaxLength, inventoryMaxLines } from '@mes/contracts/inventory';
import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  InventoryDraftDto,
  InventoryDraftLineDto,
  InventoryPageQueryDto,
} from '../../presentation/http/inventory.dto.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ProductionStockSearchDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '生产任务号，支持完整编号、前缀、八位日期或片段',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  taskNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '工单号，支持完整编号、前缀、八位日期或片段',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  workOrderNo?: string;
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword, description: '产品编码或名称' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  productKeyword?: string;
}

export class ProductionStockCandidateSearchDto extends InventoryPageQueryDto {
  @ApiProperty(idField) @validId() taskId!: string;
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword, description: '物料编码或名称' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  itemKeyword?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '库存批号，支持完整编号、前缀、八位日期或片段',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  batchCode?: string;
}

export class ProductionReturnCandidateSearchDto extends ProductionStockCandidateSearchDto {
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '原领料单号，支持完整编号、前缀、八位日期或片段',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  issueOrderNo?: string;
}

class ProductionIssueLineDto extends PickType(InventoryDraftLineDto, ['remark']) {
  @ApiProperty(idField) @validId() allocationId!: string;
}
class ProductionReturnLineDto extends PickType(InventoryDraftLineDto, ['quantity', 'remark']) {
  @ApiProperty(idField) @validId() originalIssueDetailId!: string;
}

class ProductionStockDraftDto extends PickType(InventoryDraftDto, ['remark']) {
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
  @ApiProperty(idField) materialId!: string;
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
