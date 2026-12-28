import { ApiProperty, ApiPropertyOptional, OmitType, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  personnelCategories,
  personnelStatuses,
  personnelTextLimit,
  type PersonnelCategory,
  type PersonnelStatus,
} from '@mes/contracts/personnel';
import type {
  PersonnelCreated,
  PersonnelInput,
  PersonnelItem,
  PersonnelOption,
} from '../../application/tracking-personnel-directory.js';
import { ListIdentityUsersQueryDto } from './identity-user-list.dto.js';
import { identityUserPageSizeMax } from '../../application/identity.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
class PersonnelSearchQueryDto extends PickType(ListIdentityUsersQueryDto, ['page', 'pageSize']) {
  @ApiPropertyOptional({ type: String, maxLength: personnelTextLimit.keyword })
  @ValidateIf((_o, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @MaxTextLength(personnelTextLimit.keyword)
  keyword?: string;

  @ApiPropertyOptional({ enum: personnelCategories })
  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(personnelCategories)
  category?: PersonnelCategory;
}
export class PersonnelOptionQueryDto extends PersonnelSearchQueryDto {
  @ApiPropertyOptional({
    description: `按逗号分隔的现场人员 ID 查询，最多 ${identityUserPageSizeMax} 个。与关键字、类别同时生效。`,
    example: '1,2',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @ValidateBy({
    name: 'personnelIds',
    validator: {
      validate(value: unknown) {
        if (typeof value !== 'string') return false;
        const ids = value.split(',');
        return ids.length <= identityUserPageSizeMax && ids.every(isDatabaseId);
      },
    },
  })
  ids?: string;
}
export class PersonnelListQueryDto extends PersonnelSearchQueryDto {
  @ApiPropertyOptional({ enum: personnelStatuses })
  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(personnelStatuses)
  status?: PersonnelStatus;
}
export class SavePersonnelDto implements PersonnelInput {
  @ApiProperty({ type: String, maxLength: personnelTextLimit.code })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(personnelTextLimit.code)
  code!: string;
  @ApiProperty({ type: String, maxLength: personnelTextLimit.name })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(personnelTextLimit.name)
  name!: string;
  @ApiProperty({ enum: personnelCategories })
  @IsIn(personnelCategories)
  category!: PersonnelCategory;
  @ApiProperty({ enum: personnelStatuses }) @IsIn(personnelStatuses) status!: PersonnelStatus;
}
export class UpdatePersonnelDto extends OmitType(SavePersonnelDto, ['code']) {
  @ApiProperty({ type: 'integer', minimum: 1 }) @IsInt() @Min(1) @Max(4294967294) version!: number;
}
export class PersonnelOptionDto implements PersonnelOption {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) code!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ enum: personnelCategories }) category!: PersonnelCategory;
}
export class PersonnelCreatedDto
  extends PickType(PersonnelOptionDto, ['id'])
  implements PersonnelCreated {}
export class PersonnelItemDto extends PersonnelOptionDto implements PersonnelItem {
  @ApiProperty({ enum: personnelStatuses }) status!: PersonnelStatus;
  @ApiProperty({ type: 'integer' }) version!: number;
}
export class PersonnelOptionPageDto {
  @ApiProperty({ type: [PersonnelOptionDto] }) items!: PersonnelOptionDto[];
  @ApiProperty({ type: 'integer' }) total!: number;
  @ApiProperty({ type: 'integer' }) page!: number;
  @ApiProperty({ type: 'integer' }) pageSize!: number;
}
export class PersonnelPageDto extends OmitType(PersonnelOptionPageDto, ['items']) {
  @ApiProperty({ type: [PersonnelItemDto] }) items!: PersonnelItemDto[];
}
