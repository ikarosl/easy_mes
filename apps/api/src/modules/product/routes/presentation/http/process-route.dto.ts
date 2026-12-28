import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  PartialType,
  PickType,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../../../common/http/max-text-length.js';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import type { CatalogPage } from '../../../application/ports/product.repository.js';
import { productStatuses, type ProductStatus } from '../../../domain/product.js';
import {
  CatalogPageDto,
  CatalogStatusQueryDto,
  ProductVersionDto,
  catalogDatabaseId,
  catalogDateTime,
  catalogStatus,
  trimString,
} from '../../../presentation/http/catalog.dto.js';
import type {
  ReplaceProcessRouteSteps,
  SavedProcessRouteSteps,
  SetProcessRouteStatus,
  UpdateProcessRoute,
} from '../../application/process-route.repository.js';
import {
  processRouteMaxLength,
  processRouteStatuses,
  processRouteStatusTargets,
  processRouteStepLimit,
  type ProcessRouteListItem,
  type ProcessRouteOption,
  type ProcessRouteStatus,
  type ProcessRouteStatusTarget,
  type ProcessRouteStep,
  type ProcessRouteStepInput,
  type ProcessRouteSteps,
} from '../../domain/process-route.js';

const routeCode = { type: String, minLength: 1, maxLength: processRouteMaxLength.code };
const routeName = { type: String, minLength: 1, maxLength: processRouteMaxLength.name };
const remark = { type: String, nullable: true, maxLength: processRouteMaxLength.remark };
const stepOrder = { type: 'integer' as const, minimum: 1, maximum: processRouteStepLimit };
const routeStatus = { enum: [...processRouteStatuses], enumName: 'ProcessRouteStatus' };
const routeStatusTarget = {
  enum: [...processRouteStatusTargets],
  enumName: 'ProcessRouteStatusTarget',
};

export class ProcessRouteListQueryDto extends PickType(CatalogStatusQueryDto, [
  'page',
  'pageSize',
] as const) {
  @ApiPropertyOptional({ maxLength: processRouteMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(processRouteMaxLength.keyword)
  keyword?: string;

  @ApiPropertyOptional(routeStatus)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(processRouteStatuses)
  status?: ProcessRouteStatus;
}

class ProcessRouteFieldsDto {
  @ApiProperty(routeCode)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(processRouteMaxLength.code)
  routeCode!: string;

  @ApiProperty(routeName)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(processRouteMaxLength.name)
  routeName!: string;

  @ApiPropertyOptional(remark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(processRouteMaxLength.remark)
  remark?: string | null;
}

export class UpdateProcessRouteDto
  extends IntersectionType(
    PartialType(ProcessRouteFieldsDto, { skipNullProperties: false }),
    ProductVersionDto,
  )
  implements UpdateProcessRoute {}

export class SetProcessRouteStatusDto extends ProductVersionDto implements SetProcessRouteStatus {
  @ApiProperty(routeStatusTarget)
  @IsIn(processRouteStatusTargets)
  status!: ProcessRouteStatusTarget;
}

export class DeleteProcessRouteQueryDto extends ProductVersionDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value,
  )
  declare version: number;
}

export class ProcessRouteStatusResultDto {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(routeStatus)
  status!: ProcessRouteStatus;
}

export class SavedProcessRouteDto extends ProductVersionDto {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(routeCode)
  routeCode!: string;

  @ApiProperty(routeName)
  routeName!: string;
}

export class SavedProcessRouteStepsDto
  extends PickType(SavedProcessRouteDto, ['id', 'version'])
  implements SavedProcessRouteSteps {}

export class ProcessRouteListItemDto extends SavedProcessRouteDto implements ProcessRouteListItem {
  @ApiProperty(routeStatus)
  status!: ProcessRouteStatus;

  @ApiProperty({ type: String, nullable: true })
  processSummary!: string | null;

  @ApiProperty({ type: 'integer', minimum: 0 })
  stepCount!: number;

  @ApiProperty(remark)
  remark!: string | null;

  @ApiProperty(catalogDateTime)
  updatedAt!: string;
}

export class ProcessRoutePageDto
  extends CatalogPageDto
  implements CatalogPage<ProcessRouteListItem>
{
  @ApiProperty({ type: [ProcessRouteListItemDto] })
  items!: ProcessRouteListItemDto[];
}

export class ProcessRouteOptionDto implements ProcessRouteOption {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(routeCode)
  routeCode!: string;

  @ApiProperty(routeName)
  routeName!: string;

  @ApiProperty({ enum: ['enabled'] })
  status!: 'enabled';
}

export class ProcessRouteStepInputDto implements ProcessRouteStepInput {
  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  processStepId!: string;

  @ApiProperty(stepOrder)
  @IsInt()
  @Min(stepOrder.minimum)
  @Max(stepOrder.maximum)
  stepOrder!: number;

  @ApiPropertyOptional({
    ...catalogDatabaseId,
    nullable: true,
    description: '省略或传空值时，沿用标准工序当前的默认 SOP。',
  })
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  sopFileId?: string | null;

  @ApiPropertyOptional({ ...catalogStatus, default: 1 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productStatuses)
  status?: ProductStatus;

  @ApiPropertyOptional(remark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(processRouteMaxLength.remark)
  remark?: string | null;
}

export class ReplaceProcessRouteStepsDto
  extends ProductVersionDto
  implements ReplaceProcessRouteSteps
{
  @ApiProperty({ type: [ProcessRouteStepInputDto], minItems: 1, maxItems: processRouteStepLimit })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(processRouteStepLimit)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ProcessRouteStepInputDto)
  items!: ProcessRouteStepInputDto[];
}

export class CreateProcessRouteDto extends IntersectionType(
  ProcessRouteFieldsDto,
  PartialType(PickType(ReplaceProcessRouteStepsDto, ['items']), { skipNullProperties: false }),
) {}

export class ProcessRouteStepDto implements ProcessRouteStep {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(catalogDatabaseId)
  processStepId!: string;

  @ApiProperty(stepOrder)
  stepOrder!: number;

  @ApiProperty()
  stepCode!: string;

  @ApiProperty()
  stepName!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ ...catalogDatabaseId, nullable: true })
  sopFileId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sopFileName!: string | null;

  @ApiProperty({ type: String, nullable: true, description: '保存路线时的 SOP 文件版本。' })
  sopFileVersionNo!: string | null;

  @ApiProperty(catalogStatus)
  status!: ProductStatus;

  @ApiProperty(remark)
  remark!: string | null;
}

export class ProcessRouteStepsDto extends ProductVersionDto implements ProcessRouteSteps {
  @ApiProperty({ type: [ProcessRouteStepDto] })
  items!: ProcessRouteStepDto[];
}
