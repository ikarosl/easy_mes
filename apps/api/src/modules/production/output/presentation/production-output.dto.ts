import { trackingCardBatchLimit, workOrderQuantityMax } from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  databaseId,
  nullableString,
  PageDto,
  trimString,
  WorkOrderPageQueryDto,
  WorkOrderVersionDto,
} from '../../presentation/http/work-order.dto.js';
import type {
  ConfirmOutputs,
  OutputCard,
  OutputTask,
  ProductionOutputCandidate,
} from '../application/production-outputs.js';

export class OutputCandidateQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({ maxLength: 150, description: '按追踪卡号、卡上条码或烤盘号精确查询。' })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  scan?: string;
}

export class OutputCardDto extends WorkOrderVersionDto implements OutputCard {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  cardId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: workOrderQuantityMax,
    description: '提交时核对整盘数量，不能拆分。',
  })
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity!: number;

  @ApiProperty({ ...nullableString, description: '核对选盘时绑定的烤盘号。未绑定时传 null。' })
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @Matches(/^p-[1-9][0-9]{0,19}$/u)
  trayNo!: string | null;
}

export class ProductionOutputCandidateDto
  extends OutputCardDto
  implements ProductionOutputCandidate
{
  @ApiProperty()
  cardNo!: string;
}

export class ProductionOutputCandidatePageDto extends PageDto implements OutputTask {
  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty()
  taskNo!: string;

  @ApiProperty()
  productCode!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty({ type: 'integer' })
  plannedQuantity!: number;

  @ApiProperty({ type: 'integer', description: '确认产出时提交此任务版本。' })
  version!: number;

  @ApiProperty({ type: [ProductionOutputCandidateDto] })
  items!: ProductionOutputCandidateDto[];
}

export class ConfirmProductionOutputsDto extends WorkOrderVersionDto implements ConfirmOutputs {
  @ApiProperty({ type: [OutputCardDto], minItems: 1, maxItems: trackingCardBatchLimit })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(trackingCardBatchLimit)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OutputCardDto)
  cards!: OutputCardDto[];
}

export class ConfirmProductionOutputsResultDto {
  @ApiProperty({ type: [String], description: '按所选追踪卡顺序返回产出记录 ID。' })
  ids!: string[];
}

export class ProductionOutputIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  outputId!: string;
}
