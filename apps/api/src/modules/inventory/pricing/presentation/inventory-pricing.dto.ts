import { batchPriceSources, type BatchPriceSource } from '@mes/contracts/inventory';
import { PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH } from '@mes/utils/procurement-amount';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateBy,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import { toQueryBoolean } from '../../../../presentation/http/query-transform.js';
import { InventoryVersionDto } from '../../presentation/http/inventory.dto.js';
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

export class BatchPricingQueryDto {
  @ApiPropertyOptional({
    default: false,
    description: '有采购取价依据时，同时核对该采购行关联批次的累计入库量和差额。',
  })
  @IsOptional()
  @Transform(toQueryBoolean)
  @IsBoolean()
  includeReconciliation?: boolean;
}

export class InventoryPurchaseLineParamDto {
  @ApiProperty(idField)
  @validId()
  purchaseOrderLineId!: string;
}

export class UpdateInventoryBatchPricingDto
  extends InventoryVersionDto
  implements BatchPricingUpdate
{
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
