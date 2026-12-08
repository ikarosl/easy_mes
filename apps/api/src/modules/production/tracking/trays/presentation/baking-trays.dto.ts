import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsBoolean,
  IsInt,
  Min,
  Max,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { maxBakingTrayBatchSize } from '@mes/contracts/production';
import { toQueryBoolean } from '../../../../../presentation/http/query-transform.js';
import {
  PageDto,
  WorkOrderSearchQueryDto,
  WorkOrderVersionDto,
  databaseId,
  nullableString,
  trimString,
} from '../../../presentation/http/work-order.dto.js';
import { trackingCardNumberMaxLength } from '../../core/domain/tracking.js';
import {
  manualReleaseReasons,
  type TrayReleaseReason,
  type BakingTray,
} from '../application/baking-trays.js';
export class BakingTrayQueryDto extends WorkOrderSearchQueryDto {
  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  occupied?: boolean;
}
export class BakingTrayRemarkDto {
  @ApiProperty({ maxLength: 255 })
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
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
  @MaxLength(trackingCardNumberMaxLength)
  cardNo!: string;
}
export class UnbindBakingTrayDto extends WorkOrderVersionDto {
  @ApiProperty({ enum: [...manualReleaseReasons] })
  @IsIn(manualReleaseReasons)
  reason!: TrayReleaseReason;
}
export class BakingTrayResultDto {
  @ApiProperty(databaseId) id!: string;
}
export class BakingTrayDto extends BakingTrayResultDto implements BakingTray {
  @ApiProperty({ type: String, enum: [...manualReleaseReasons], nullable: true })
  releaseReason!: TrayReleaseReason | null;
  @ApiProperty() trayNo!: string;
  @ApiProperty(nullableString) cardNo!: string | null;
  @ApiProperty() remark!: string;
  @ApiProperty({ type: 'integer' }) version!: number;
}
export class BakingTrayPageDto extends PageDto {
  @ApiProperty({ type: [BakingTrayDto] }) items!: BakingTrayDto[];
}
