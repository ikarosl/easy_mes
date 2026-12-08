import { inventoryPermissions } from '@mes/contracts/inventory';
import { workOrderPermissions } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import { Body, Controller, Get, Param, Put, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import { workOrderErrorCodes } from '../../domain/work-order.js';
import { WorkOrderIdParamDto } from '../../presentation/http/work-order.dto.js';
import { WorkOrderBomService } from '../application/work-order-bom.service.js';
import {
  UpdateWorkOrderBomDto,
  WorkOrderBomDto,
  WorkOrderBomUpdateResultDto,
  WorkOrderBomVariantOptionPageDto,
  WorkOrderBomVariantOptionsQueryDto,
} from './work-order-bom.dto.js';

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

  @Get(':id/bom/variant-options')
  @RequirePermission(workOrderPermissions.update)
  @ApiOperation({ operationId: 'listWorkOrderBomVariantOptions', summary: '查询工单物料版本选项' })
  @ApiOkResponse({ type: WorkOrderBomVariantOptionPageDto })
  @ApiConflictResponse({ type: ApiErrorDto, description: workOrderErrorCodes.invalidState })
  listVariantOptions(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderBomVariantOptionsQueryDto,
  ): Promise<WorkOrderBomVariantOptionPageDto> {
    return this.service.listVariantOptions(id, query);
  }

  @Put(':id/bom')
  @RequirePermission(workOrderPermissions.update)
  @ApiOperation({ operationId: 'updateWorkOrderBom', summary: '保存工单 BOM 选版' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      '同一账号和标识重试相同工单、版本及选版清单时返回首次保存结果，至少保留 12 小时。明细顺序不参与比较。',
    schema: { type: 'string', minLength: 1, maxLength: 150 },
  })
  @ApiOkResponse({ type: WorkOrderBomUpdateResultDto })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: `${workOrderErrorCodes.concurrentModification}、${workOrderErrorCodes.invalidState} 或 IDEMPOTENCY_CONFLICT`,
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({
    type: ApiErrorDto,
    description: 'IDEMPOTENCY_STORAGE_RETRYABLE',
  })
  update(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: UpdateWorkOrderBomDto,
    @CurrentActor() actor: IdentityPrincipal,
    @Req() request: ApiRequest,
  ): Promise<WorkOrderBomUpdateResultDto> {
    const keys = request.headersDistinct['idempotency-key'];
    return this.service.update(id, body, {
      key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
      actorId: actor.userId,
      requestId: request.requestId ?? randomUUID(),
    });
  }
}
