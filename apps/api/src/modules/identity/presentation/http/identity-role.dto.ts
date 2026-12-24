import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsNotEmpty,
  Max,
  Min,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { identityNameMaxLength } from '../../domain/identity.js';
import {
  identityRoleStatuses,
  identityRoleDescriptionMaxLength,
  identityRoleNameMaxLength,
  identityRoleVersionMax,
  type IdentityRoleStatus,
} from '../../domain/identity-role.js';
import { ListIdentityUsersQueryDto } from './identity-user-list.dto.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ListIdentityRolesQueryDto extends PickType(ListIdentityUsersQueryDto, [
  'page',
  'pageSize',
  'status',
] as const) {
  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  description?: string;

  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  name?: string;

  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  code?: string;
}

export class CreateIdentityRoleDto {
  @ApiProperty({ minLength: 1, maxLength: identityRoleNameMaxLength })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(identityRoleNameMaxLength)
  name!: string;

  @ApiProperty({ minLength: 1, maxLength: identityNameMaxLength })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(identityNameMaxLength)
  code!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: identityRoleDescriptionMaxLength,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxTextLength(identityRoleDescriptionMaxLength)
  description?: string | null;

  @ApiProperty({ enum: identityRoleStatuses })
  @IsEnum(identityRoleStatuses)
  status!: IdentityRoleStatus;
}

export class IdentityRoleVersionDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: identityRoleVersionMax })
  @IsInt()
  @Min(1)
  @Max(identityRoleVersionMax)
  version!: number;
}

export class DeleteIdentityRoleQueryDto extends IdentityRoleVersionDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value,
  )
  declare version: number;
}

export class UpdateIdentityRoleDto extends IntersectionType(
  CreateIdentityRoleDto,
  IdentityRoleVersionDto,
) {}

export class SetIdentityRolePermissionsDto extends IdentityRoleVersionDto {
  @ApiProperty({ type: [String], uniqueItems: true })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissionCodes!: string[];
}

export class IdentityRoleListItemDto extends IdentityRoleVersionDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) code!: string | null;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ enum: identityRoleStatuses }) status!: IdentityRoleStatus;
  @ApiProperty({ type: 'integer', minimum: 0 }) userCount!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
}

export class IdentityRolePageDto {
  @ApiProperty({ type: [IdentityRoleListItemDto] }) items!: IdentityRoleListItemDto[];
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
  @ApiProperty({ type: 'integer', minimum: 1 }) page!: number;
  @ApiProperty({ type: 'integer', minimum: 1 }) pageSize!: number;
}

export class IdentityRoleCatalogEntryDto {
  @ApiPropertyOptional({ description: '上级目录，如系统管理' }) parentGroup?: string;
  @ApiProperty() group!: string;
  @ApiProperty() name!: string;
  @ApiProperty() code!: string;
}

export class IdentityRoleTemplateDto {
  @ApiProperty() name!: string;
  @ApiProperty() code!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ type: [String] }) permissionCodes!: string[];
}

export class IdentityRolePermissionSetDto extends IdentityRoleVersionDto {
  @ApiProperty({ type: [String] }) permissionCodes!: string[];
  @ApiProperty({ type: [IdentityRoleCatalogEntryDto] }) catalog!: IdentityRoleCatalogEntryDto[];
  @ApiProperty({
    type: [IdentityRoleTemplateDto],
    description: '当前账号可完整授予的岗位权限模板。',
  })
  templates!: IdentityRoleTemplateDto[];
}

export class IdentityRoleCreatedDto {
  @ApiProperty() id!: string;
}
