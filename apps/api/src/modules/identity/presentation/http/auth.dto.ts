import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, ValidateBy } from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  identityNameMaxLength,
  identityPasswordLength,
  isValidIdentityPassword,
  isValidIdentityPasswordInput,
  normalizeIdentityUsername,
} from '../../domain/identity.js';

export function IdentityPassword(validate: (password: string) => boolean): PropertyDecorator {
  return ValidateBy({
    name: 'identityPassword',
    validator: {
      validate: (value: unknown): boolean => typeof value === 'string' && validate(value),
    },
  });
}

export class LoginDto {
  @ApiProperty({ minLength: 1, maxLength: identityNameMaxLength })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeIdentityUsername(value) : value,
  )
  @IsString()
  username!: string;

  @ApiProperty({
    format: 'password',
    writeOnly: true,
    minLength: 1,
    maxLength: identityPasswordLength.max,
  })
  @IdentityPassword(isValidIdentityPasswordInput)
  password!: string;
}

export class NewPasswordDto {
  @ApiProperty({
    format: 'password',
    writeOnly: true,
    minLength: identityPasswordLength.min,
    maxLength: identityPasswordLength.max,
  })
  @IdentityPassword(isValidIdentityPassword)
  newPassword!: string;
}

export class ChangePasswordDto extends NewPasswordDto {
  @ApiProperty({
    format: 'password',
    writeOnly: true,
    minLength: 1,
    maxLength: identityPasswordLength.max,
  })
  @IdentityPassword(isValidIdentityPasswordInput)
  currentPassword!: string;
}

export class IdentityUserIdParamDto {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class IdentityUserDto {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  id!: string;

  @ApiProperty()
  username!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty({ type: [String] })
  permissions!: readonly string[];
}

export class AuthSessionDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty({ type: IdentityUserDto })
  user!: IdentityUserDto;
}
