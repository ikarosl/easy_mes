import { workOrderQuantityMax } from '@mes/contracts/production';
import { ApiProperty, PickType } from '@nestjs/swagger';
import {
  databaseId,
  nullableString,
  WorkOrderItemDto,
} from '../../presentation/http/work-order.dto.js';
import type { WorkOrderBom, WorkOrderBomLine } from '../domain/work-order-bom.js';

const quantity = { type: 'integer' as const, minimum: 1, maximum: workOrderQuantityMax };

export class WorkOrderBomLineDto implements WorkOrderBomLine {
  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty()
  materialName!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty(quantity)
  quantityPerUnit!: number;

  @ApiProperty({ description: '物料及所属分类是否启用。' })
  selectable!: boolean;

  @ApiProperty({ example: '200', description: '用字符串返回工单计划量与单耗的乘积。' })
  referenceQuantity!: string;

  @ApiProperty({
    ...nullableString,
    example: '80',
    description: '当前物料的可用库存。没有库存查看权限时为 null。',
  })
  availableQuantity!: string | null;
}

export class WorkOrderBomDto
  extends PickType(WorkOrderItemDto, ['productId', 'productCode', 'productName', 'unit'] as const)
  implements WorkOrderBom
{
  @ApiProperty(databaseId)
  workOrderId!: string;

  @ApiProperty(quantity)
  plannedQuantity!: number;

  @ApiProperty({ type: [WorkOrderBomLineDto] })
  lines!: WorkOrderBomLineDto[];
}
