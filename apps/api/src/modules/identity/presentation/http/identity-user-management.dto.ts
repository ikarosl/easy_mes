import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsString,
  Length,
  ValidateBy,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  IdentityRoleAssignment,
  IdentityUserNames,
  IdentityUserUpdate,
} from '../../application/ports/identity.repository.js';
import {
  identityNameMaxLength,
  identityPasswordLength,
  identityUserBatchLimit,
  identityUserRoleLimit,
  isValidIdentityPassword,
  normalizeIdentityDisplayName,
  normalizeIdentityUsername,
} from '../../domain/identity.js';
import { IdentityPassword, NewPasswordDto } from './auth.dto.js';

const databaseIdItems = { type: 'string', pattern: databaseIdPattern.source } as const;

function DatabaseIdArray(): PropertyDecorator {
  return ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } }, { each: true });
}

class IdentityUserNamesDto implements IdentityUserNames {
  @ApiProperty({ minLength: 1, maxLength: identityNameMaxLength })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeIdentityUsername(value) : value,
  )
  @IsString()
  username!: string;

  @ApiProperty({ minLength: 1, maxLength: identityNameMaxLength })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeIdentityDisplayName(value) : value,
  )
  @IsString()
  displayName!: string;
}

export class CreateIdentityUserDto extends IdentityUserNamesDto {
  @ApiProperty({
    format: 'password',
    writeOnly: true,
    minLength: identityPasswordLength.min,
    maxLength: identityPasswordLength.max,
  })
  @IdentityPassword(isValidIdentityPassword)
  password!: string;

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({
    type: 'array',
    items: databaseIdItems,
    uniqueItems: true,
    maxItems: identityUserRoleLimit,
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(identityUserRoleLimit)
  @DatabaseIdArray()
  roleIds!: string[];
}

export class IdentityUserCreatedDto {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  id!: string;
}

export class UpdateIdentityUserDto extends IdentityUserNamesDto implements IdentityUserUpdate {
  @ApiProperty({ minLength: 1, maxLength: identityNameMaxLength })
  @IsString()
  @Length(1, identityNameMaxLength)
  expectedUsername!: string;

  @ApiProperty({ minLength: 1, maxLength: identityNameMaxLength })
  @IsString()
  @Length(1, identityNameMaxLength)
  expectedDisplayName!: string;
}

export class AssignIdentityUserRolesDto implements IdentityRoleAssignment {
  @ApiProperty({
    type: 'array',
    items: databaseIdItems,
    uniqueItems: true,
    maxItems: identityUserRoleLimit,
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(identityUserRoleLimit)
  @DatabaseIdArray()
  roleIds!: string[];

  @ApiProperty({ type: 'array', items: databaseIdItems, uniqueItems: true })
  @IsArray()
  @ArrayUnique()
  @DatabaseIdArray()
  expectedRoleIds!: string[];
}

export class BatchResetIdentityUserPasswordsDto extends NewPasswordDto {
  @ApiProperty({
    type: 'array',
    items: databaseIdItems,
    uniqueItems: true,
    minItems: 1,
    maxItems: identityUserBatchLimit,
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(1)
  @ArrayMaxSize(identityUserBatchLimit)
  @DatabaseIdArray()
  userIds!: string[];
}
