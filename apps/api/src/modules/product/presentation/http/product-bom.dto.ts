import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsObject,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type { SavedProductBom } from '../../application/ports/product-bom.repository.js';
import type { CatalogPage } from '../../application/ports/product.repository.js';
import {
  productBomLineMax,
  productBomQuantityMax,
  type ProductBom,
  type ProductBomLine,
  type ProductBomLineInput,
  type ProductBomMaterial,
  type UpdateProductBom,
} from '../../domain/product-bom.js';
import { productMaxLength } from '../../domain/product.js';
import {
  CatalogPageDto,
  CatalogPageQueryDto,
  ProductVersionDto,
  catalogDatabaseId,
  catalogSpecValues,
  trimString,
} from './catalog.dto.js';

const quantityPerUnit = { type: 'integer' as const, minimum: 1, maximum: productBomQuantityMax };

class ProductBomLineInputDto implements ProductBomLineInput {
  @ApiProperty(catalogDatabaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialId!: string;

  @ApiProperty(quantityPerUnit)
  @IsInt()
  @Min(1)
  @Max(productBomQuantityMax)
  quantityPerUnit!: number;
}

export class UpdateProductBomDto extends ProductVersionDto implements UpdateProductBom {
  @ApiProperty({ type: [ProductBomLineInputDto], maxItems: productBomLineMax })
  @IsArray()
  @ArrayMaxSize(productBomLineMax)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ProductBomLineInputDto)
  lines!: ProductBomLineInputDto[];
}

export class ProductBomMaterialOptionDto implements ProductBomMaterial {
  @ApiProperty(catalogDatabaseId)
  materialId!: string;

  @ApiProperty({ type: String })
  materialCode!: string;

  @ApiProperty({ type: String })
  materialName!: string;

  @ApiProperty({ type: String })
  unit!: string;

  @ApiPropertyOptional({
    ...catalogSpecValues,
    description: '查询物料清单和物料候选时返回物料规格参数',
  })
  specValues?: string;
}

class ProductBomLineDto extends ProductBomMaterialOptionDto implements ProductBomLine {
  @ApiProperty(catalogDatabaseId)
  id!: string;

  @ApiProperty(quantityPerUnit)
  quantityPerUnit!: number;

  @ApiProperty({ type: Boolean, description: '物料及其直属物料分类均已启用' })
  selectable!: boolean;
}

export class SavedProductBomDto extends ProductVersionDto implements SavedProductBom {
  @ApiProperty(catalogDatabaseId)
  productId!: string;
}

export class ProductBomDto extends SavedProductBomDto implements ProductBom {
  @ApiProperty({ type: [ProductBomLineDto] })
  lines!: ProductBomLineDto[];
}

export class ProductBomMaterialOptionsQueryDto extends CatalogPageQueryDto {
  @ApiPropertyOptional({ type: String, maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(productMaxLength.keyword)
  keyword?: string;
}

export class ProductBomMaterialOptionPageDto
  extends CatalogPageDto
  implements CatalogPage<ProductBomMaterial>
{
  @ApiProperty({ type: [ProductBomMaterialOptionDto] })
  items!: ProductBomMaterialOptionDto[];
}
