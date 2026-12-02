import { ApiProperty } from '@nestjs/swagger';
import type { ProductionHistoryItem } from '../../application/ports/production-history.repository.js';
import type { WorkOrderPage } from '../../application/ports/work-order.repository.js';
import { databaseId, dateTime, nullableString, PageDto } from './work-order.dto.js';

export class ProductionHistoryItemDto implements ProductionHistoryItem {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty()
  action!: string;

  @ApiProperty({ type: String, example: '0', description: '系统操作的账号 ID 为 0。' })
  actorId!: string;

  @ApiProperty(nullableString)
  actorName!: string | null;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty({
    ...nullableString,
    description: '操作前的业务快照，以 JSON 文本返回。没有快照时为 null。',
  })
  beforeData!: string | null;

  @ApiProperty({ type: String, description: '操作后的业务快照，以 JSON 文本返回。' })
  afterData!: string;
}

export class ProductionHistoryPageDto
  extends PageDto
  implements WorkOrderPage<ProductionHistoryItemDto>
{
  @ApiProperty({ type: [ProductionHistoryItemDto] })
  items!: ProductionHistoryItemDto[];
}
