import { workOrderQuantityMax } from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  BomMaterialVariantFilter,
  BomMaterialVariantOption,
} from '../../../product/public.js';
import type { WorkOrderPage } from '../../application/ports/work-order.repository.js';
import { workOrderVersionMax } from '../../domain/work-order.js';
import {
  databaseId,
  nullableId,
  nullableString,
  PageDto,
  WorkOrderPageQueryDto,
  WorkOrderVersionDto,
} from '../../presentation/http/work-order.dto.js';
import type {
  UpdateWorkOrderBom,
  WorkOrderBom,
  WorkOrderBomChoice,
  WorkOrderBomLine,
  WorkOrderBomUpdateResult,
} from '../domain/work-order-bom.js';

const productBomVersionProperty = {
  type: 'integer',
  minimum: 1,
  maximum: workOrderVersionMax,
  nullable: true,
  description: '第一次保存选版时须提交读取到的成品 BOM 版本。',
} as const;

export class WorkOrderBomChoiceDto implements WorkOrderBomChoice {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialId!: string;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialVariantId!: string;
}

export class UpdateWorkOrderBomDto extends WorkOrderVersionDto implements UpdateWorkOrderBom {
  @ApiPropertyOptional(productBomVersionProperty)
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(workOrderVersionMax)
  productBomVersion?: number | null;

  @ApiProperty({ type: [WorkOrderBomChoiceDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => WorkOrderBomChoiceDto)
  lines!: WorkOrderBomChoiceDto[];
}

export class WorkOrderBomUpdateResultDto
  extends WorkOrderVersionDto
  implements WorkOrderBomUpdateResult
{
  @ApiProperty(databaseId)
  workOrderId!: string;
}

export class WorkOrderBomLineDto implements WorkOrderBomLine {
  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty()
  materialName!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderQuantityMax })
  quantityPerUnit!: number;

  @ApiProperty(nullableId)
  materialVariantId!: string | null;

  @ApiProperty(nullableString)
  variantCode!: string | null;

  @ApiProperty({ description: '物料可选，或已保存的默认版本仍可选。' })
  selectable!: boolean;

  @ApiProperty({ example: '200', description: '用字符串返回工单计划量与单耗的乘积。' })
  referenceQuantity!: string;

  @ApiProperty({
    ...nullableString,
    example: '80',
    description: '选定版本的可用库存。未选版或没有库存查看权限时为 null。',
  })
  availableQuantity!: string | null;
}

export class WorkOrderBomDto extends WorkOrderBomUpdateResultDto implements WorkOrderBom {
  @ApiProperty(productBomVersionProperty)
  productBomVersion!: number | null;

  @ApiProperty({ description: '工单已经保存默认版本。' })
  saved!: boolean;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderQuantityMax })
  plannedQuantity!: number;

  @ApiProperty({ type: [WorkOrderBomLineDto] })
  lines!: WorkOrderBomLineDto[];
}

export class WorkOrderBomVariantOptionsQueryDto
  extends WorkOrderPageQueryDto
  implements Partial<BomMaterialVariantFilter>
{
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialId!: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  keyword?: string;
}

export class WorkOrderBomVariantOptionDto implements BomMaterialVariantOption {
  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty()
  materialName!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty(databaseId)
  materialVariantId!: string;

  @ApiProperty()
  variantCode!: string;

  @ApiProperty()
  selectable!: boolean;
}

export class WorkOrderBomVariantOptionPageDto
  extends PageDto
  implements WorkOrderPage<WorkOrderBomVariantOptionDto>
{
  @ApiProperty({ type: [WorkOrderBomVariantOptionDto] })
  items!: WorkOrderBomVariantOptionDto[];
}
