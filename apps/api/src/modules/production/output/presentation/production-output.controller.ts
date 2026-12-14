import { productionOutputPermissions } from '@mes/contracts/production';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { WorkOrderIdParamDto, WorkOrderReasonDto } from '../../presentation/http/work-order.dto.js';
import {
  ApiTrackingWrite,
  commandContext,
  pagination,
} from '../../tracking/core/presentation/http/tracking-command.js';
import { ProductionOutputs } from '../application/production-outputs.js';
import {
  ConfirmProductionOutputsDto,
  ConfirmProductionOutputsResultDto,
  OutputCandidateQueryDto,
  ProductionOutputCandidatePageDto,
  ProductionOutputIdParamDto,
} from './production-output.dto.js';

@ApiTags('production-output')
@ApiBearerAuth()
@Controller('production')
export class ProductionOutputController {
  constructor(private readonly outputs: ProductionOutputs) {}

  @Get('tasks/:id/output-candidates')
  @RequirePermission(productionOutputPermissions.confirm)
  @ApiOperation({
    operationId: 'listProductionOutputCandidates',
    summary: '查询本任务可以登记产出的追踪卡',
  })
  @ApiOkResponse({ type: ProductionOutputCandidatePageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  list(@Param() { id }: WorkOrderIdParamDto, @Query() query: OutputCandidateQueryDto) {
    return this.outputs.listCandidates(id, { ...query, ...pagination(query) });
  }

  @Post('tasks/:id/outputs')
  @HttpCode(200)
  @RequirePermission(productionOutputPermissions.confirm)
  @ApiOperation({
    operationId: 'confirmProductionOutputs',
    summary: '确认所选追踪卡整盘合格并登记产出',
    description: '任一盘不符合条件时全部不登记。登记后由仓库另行确认成品入库。',
  })
  @ApiOkResponse({ type: ConfirmProductionOutputsResultDto })
  @ApiTrackingWrite()
  confirm(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: ConfirmProductionOutputsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.outputs.confirm(
      id,
      {
        version: body.version,
        cards: body.cards.map((card) => ({ ...card })),
      },
      commandContext(actorId, request),
    );
  }

  @Post('outputs/:outputId/actions/revoke')
  @HttpCode(200)
  @RequirePermission(productionOutputPermissions.revoke)
  @ApiOperation({ operationId: 'revokeProductionOutput', summary: '撤销尚未入库的一盘产出' })
  @ApiOkResponse({ type: WorkOrderIdParamDto })
  @ApiTrackingWrite()
  revoke(
    @Param() { outputId }: ProductionOutputIdParamDto,
    @Body() body: WorkOrderReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.outputs.revoke(outputId, { ...body }, commandContext(actorId, request));
  }
}
