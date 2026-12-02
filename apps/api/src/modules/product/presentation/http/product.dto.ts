import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import { AttachmentFileDto } from '../../../attachment/public.js';
import type {
  CatalogPage,
  ProductWithSpecificationFiles,
} from '../../application/ports/product.repository.js';
import {
  finishedProductKind,
  productAcquireMethods,
  productMaxLength,
  productStatuses,
  type ProductAcquireMethod,
  type ProductStatus,
} from '../../domain/product.js';
import {
  productSpecColumnKey,
  productSpecLimits,
  type ProductSpecColumn,
  type ProductSpecValues,
} from '../../domain/product-spec-values.js';
import { isSpecificationFileIds } from '../../domain/product-specification-files.js';
import {
  CatalogPageDto,
  CatalogStatusQueryDto,
  ProductVersionDto,
  catalogDatabaseId,
  catalogDateTime,
  catalogItemKind,
  catalogStatus,
  trimString,
} from './catalog.dto.js';

const itemCode = { type: String, minLength: 1, maxLength: productMaxLength.itemCode };
const name = { type: String, minLength: 1, maxLength: productMaxLength.productName };
const unit = { type: String, minLength: 1, maxLength: productMaxLength.unit };
const remark = { type: String, nullable: true, maxLength: productMaxLength.remark };
const acquireMethod = { enum: [...productAcquireMethods], enumName: 'ProductAcquireMethod' };
const specificationFileIds = {
  type: 'array' as const,
  items: { type: 'string', pattern: databaseIdPattern.source },
  maxItems: SPECIFICATION_FILE_MAX_COUNT,
  uniqueItems: true,
};

export class ProductListQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.keyword)
  keyword?: string;

  @ApiPropertyOptional(catalogDatabaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  categoryId?: string;

  @ApiPropertyOptional(acquireMethod)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productAcquireMethods)
  acquireMethod?: ProductAcquireMethod;
}

export class ProductSpecColumnDto implements ProductSpecColumn {
  @ApiProperty({ pattern: productSpecColumnKey.source })
  key!: string;

  @ApiProperty({ minLength: 1, maxLength: productSpecLimits.columnLabel })
  label!: string;
}

export class ProductSpecValuesDto implements ProductSpecValues {
  @ApiProperty({ type: [ProductSpecColumnDto], maxItems: productSpecLimits.columns })
  columns!: ProductSpecColumnDto[];

  @ApiProperty({
    type: 'array',
    maxItems: productSpecLimits.rows,
    items: {
      type: 'object',
      additionalProperties: { type: 'string', maxLength: productSpecLimits.cell },
    },
  })
  rows!: Record<string, string>[];
}

class ProductFieldsDto {
  @ApiProperty(name)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.productName)
  productName!: string;

  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  categoryId!: string;

  @ApiProperty(acquireMethod)
  @IsIn(productAcquireMethods)
  acquireMethod!: ProductAcquireMethod;

  @ApiPropertyOptional({ type: ProductSpecValuesDto })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ obj, key }) => obj[key] as unknown)
  @IsObject()
  specValues?: ProductSpecValuesDto;

  @ApiPropertyOptional({
    ...specificationFileIds,
    description: '规格书文件 ID。编辑时省略保留当前关联，提交空数组清空。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'specificationFileIds', validator: { validate: isSpecificationFileIds } })
  specificationFileIds?: string[];

  @ApiPropertyOptional(remark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.remark)
  remark?: string | null;
}

export class CreateProductDto extends ProductFieldsDto {
  @ApiProperty(itemCode)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.itemCode)
  itemCode!: string;

  @ApiProperty(unit)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.unit)
  unit!: string;

  @ApiPropertyOptional({ ...catalogStatus, default: 1 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productStatuses)
  status?: ProductStatus;
}

export class UpdateProductDto extends IntersectionType(
  PartialType(ProductFieldsDto, { skipNullProperties: false }),
  ProductVersionDto,
) {}

export class ProductDto extends ProductVersionDto implements ProductWithSpecificationFiles {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(itemCode)
  itemCode!: string;

  @ApiProperty(name)
  productName!: string;

  @ApiProperty(catalogDatabaseId)
  categoryId!: string;

  @ApiProperty({ maxLength: productMaxLength.categoryCode })
  categoryCode!: string;

  @ApiProperty({ maxLength: productMaxLength.categoryName })
  categoryName!: string;

  @ApiProperty(catalogItemKind)
  itemKind!: typeof finishedProductKind;

  @ApiProperty(unit)
  unit!: string;

  @ApiProperty(acquireMethod)
  acquireMethod!: ProductAcquireMethod;

  @ApiProperty({ type: ProductSpecValuesDto })
  specValues!: ProductSpecValuesDto;

  @ApiProperty(specificationFileIds)
  specificationFileIds!: string[];

  @ApiProperty({ type: [AttachmentFileDto], maxItems: SPECIFICATION_FILE_MAX_COUNT })
  specificationFiles!: AttachmentFileDto[];

  @ApiProperty(catalogStatus)
  status!: ProductStatus;

  @ApiProperty(remark)
  remark!: string | null;

  @ApiProperty(catalogDateTime)
  createdAt!: string;

  @ApiProperty(catalogDateTime)
  updatedAt!: string;
}

export class ProductPageDto
  extends CatalogPageDto
  implements CatalogPage<ProductWithSpecificationFiles>
{
  @ApiProperty({ type: [ProductDto] })
  items!: ProductDto[];
}
