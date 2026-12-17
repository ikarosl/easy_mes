import { inventoryPermissions } from '@mes/contracts/inventory';
import { workOrderPermissions } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import { Controller, Get, Param } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import { workOrderErrorCodes } from '../../domain/work-order.js';
import { WorkOrderIdParamDto } from '../../presentation/http/work-order.dto.js';
import { WorkOrderBomService } from '../application/work-order-bom.service.js';
import { WorkOrderBomDto } from './work-order-bom.dto.js';

@ApiTags('work-orders')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('production/work-orders')
export class WorkOrderBomController {
  constructor(private readonly service: WorkOrderBomService) {}

  @Get(':id/bom')
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({ operationId: 'getWorkOrderBom', summary: '查看工单备料参考' })
  @ApiOkResponse({ type: WorkOrderBomDto })
  get(
    @Param() { id }: WorkOrderIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<WorkOrderBomDto> {
    return this.service.get(id, permissionMatches(actor.permissions, inventoryPermissions.view));
  }
}
