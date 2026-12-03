import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateBy,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  SupplierPage,
  UpdateSupplierCommand,
} from '../../application/ports/supplier.repository.js';
import { supplierPageDefaults, supplierPageSizeMax } from '../../application/supplier.service.js';
import { type Supplier, supplierNameMaxLength, supplierVersionMax } from '../../domain/supplier.js';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const toQueryInteger = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;

export class PurchasePageQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: Number.MAX_SAFE_INTEGER,
    default: supplierPageDefaults.page,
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
    maximum: supplierPageSizeMax,
    default: supplierPageDefaults.pageSize,
  })
  @IsOptional()
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(supplierPageSizeMax)
  pageSize?: number;
}

export class SupplierQueryDto extends PurchasePageQueryDto {
  @ApiPropertyOptional({ maxLength: supplierNameMaxLength })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(supplierNameMaxLength)
  keyword?: string;
}

export class SupplierIdParamDto {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class CreateSupplierDto {
  @ApiProperty({ minLength: 1, maxLength: supplierNameMaxLength })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(supplierNameMaxLength)
  supplierName!: string;
}

export class UpdateSupplierDto extends CreateSupplierDto implements UpdateSupplierCommand {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: supplierVersionMax })
  @IsInt()
  @Min(1)
  @Max(supplierVersionMax)
  version!: number;
}

export class SupplierItemDto extends UpdateSupplierDto implements Supplier {
  @ApiProperty({ pattern: databaseIdPattern.source, example: '1' })
  id!: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T09:00:00.000+08:00' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T09:00:00.000+08:00' })
  updatedAt!: string;
}

export class SupplierPageDto implements SupplierPage {
  @ApiProperty({ type: [SupplierItemDto] })
  items!: SupplierItemDto[];

  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: supplierPageSizeMax })
  pageSize!: number;
}
