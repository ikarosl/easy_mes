import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min, ValidateBy } from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  identityUserPageDefaults,
  identityUserPageSizeMax,
} from '../../application/identity.service.js';
import type {
  IdentityRoleOption,
  IdentityUserListItem,
  IdentityUserPage,
} from '../../application/ports/identity.repository.js';
import {
  identityNameMaxLength,
  identityUserStatuses,
  type IdentityUserStatus,
} from '../../domain/identity.js';

const toQueryInteger = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;

const trimQueryText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class ListIdentityUsersQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: Number.MAX_SAFE_INTEGER,
    default: identityUserPageDefaults.page,
  })
  @IsOptional()
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: identityUserPageSizeMax,
    default: identityUserPageDefaults.pageSize,
  })
  @IsOptional()
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(identityUserPageSizeMax)
  pageSize?: number;

  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @IsOptional()
  @Transform(trimQueryText)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  keyword?: string;

  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @IsOptional()
  @Transform(trimQueryText)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  username?: string;

  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @IsOptional()
  @Transform(trimQueryText)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  displayName?: string;

  @ApiPropertyOptional({ pattern: databaseIdPattern.source, example: '1' })
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  roleId?: string;

  @ApiPropertyOptional({ enum: identityUserStatuses })
  @IsOptional()
  @IsEnum(identityUserStatuses)
  status?: IdentityUserStatus;
}

export class IdentityRoleOptionDto implements IdentityRoleOption {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class IdentityUserListItemDto implements IdentityUserListItem {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  id!: string;

  @ApiProperty()
  username!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ type: [IdentityRoleOptionDto] })
  roles!: IdentityRoleOptionDto[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-01-01T09:00:00.000+08:00',
  })
  lastLoginAt!: string | null;
}

export class IdentityUserPageDto implements IdentityUserPage {
  @ApiProperty({ type: [IdentityUserListItemDto] })
  items!: IdentityUserListItemDto[];

  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: identityUserPageSizeMax })
  pageSize!: number;
}
