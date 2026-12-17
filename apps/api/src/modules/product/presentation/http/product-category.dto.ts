import { ApiProperty, ApiPropertyOptional, IntersectionType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  CatalogPage,
  UpdateProductCategory,
} from '../../application/ports/product.repository.js';
import {
  productCategoryKinds,
  productMaxLength,
  productStatuses,
  type ProductCategory,
  type ProductCategoryDetail,
  type ProductCategoryKind,
  type ProductCategoryOption,
  type ProductStatus,
} from '../../domain/product.js';
import {
  CatalogPageDto,
  CatalogStatusQueryDto,
  ProductVersionDto,
  catalogDatabaseId,
  catalogDateTime,
  catalogStatus,
  trimString,
} from './catalog.dto.js';

const categoryCode = { type: String, minLength: 1, maxLength: productMaxLength.categoryCode };
const categoryName = { type: String, minLength: 1, maxLength: productMaxLength.categoryName };
const categoryItemKind = { enum: [...productCategoryKinds], enumName: 'ProductCategoryKind' };
const parentId = { ...catalogDatabaseId, nullable: true };
const remark = { type: String, nullable: true, maxLength: productMaxLength.remark };

class ProductCategoryKindQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional(categoryItemKind)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productCategoryKinds)
  itemKind?: ProductCategoryKind;
}

export class ProductCategoryQueryDto extends ProductCategoryKindQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.categoryCode })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.categoryCode)
  categoryCode?: string;

  @ApiPropertyOptional({ maxLength: productMaxLength.categoryName })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.categoryName)
  categoryName?: string;
}

export class ProductCategoryOptionsQueryDto extends ProductCategoryKindQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.keyword)
  keyword?: string;
}

class ProductCategoryFieldsDto {
  @ApiProperty(categoryItemKind)
  @IsIn(productCategoryKinds)
  itemKind!: ProductCategoryKind;

  @ApiProperty(categoryCode)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.categoryCode)
  categoryCode!: string;

  @ApiProperty(categoryName)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.categoryName)
  categoryName!: string;

  @ApiPropertyOptional(parentId)
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  parentId?: string | null;

  @ApiPropertyOptional(remark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.remark)
  remark?: string | null;
}

export class CreateProductCategoryDto extends ProductCategoryFieldsDto {
  @ApiPropertyOptional({ ...catalogStatus, default: 1 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productStatuses)
  status?: ProductStatus;
}

export class UpdateProductCategoryDto
  extends IntersectionType(
    PartialType(ProductCategoryFieldsDto, { skipNullProperties: false }),
    ProductVersionDto,
  )
  implements UpdateProductCategory {}

export class ProductCategoryOptionDto implements ProductCategoryOption {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(parentId)
  parentId!: string | null;

  @ApiProperty(categoryCode)
  categoryCode!: string;

  @ApiProperty(categoryName)
  categoryName!: string;

  @ApiProperty(categoryItemKind)
  itemKind!: ProductCategoryKind;

  @ApiProperty(catalogStatus)
  status!: ProductStatus;
}

export class ProductCategoryDto
  extends IntersectionType(ProductCategoryOptionDto, ProductVersionDto)
  implements ProductCategory
{
  @ApiProperty(remark)
  remark!: string | null;

  @ApiProperty(catalogDateTime)
  createdAt!: string;

  @ApiProperty(catalogDateTime)
  updatedAt!: string;
}

export class ProductCategoryDetailDto extends ProductCategoryDto implements ProductCategoryDetail {
  @ApiProperty({
    type: String,
    nullable: true,
    description: '不能修改对象类型的原因。可修改时为 null。',
  })
  itemKindChangeBlockedReason!: string | null;
}

export class ProductCategoryPageDto extends CatalogPageDto implements CatalogPage<ProductCategory> {
  @ApiProperty({ type: [ProductCategoryDto] })
  items!: ProductCategoryDto[];
}

export class ProductCategoryOptionPageDto
  extends CatalogPageDto
  implements CatalogPage<ProductCategoryOption>
{
  @ApiProperty({ type: [ProductCategoryOptionDto] })
  items!: ProductCategoryOptionDto[];
}
