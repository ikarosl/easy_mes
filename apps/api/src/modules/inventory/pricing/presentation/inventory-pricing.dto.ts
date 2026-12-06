import { batchPriceSources, type BatchPriceSource } from '@mes/contracts/inventory';
import { PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH } from '@mes/utils/procurement-amount';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, ValidateBy } from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  InventoryPageQueryDto,
  InventoryVersionDto,
} from '../../presentation/http/inventory.dto.js';
import type { BatchPricingUpdate } from '../application/inventory-pricing.repository.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const decimalPattern = /^\d+(?:\.\d+)?$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class PricingBatchParamDto {
  @ApiProperty(idField)
  @validId()
  batchId!: string;
}

export class InventoryPurchaseLineParamDto {
  @ApiProperty(idField)
  @validId()
  purchaseOrderLineId!: string;
}

export class InventoryBatchPricingSearchDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  keyword?: string;
}

export class PurchasePricingOptionsQueryDto extends InventoryBatchPricingSearchDto {
  @ApiProperty(idField)
  @validId()
  materialVariantId!: string;
}

export class UpdateInventoryBatchPricingDto
  extends InventoryVersionDto
  implements BatchPricingUpdate
{
  @ApiPropertyOptional({
    ...idField,
    nullable: true,
    description: '省略保留采购行，空值解除历史批次的取价关联。',
  })
  @IsOptional()
  @validId()
  purchaseOrderLineId?: string | null;

  @ApiPropertyOptional({
    type: String,
    pattern: decimalPattern.source,
    maxLength: PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH,
    nullable: true,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH)
  @Matches(decimalPattern)
  manualUnitPrice?: string | null;

  @ApiPropertyOptional({ type: String, enum: batchPriceSources, nullable: true })
  @IsOptional()
  @IsIn(batchPriceSources)
  priceSource?: BatchPriceSource | null;
}
