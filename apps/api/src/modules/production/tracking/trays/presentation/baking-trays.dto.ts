import { MaxTextLength } from '../../../../../common/http/max-text-length.js';
import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, Min, Max, IsNotEmpty, IsString, ValidateIf } from 'class-validator';
import { bakingTrayRemarkMaxLength, maxBakingTrayBatchSize } from '@mes/contracts/production';
import { toQueryBoolean } from '../../../../../presentation/http/query-transform.js';
import {
  PageDto,
  WorkOrderPageQueryDto,
  WorkOrderVersionDto,
  databaseId,
  nullableString,
  trimString,
} from '../../../presentation/http/work-order.dto.js';
import { trackingCardNumberMaxLength } from '../../core/domain/tracking.js';
import type { BakingTray } from '../application/baking-trays.js';
export class BakingTrayQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({ maxLength: trackingCardNumberMaxLength })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(trackingCardNumberMaxLength)
  keyword?: string;

  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  occupied?: boolean;
}
export class BakingTrayRemarkDto {
  @ApiProperty({ maxLength: bakingTrayRemarkMaxLength })
  @Transform(trimString)
  @IsString()
  @MaxTextLength(bakingTrayRemarkMaxLength)
  remark!: string;
}
export class EditBakingTrayDto extends IntersectionType(WorkOrderVersionDto, BakingTrayRemarkDto) {}
export class RegisterBakingTrayBatchDto extends BakingTrayRemarkDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxBakingTrayBatchSize })
  @IsInt()
  @Min(1)
  @Max(maxBakingTrayBatchSize)
  quantity!: number;
}
export class BakingTrayBatchResultDto {
  @ApiProperty({ type: [String], description: '按登记顺序返回本次分配的烤盘 ID' })
  ids!: string[];
}
export class BindBakingTrayDto extends WorkOrderVersionDto {
  @ApiProperty({ maxLength: trackingCardNumberMaxLength })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(trackingCardNumberMaxLength)
  cardNo!: string;
}
export class BakingTrayResultDto {
  @ApiProperty(databaseId) id!: string;
}
export class BakingTrayDto extends BakingTrayResultDto implements BakingTray {
  @ApiProperty() trayNo!: string;
  @ApiProperty(nullableString) cardNo!: string | null;
  @ApiProperty() remark!: string;
  @ApiProperty({ type: 'integer' }) version!: number;
}
export class BakingTrayPageDto extends PageDto {
  @ApiProperty({ type: [BakingTrayDto] }) items!: BakingTrayDto[];
}
