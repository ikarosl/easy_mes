import { processStepTypes, type ProcessStepType } from '@mes/contracts/production';
import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  OmitType,
  PartialType,
  PickType,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, ValidateBy, ValidateIf } from 'class-validator';
import { MaxTextLength } from '../../../../../common/http/max-text-length.js';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import type { CatalogPage } from '../../../application/ports/product.repository.js';
import { productMaxLength } from '../../../domain/product.js';
import {
  CatalogPageDto,
  CatalogStatusQueryDto,
  ProductStatusUpdateDto,
  ProductVersionDto,
  catalogDatabaseId,
  catalogDateTime,
  trimString,
} from '../../../presentation/http/catalog.dto.js';
import type {
  ProcessStepSopChange,
  SavedProcessStep,
  UpdateProcessStep,
} from '../../application/process-step.repository.js';
import {
  processStepMaxLength,
  type ProcessStepFields,
  type ProcessStepOption,
  type ProcessStepWithSop,
} from '../../domain/process-step.js';

export class ProcessStepQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional({ enum: processStepTypes, enumName: 'ProcessStepType' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(processStepTypes)
  stepType?: ProcessStepType;

  @ApiPropertyOptional({ type: String, maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(productMaxLength.keyword)
  keyword?: string;
}

class ProcessStepFieldsDto
  extends PickType(ProductStatusUpdateDto, ['status'])
  implements ProcessStepFields
{
  @ApiProperty({ type: String, minLength: 1, maxLength: processStepMaxLength.code })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(processStepMaxLength.code)
  stepCode!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: processStepMaxLength.name })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(processStepMaxLength.name)
  stepName!: string;

  @ApiProperty({ enum: processStepTypes, enumName: 'ProcessStepType' })
  @IsIn(processStepTypes)
  stepType!: ProcessStepType;

  @ApiProperty({ type: String, nullable: true, maxLength: processStepMaxLength.description })
  @Transform(trimString)
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @MaxTextLength(processStepMaxLength.description)
  description!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: processStepMaxLength.remark,
  })
  @Transform(trimString)
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @MaxTextLength(processStepMaxLength.remark)
  remark!: string | null;
}

export class CreateProcessStepDto extends IntersectionType(
  OmitType(ProcessStepFieldsDto, ['description', 'remark', 'stepType']),
  PartialType(PickType(ProcessStepFieldsDto, ['description', 'remark', 'stepType']), {
    skipNullProperties: false,
  }),
) {}

export class UpdateProcessStepDto
  extends IntersectionType(
    PartialType(ProcessStepFieldsDto, { skipNullProperties: false }),
    ProductVersionDto,
  )
  implements UpdateProcessStep {}

export class SetProcessStepDefaultSopDto extends ProductVersionDto implements ProcessStepSopChange {
  @ApiProperty({ ...catalogDatabaseId, nullable: true, description: '传 null 解除默认 SOP。' })
  @ValidateIf((_object, value) => value !== null)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  fileId!: string | null;
}

export class UploadProcessStepSopDto extends ProductVersionDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value,
  )
  declare version: number;
}

export class UploadProcessStepSopFormDto extends UploadProcessStepSopDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file!: string;
}

export class ProcessStepOptionDto
  extends PickType(ProcessStepFieldsDto, ['stepCode', 'stepName', 'description'])
  implements ProcessStepOption
{
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty({ ...catalogDatabaseId, nullable: true })
  defaultSopFileId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sopFileName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sopFileVersionNo!: string | null;
}

export class ProcessStepDto
  extends IntersectionType(
    ProcessStepOptionDto,
    IntersectionType(
      PickType(ProcessStepFieldsDto, ['remark', 'stepType']),
      ProductStatusUpdateDto,
    ),
  )
  implements ProcessStepWithSop
{
  @ApiProperty(catalogDateTime)
  createdAt!: string;

  @ApiProperty(catalogDateTime)
  updatedAt!: string;
}

export class SavedProcessStepDto
  extends PickType(ProcessStepDto, ['id', 'version', 'stepCode', 'stepName'])
  implements SavedProcessStep {}

export class ProcessStepPageDto extends CatalogPageDto implements CatalogPage<ProcessStepDto> {
  @ApiProperty({ type: [ProcessStepDto] })
  items!: ProcessStepDto[];
}
