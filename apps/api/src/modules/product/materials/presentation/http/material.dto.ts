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
import type { MaterialWithFiles } from '../../application/material.repository.js';

const materialCode = { type: String, minLength: 1, maxLength: productMaxLength.itemCode };
const materialName = { type: String, minLength: 1, maxLength: productMaxLength.productName };
const unit = { type: String, minLength: 1, maxLength: productMaxLength.unit };
const materialRemark = { type: String, nullable: true, maxLength: productMaxLength.remark };

export class MaterialListQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(productMaxLength.keyword)
  keyword?: string;

  @ApiPropertyOptional({ ...materialCode, description: '精确查询物料编码。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.itemCode)
  materialCode?: string;

  @ApiPropertyOptional({ ...materialCode, description: '按编码前缀查找相似物料，含停用物料。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(productMaxLength.itemCode)
  codePrefix?: string;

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

  @ApiPropertyOptional({
    ...catalogSpecificationFileIds,
    description: '规格书文件 ID。编辑时省略保留当前关联，提交空数组清空。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'specificationFileIds', validator: { validate: isSpecificationFileIds } })
  specificationFileIds?: string[];
}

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
}

export class UpdateMaterialDto extends IntersectionType(
  PartialType(MaterialFieldsDto, { skipNullProperties: false }),
  ProductVersionDto,
) {}

export class MaterialDto extends ProductVersionDto implements MaterialWithFiles {
  @ApiProperty(catalogSpecificationFileIds)
  specificationFileIds!: string[];

  @ApiProperty({ type: [AttachmentFileDto], maxItems: SPECIFICATION_FILE_MAX_COUNT })
  specificationFiles!: AttachmentFileDto[];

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

export class MaterialPageDto extends CatalogPageDto implements CatalogPage<MaterialWithFiles> {
  @ApiProperty({ type: [MaterialDto] })
  items!: MaterialDto[];
}
