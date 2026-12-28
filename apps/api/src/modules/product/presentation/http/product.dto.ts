import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, ValidateBy, ValidateIf } from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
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
import { isSpecificationFileIds } from '../../domain/product-specification-files.js';
import {
  CatalogPageDto,
  SpecificationFileDto,
  CatalogStatusQueryDto,
  ProductVersionDto,
  catalogAcquireMethod,
  catalogDatabaseId,
  catalogDateTime,
  catalogItemKind,
  catalogSpecificationFileIds,
  catalogSpecValues,
  catalogStatus,
  trimString,
} from './catalog.dto.js';

const itemCode = { type: String, minLength: 1, maxLength: productMaxLength.itemCode };
const name = { type: String, minLength: 1, maxLength: productMaxLength.productName };
const unit = { type: String, minLength: 1, maxLength: productMaxLength.unit };
const remark = { type: String, nullable: true, maxLength: productMaxLength.remark };

export class ProductListQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(productMaxLength.keyword)
  keyword?: string;

  @ApiPropertyOptional(catalogDatabaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  categoryId?: string;

  @ApiPropertyOptional(catalogAcquireMethod)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productAcquireMethods)
  acquireMethod?: ProductAcquireMethod;
}

class ProductFieldsDto {
  @ApiProperty(name)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(productMaxLength.productName)
  productName!: string;

  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  categoryId!: string;

  @ApiProperty(catalogAcquireMethod)
  @IsIn(productAcquireMethods)
  acquireMethod!: ProductAcquireMethod;

  @ApiPropertyOptional(catalogSpecValues)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxTextLength(productMaxLength.specValues)
  specValues?: string;

  @ApiPropertyOptional({
    ...catalogSpecificationFileIds,
    description: '规格书文件 ID。编辑时省略保留当前关联，提交空数组清空。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'specificationFileIds', validator: { validate: isSpecificationFileIds } })
  specificationFileIds?: string[];

  @ApiPropertyOptional(remark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(productMaxLength.remark)
  remark?: string | null;
}

export class CreateProductDto extends ProductFieldsDto {
  @ApiProperty(itemCode)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(productMaxLength.itemCode)
  itemCode!: string;

  @ApiProperty(unit)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(productMaxLength.unit)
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

export class SavedProductDto extends ProductVersionDto {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(itemCode)
  itemCode!: string;

  @ApiProperty(name)
  productName!: string;
}

export class ProductDto extends SavedProductDto implements ProductWithSpecificationFiles {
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

  @ApiProperty(catalogAcquireMethod)
  acquireMethod!: ProductAcquireMethod;

  @ApiProperty(catalogSpecValues)
  specValues!: string;

  @ApiProperty(catalogSpecificationFileIds)
  specificationFileIds!: string[];

  @ApiProperty({ type: [SpecificationFileDto], maxItems: SPECIFICATION_FILE_MAX_COUNT })
  specificationFiles!: SpecificationFileDto[];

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
