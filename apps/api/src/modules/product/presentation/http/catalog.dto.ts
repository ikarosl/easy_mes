import { catalogTextLength } from '@mes/contracts/product';
import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, Max, Min, ValidateBy, ValidateIf } from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import { catalogPageDefaults, catalogPageSizeMax } from '../../application/catalog-input.js';
import {
  finishedProductKind,
  productAcquireMethods,
  productMaxLength,
  productStatuses,
  productVersionMax,
  type ProductStatus,
  type ProductStatusChange,
} from '../../domain/product.js';

export const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const toQueryInteger = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;

export const catalogDatabaseId = { type: String, pattern: databaseIdPattern.source, example: '1' };
export const catalogDateTime = {
  type: String,
  format: 'date-time',
  example: '2026-12-01T09:00:00.000+08:00',
};
export const catalogStatus = { enum: [...productStatuses], enumName: 'ProductStatus' };
export const catalogItemKind = { enum: [finishedProductKind], enumName: 'ProductItemKind' };
export const catalogAcquireMethod = {
  enum: [...productAcquireMethods],
  enumName: 'ProductAcquireMethod',
};
export const catalogSpecValues = { type: String, maxLength: productMaxLength.specValues };

export function IsCatalogSpecValues(): PropertyDecorator {
  return ValidateBy({
    name: 'catalogSpecValues',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && catalogTextLength(value) <= productMaxLength.specValues,
    },
  });
}

export const catalogSpecificationFileIds = {
  type: 'array' as const,
  items: { type: 'string', pattern: databaseIdPattern.source },
  maxItems: SPECIFICATION_FILE_MAX_COUNT,
  uniqueItems: true,
};

const page = { type: 'integer' as const, minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const pageSize = { type: 'integer' as const, minimum: 1, maximum: catalogPageSizeMax };
const version = { type: 'integer' as const, minimum: 1, maximum: productVersionMax };

export class CatalogIdParamDto {
  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class CatalogPageQueryDto {
  @ApiPropertyOptional({ ...page, default: catalogPageDefaults.page })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;

  @ApiPropertyOptional({ ...pageSize, default: catalogPageDefaults.pageSize })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(catalogPageSizeMax)
  pageSize?: number;
}

export class CatalogStatusQueryDto extends CatalogPageQueryDto {
  @ApiPropertyOptional(catalogStatus)
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryInteger)
  @IsIn(productStatuses)
  status?: ProductStatus;
}

export class CatalogPageDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty(page)
  page!: number;

  @ApiProperty(pageSize)
  pageSize!: number;
}

export class ProductVersionDto {
  @ApiProperty(version)
  @IsInt()
  @Min(1)
  @Max(productVersionMax)
  version!: number;
}

export class ProductStatusUpdateDto extends ProductVersionDto implements ProductStatusChange {
  @ApiProperty(catalogStatus)
  @IsIn(productStatuses)
  status!: ProductStatus;
}
