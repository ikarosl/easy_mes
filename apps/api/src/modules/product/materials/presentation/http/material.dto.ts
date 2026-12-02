import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { AttachmentFileDto } from '../../../../attachment/public.js';
import {
  productAcquireMethods,
  productMaxLength,
  type ProductAcquireMethod,
  type ProductStatus,
} from '../../../domain/product.js';
import { isSpecificationFileIds } from '../../../domain/product-specification-files.js';
import {
  CatalogPageDto,
  CatalogStatusQueryDto,
  ProductVersionDto,
  catalogAcquireMethod,
  catalogDatabaseId,
  catalogDateTime,
  catalogSpecificationFileIds,
  catalogStatus,
  trimString,
} from '../../../presentation/http/catalog.dto.js';
import { ProductSpecValuesDto } from '../../../presentation/http/product.dto.js';
import type { CatalogPage } from '../../../application/ports/product.repository.js';
import type {
  CreatedMaterial,
  MaterialVariantWithSpecificationFiles,
} from '../../application/material.repository.js';
import {
  materialVariantCodeMaxLength,
  materialVariantVersionMax,
  type Material,
  type MaterialListItem,
} from '../../domain/material.js';

const materialCode = { type: String, minLength: 1, maxLength: productMaxLength.itemCode };
const materialName = { type: String, minLength: 1, maxLength: productMaxLength.productName };
const unit = { type: String, minLength: 1, maxLength: productMaxLength.unit };
const materialRemark = { type: String, nullable: true, maxLength: productMaxLength.remark };
const variantRemark = { type: String, nullable: true, maxLength: 255 };
const variantVersion = { type: 'integer' as const, minimum: 0, maximum: materialVariantVersionMax };

export class MaterialListQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.keyword)
  keyword?: string;

  @ApiPropertyOptional({ ...materialCode, description: '精确查询基础编码。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.itemCode)
  materialCode?: string;

  @ApiPropertyOptional(catalogDatabaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  categoryId?: string;

  @ApiPropertyOptional(catalogAcquireMethod)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(productAcquireMethods)
  acquireMethod?: ProductAcquireMethod;
}

class MaterialFieldsDto {
  @ApiProperty(materialName)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.productName)
  materialName!: string;

  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  categoryId!: string;

  @ApiProperty(catalogAcquireMethod)
  @IsIn(productAcquireMethods)
  acquireMethod!: ProductAcquireMethod;

  @ApiPropertyOptional({ type: ProductSpecValuesDto })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ obj, key }) => obj[key] as unknown)
  @IsObject()
  specValues?: ProductSpecValuesDto;

  @ApiPropertyOptional(materialRemark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.remark)
  remark?: string | null;
}

class MaterialVariantVersionNumbersDto {
  @ApiProperty(variantVersion)
  @IsInt()
  @Min(0)
  @Max(materialVariantVersionMax)
  majorVersion!: number;

  @ApiProperty(variantVersion)
  @IsInt()
  @Min(0)
  @Max(materialVariantVersionMax)
  minorVersion!: number;
}

class MaterialVariantSpecificationIdsDto {
  @ApiPropertyOptional({
    ...catalogSpecificationFileIds,
    description: '规格书文件 ID。编辑时省略保留当前关联，提交空数组清空。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'specificationFileIds', validator: { validate: isSpecificationFileIds } })
  specificationFileIds?: string[];
}

class MaterialVariantFieldsDto extends MaterialVariantSpecificationIdsDto {
  @ApiPropertyOptional(variantRemark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(variantRemark.maxLength)
  remark?: string | null;
}

export class CreateFirstMaterialVariantDto extends IntersectionType(
  MaterialVariantFieldsDto,
  PartialType(MaterialVariantVersionNumbersDto, { skipNullProperties: false }),
) {}

export class CreateMaterialDto extends MaterialFieldsDto {
  @ApiProperty(materialCode)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.itemCode)
  materialCode!: string;

  @ApiProperty(unit)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.unit)
  unit!: string;

  @ApiPropertyOptional({
    type: CreateFirstMaterialVariantDto,
    description: '大小版本须一并指定，两项均省略时创建 0-0 版本。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => CreateFirstMaterialVariantDto)
  firstVariant?: CreateFirstMaterialVariantDto;
}

export class UpdateMaterialDto extends IntersectionType(
  PartialType(MaterialFieldsDto, { skipNullProperties: false }),
  ProductVersionDto,
) {}

export class CreateMaterialVariantDto extends IntersectionType(
  MaterialVariantFieldsDto,
  MaterialVariantVersionNumbersDto,
) {
  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialId!: string;
}

export class UpdateMaterialVariantSpecificationDto extends IntersectionType(
  MaterialVariantSpecificationIdsDto,
  ProductVersionDto,
) {}

export class MaterialDto extends ProductVersionDto implements Material {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(materialCode)
  materialCode!: string;

  @ApiProperty(materialName)
  materialName!: string;

  @ApiProperty(catalogDatabaseId)
  categoryId!: string;

  @ApiProperty({ maxLength: productMaxLength.categoryCode })
  categoryCode!: string;

  @ApiProperty({ maxLength: productMaxLength.categoryName })
  categoryName!: string;

  @ApiProperty(unit)
  unit!: string;

  @ApiProperty(catalogAcquireMethod)
  acquireMethod!: ProductAcquireMethod;

  @ApiProperty({ type: ProductSpecValuesDto })
  specValues!: ProductSpecValuesDto;

  @ApiProperty(catalogStatus)
  status!: ProductStatus;

  @ApiProperty(materialRemark)
  remark!: string | null;

  @ApiProperty(catalogDateTime)
  createdAt!: string;

  @ApiProperty(catalogDateTime)
  updatedAt!: string;
}

export class MaterialListItemDto extends MaterialDto implements MaterialListItem {
  @ApiProperty({ type: 'integer', minimum: 0 })
  variantCount!: number;

  @ApiProperty({ ...catalogDatabaseId, nullable: true })
  matchedVariantId!: string | null;
}

export class MaterialPageDto extends CatalogPageDto implements CatalogPage<MaterialListItem> {
  @ApiProperty({ type: [MaterialListItemDto] })
  items!: MaterialListItemDto[];
}

export class MaterialVariantDto
  extends ProductVersionDto
  implements MaterialVariantWithSpecificationFiles
{
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(catalogDatabaseId)
  materialId!: string;

  @ApiProperty(materialCode)
  materialCode!: string;

  @ApiProperty(materialName)
  materialName!: string;

  @ApiProperty(variantVersion)
  majorVersion!: number;

  @ApiProperty(variantVersion)
  minorVersion!: number;

  @ApiProperty({ minLength: 1, maxLength: materialVariantCodeMaxLength })
  variantCode!: string;

  @ApiProperty(catalogSpecificationFileIds)
  specificationFileIds!: string[];

  @ApiProperty({ type: [AttachmentFileDto], maxItems: SPECIFICATION_FILE_MAX_COUNT })
  specificationFiles!: AttachmentFileDto[];

  @ApiProperty(catalogStatus)
  status!: ProductStatus;

  @ApiProperty(variantRemark)
  remark!: string | null;

  @ApiProperty(catalogDateTime)
  createdAt!: string;

  @ApiProperty(catalogDateTime)
  updatedAt!: string;
}

export class CreateMaterialResultDto implements CreatedMaterial {
  @ApiProperty({ type: MaterialDto })
  material!: MaterialDto;

  @ApiProperty({ type: MaterialVariantDto })
  variant!: MaterialVariantDto;
}
